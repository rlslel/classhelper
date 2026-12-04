// 나이스 교육정보 개방 포털(open.neis.go.kr) — 학교 검색, 학사일정
// 보내는 것: 교육청 코드·학교 이름(검색어)·학교 코드·인증키 / 받는 것: 공개된 학교 정보와 학사일정
// 교사 이름·시간표 같은 학교 업무 데이터는 보내지 않는다.

import type { OffDay } from "@/lib/types";
import { weekdayOf } from "@/lib/substitute/rules";

export const NEIS_ORIGIN = "https://open.neis.go.kr";

export const OFFICES: { code: string; name: string }[] = [
  { code: "B10", name: "서울" },
  { code: "C10", name: "부산" },
  { code: "D10", name: "대구" },
  { code: "E10", name: "인천" },
  { code: "F10", name: "광주" },
  { code: "G10", name: "대전" },
  { code: "H10", name: "울산" },
  { code: "I10", name: "세종" },
  { code: "J10", name: "경기" },
  { code: "K10", name: "강원" },
  { code: "M10", name: "충북" },
  { code: "N10", name: "충남" },
  { code: "P10", name: "전북" },
  { code: "Q10", name: "전남" },
  { code: "R10", name: "경북" },
  { code: "S10", name: "경남" },
  { code: "T10", name: "제주" },
];

/** 프로그램에 넣어 둔 인증키 (.env.local 의 NEXT_PUBLIC_NEIS_API_KEY) */
export const BUILTIN_NEIS_KEY = process.env.NEXT_PUBLIC_NEIS_API_KEY ?? "";

export interface SchoolHit {
  officeCode: string;
  officeName: string;
  schoolCode: string;
  name: string;
  address: string;
}

type NeisJson = Record<string, unknown>;

async function call(service: string, params: Record<string, string>, key?: string): Promise<NeisJson> {
  const q = new URLSearchParams({ Type: "json", pIndex: "1", pSize: "1000", ...params });
  if (key) q.set("KEY", key);
  let res: Response;
  try {
    res = await fetch(`${NEIS_ORIGIN}/hub/${service}?${q.toString()}`);
  } catch {
    throw new Error("나이스에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.");
  }
  if (!res.ok) throw new Error(`나이스 응답 오류 (${res.status})`);
  return (await res.json()) as NeisJson;
}

/** 나이스 응답에서 행 목록 꺼내기. 결과 없음이면 [] */
export function rowsOf<T>(json: NeisJson, service: string): T[] {
  const block = json[service] as [{ head: unknown[] }, { row: T[] }] | undefined;
  if (block) return block[1]?.row ?? [];
  const result = json.RESULT as { CODE?: string; MESSAGE?: string } | undefined;
  if (result?.CODE === "INFO-200") return []; // 해당하는 데이터 없음
  if (result?.CODE?.startsWith("ERROR-290") || result?.CODE === "ERROR-300") {
    throw new Error(`나이스 인증키 문제: ${result.MESSAGE ?? ""}`);
  }
  if (result?.MESSAGE) throw new Error(`나이스: ${result.MESSAGE}`);
  return [];
}

/** 학교 이름으로 초등학교 검색 (인증키 없이도 앞 5건까지는 된다) */
export async function searchSchools(officeCode: string, name: string, key = BUILTIN_NEIS_KEY): Promise<SchoolHit[]> {
  if (!name.trim()) return [];
  const json = await call(
    "schoolInfo",
    { ATPT_OFCDC_SC_CODE: officeCode, SCHUL_NM: name.trim(), SCHUL_KND_SC_NM: "초등학교" },
    key || undefined,
  );
  return rowsOf<Record<string, string>>(json, "schoolInfo").map((r) => ({
    officeCode: r.ATPT_OFCDC_SC_CODE,
    officeName: r.ATPT_OFCDC_SC_NM,
    schoolCode: r.SD_SCHUL_CODE,
    name: r.SCHUL_NM,
    address: [r.ORG_RDNMA, r.ORG_RDNDA].filter(Boolean).join(" ").replace(/\s+/g, " "),
  }));
}

const ymd = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/**
 * 나이스 학사일정 행 → 쉬는 날 목록 (순수 함수)
 * - 수업일 구분이 '휴업일'·'공휴일'인 날만 (행사일 '해당없음'은 뺀다)
 * - 토·일은 원래 수업이 없으니 뺀다 (토요휴업일 등)
 * - 같은 날 여러 행이면 이름을 합친다
 */
export function parseOffDays(rows: { AA_YMD: string; EVENT_NM: string; SBTR_DD_SC_NM: string }[]): OffDay[] {
  const byDate = new Map<string, string[]>();
  for (const r of rows) {
    if (r.SBTR_DD_SC_NM !== "휴업일" && r.SBTR_DD_SC_NM !== "공휴일") continue;
    const date = ymd(r.AA_YMD);
    if (!weekdayOf(date)) continue;
    const names = byDate.get(date) ?? [];
    if (!names.includes(r.EVENT_NM)) names.push(r.EVENT_NM);
    byDate.set(date, names);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, names]) => ({ date, name: names.join(", "), source: "neis" as const }));
}

/** 학사일정에서 쉬는 날 불러오기 (인증키 필요) */
export async function fetchOffDays(
  officeCode: string,
  schoolCode: string,
  from: string,
  to: string,
  key = BUILTIN_NEIS_KEY,
): Promise<OffDay[]> {
  if (!key) throw new Error("학사일정을 불러오려면 나이스 인증키가 필요합니다. [설정] → 학사일정에서 인증키를 넣거나 쉬는 날을 직접 추가해 주세요.");
  const json = await call(
    "SchoolSchedule",
    {
      ATPT_OFCDC_SC_CODE: officeCode,
      SD_SCHUL_CODE: schoolCode,
      AA_FROM_YMD: from.replaceAll("-", ""),
      AA_TO_YMD: to.replaceAll("-", ""),
    },
    key,
  );
  return parseOffDays(rowsOf(json, "SchoolSchedule"));
}

/** 학년도 기간 (3월 1일 ~ 다음 해 2월 말) */
export function schoolYearRange(schoolYear: number): { from: string; to: string } {
  const feb = new Date(schoolYear + 1, 2, 0).getDate(); // 2월 마지막 날
  return { from: `${schoolYear}-03-01`, to: `${schoolYear + 1}-02-${String(feb).padStart(2, "0")}` };
}

/** 나이스 행과 직접 넣은 날을 합친다 (같은 날이면 직접 넣은 것을 남긴다) */
export function mergeOffDays(current: OffDay[], fromNeis: OffDay[]): OffDay[] {
  const manual = current.filter((d) => d.source === "manual");
  const manualDates = new Set(manual.map((d) => d.date));
  return [...manual, ...fromNeis.filter((d) => !manualDates.has(d.date))].sort((a, b) => a.date.localeCompare(b.date));
}
