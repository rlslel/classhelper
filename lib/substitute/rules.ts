// 보결 규칙 기본값과 날짜 도우미
import type { School, SubRules, SubstituteData, Weekday } from "@/lib/types";

/**
 * 규칙 처음 값 (11/26 사용자 승인: 학교 규정을 받기 전까지 쓰는 임시값)
 * 누적 적은 순 → 시수 적은 순, 건너뛴 사람 우선, 관리자 제외, 하루 2회 제한
 * 11/30: 비담임(보건·사서·상담)은 '최후 순번' — 다른 교사가 모두 안 될 때만 추천
 */
export function defaultSubRules(school: Pick<School, "schoolYear" | "semester">): SubRules {
  return {
    order: ["fewestSubs", "fewestWeeklyHours"],
    skipHandling: "priority",
    // 12/2: 원어민은 단독으로 수업할 수 없어 보결 대상이 아니다
    excludeTypes: ["admin", "principal", "native"],
    lastResortTypes: ["nonHomeroom"],
    maxPerDay: 2,
    // 12/4: 하루 최대를 넘는 교사는 다른 교사가 모두 안 될 때만 추천
    dayLimitMode: "soft",
    // 월 한도는 교육청·학교마다 달라 처음에는 제한 없음 (11/30)
    maxPerMonth: 0,
    countFrom: school.semester === 1 ? `${school.schoolYear}-03-01` : `${school.schoolYear}-08-01`,
    fixedOrder: [],
  };
}

/**
 * 학교가 저장한 규칙에 기본값을 채운다.
 * 예전에 저장한 규칙 파일에 새로 생긴 항목(예: lastResortTypes)이 없어도 동작하게 한다.
 */
export function resolveSubRules(data: { school: Pick<School, "schoolYear" | "semester">; subRules?: Partial<SubRules> }): SubRules {
  const rules = { ...defaultSubRules(data.school), ...(data.subRules ?? {}) };
  // 12/4 전에 저장한 규칙에는 교장(principal)이 없다 → 그때 '관리자'(admin)에 정한 대로 따른다
  const saved = data.subRules;
  if (saved && !saved.excludeTypes?.includes("principal") && !saved.lastResortTypes?.includes("principal")) {
    if (rules.excludeTypes.includes("admin")) rules.excludeTypes = [...rules.excludeTypes, "principal"];
    else if (rules.lastResortTypes.includes("admin")) rules.lastResortTypes = [...rules.lastResortTypes, "principal"];
  }
  return rules;
}

export const EMPTY_SUBSTITUTE: SubstituteData = { absences: [], assignments: [], skips: [] };

/** "2026-11-27" → 요일(1=월…5=금). 주말이면 null */
export function weekdayOf(date: string): Weekday | null {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return day >= 1 && day <= 5 ? (day as Weekday) : null;
}

/** 오늘 날짜 "YYYY-MM-DD" (이 컴퓨터 시간 기준) */
export function todayString(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** 주말(과 쉬는 날)이면 다음 수업일로 */
export function nextSchoolDay(date: string, offDates: string[] = []): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const off = new Set(offDates);
  for (let i = 0; i < 400 && (dt.getDay() === 0 || dt.getDay() === 6 || off.has(todayString(dt))); i++) dt.setDate(dt.getDate() + 1);
  return todayString(dt);
}

/** 날짜·교시를 비교 가능한 문자열로 ("2026-11-27|03") */
export const slotOrderKey = (date: string, period: number) => `${date}|${String(period).padStart(2, "0")}`;

let idCounter = 0;
/** 간단한 고유 id */
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
