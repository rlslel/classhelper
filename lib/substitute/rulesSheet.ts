// 보결 규칙 ↔ 엑셀 양식 (12/3 사용자 요청: 양식 받기 → 채워서 올리기)
// 엑셀 읽기·쓰기는 화면에서 하고, 여기서는 '표의 줄'과 규칙을 서로 바꾸기만 한다 (순수 함수)
import { SORT_CRITERION_LABELS, type SortCriterion, type SubRules, type TeacherType } from "@/lib/types";

export const SHEET_HEADER = ["항목", "선택 (이 칸만 고치세요)", "쓸 수 있는 값", "설명"] as const;

const NONE = "(없음)";
const SKIP_LABELS = { priority: "다음 보결 때 우선 배정", pass: "그냥 다음 순번으로 넘김" } as const;
const TYPE_ITEMS: { type: TeacherType; label: string; note: string }[] = [
  { type: "admin", label: "교감", note: "학교에 따라 교감도 보결에 들어갑니다" },
  { type: "principal", label: "교장", note: "교감은 들어가도 교장은 빼는 학교가 많습니다" },
  { type: "homeroom", label: "담임", note: "" },
  { type: "specialist", label: "전담", note: "" },
  { type: "native", label: "원어민", note: "혼자 수업할 수 없어 보통 '제외'" },
  { type: "nonHomeroom", label: "비교과(보건·사서·상담 등)", note: "'최후 순번' = 다른 선생님이 모두 안 될 때만 추천" },
];
const INCLUDE = "포함";
const LAST = "최후 순번";
const EXCLUDE = "제외";

/** 하루 최대를 넘을 때 (12/4) */
export const DAY_LIMIT_LABELS = { soft: "다른 선생님이 없을 때만 맡김", hard: "맡기지 않음" } as const;

/** 규칙 → 엑셀 줄 (머리줄 포함) */
export function rulesToRows(rules: SubRules): string[][] {
  const criteria = Object.values(SORT_CRITERION_LABELS).join(" / ");
  const typeValue = (t: TeacherType) =>
    rules.excludeTypes.includes(t) ? EXCLUDE : rules.lastResortTypes.includes(t) ? LAST : INCLUDE;
  return [
    [...SHEET_HEADER],
    ["순번 기준 1", SORT_CRITERION_LABELS[rules.order[0]] ?? NONE, criteria, "가장 먼저 보는 기준"],
    ["순번 기준 2", rules.order[1] ? SORT_CRITERION_LABELS[rules.order[1]] : NONE, `${criteria} / ${NONE}`, "1이 같을 때"],
    ["순번 기준 3", rules.order[2] ? SORT_CRITERION_LABELS[rules.order[2]] : NONE, `${criteria} / ${NONE}`, "2까지 같을 때"],
    ["건너뛴 선생님", SKIP_LABELS[rules.skipHandling], `${SKIP_LABELS.priority} / ${SKIP_LABELS.pass}`, "순번인데 그 시간 수업이 있어 건너뛴 선생님"],
    ...TYPE_ITEMS.map((i) => [i.label, typeValue(i.type), `${INCLUDE} / ${LAST} / ${EXCLUDE}`, i.note]),
    ["하루 최대 보결", String(rules.maxPerDay), "숫자 (0 = 제한 없음)", "한 선생님이 하루에 맡는 최대 횟수"],
    [
      "하루 최대를 넘을 때",
      DAY_LIMIT_LABELS[rules.dayLimitMode ?? "soft"],
      `${DAY_LIMIT_LABELS.soft} / ${DAY_LIMIT_LABELS.hard}`,
      "하루 최대를 채운 선생님밖에 없을 때",
    ],
    ["한 달 최대 보결", String(rules.maxPerMonth), "숫자 (0 = 제한 없음)", "보결수당 월 한도가 있으면 그 시간 수"],
    ["누적 세기 시작일", rules.countFrom, "날짜 (예: 2026-08-01)", "이 날부터 보결 횟수를 셉니다 (학기·학년도 시작일)"],
  ];
}

export type SheetResult = { ok: true; rules: SubRules } | { ok: false; errors: string[] };

const clean = (v: unknown) => String(v ?? "").trim();

/** 엑셀 줄 → 규칙. base 의 고정 순번 등 양식에 없는 값은 그대로 둔다 */
export function rowsToRules(rows: unknown[][], base: SubRules): SheetResult {
  const map = new Map<string, string>();
  for (const r of rows) {
    const key = clean(r?.[0]);
    if (key && key !== SHEET_HEADER[0]) map.set(key, clean(r?.[1]));
  }
  const errors: string[] = [];
  const get = (key: string) => {
    const v = map.get(key);
    if (v === undefined) errors.push(`'${key}' 줄이 없습니다. 받은 양식을 그대로 써 주세요.`);
    return v ?? "";
  };
  const labelToCriterion = new Map(Object.entries(SORT_CRITERION_LABELS).map(([k, v]) => [v, k as SortCriterion]));

  const order: SortCriterion[] = [];
  for (const key of ["순번 기준 1", "순번 기준 2", "순번 기준 3"]) {
    const v = get(key);
    if (!v || v === NONE) continue;
    const c = labelToCriterion.get(v);
    if (!c) errors.push(`'${key}'의 '${v}'는 쓸 수 없는 값입니다.`);
    else if (!order.includes(c)) order.push(c);
  }
  if (order.length === 0 && !errors.length) errors.push("'순번 기준 1'을 골라 주세요.");

  const skipText = get("건너뛴 선생님");
  const skipHandling = skipText === SKIP_LABELS.pass ? "pass" : skipText === SKIP_LABELS.priority ? "priority" : null;
  if (!skipHandling && skipText) errors.push(`'건너뛴 선생님'의 '${skipText}'는 쓸 수 없는 값입니다.`);

  const excludeTypes: TeacherType[] = [];
  const lastResortTypes: TeacherType[] = [];
  // 12/4 전 양식은 '관리자(교장·교감)' 한 줄 → 교감·교장 모두 그 값으로
  const legacyAdmin = map.get("관리자(교장·교감)");
  if (legacyAdmin !== undefined) {
    if (!map.has("교감")) map.set("교감", legacyAdmin);
    if (!map.has("교장")) map.set("교장", legacyAdmin);
  }
  // 12/4 전 양식의 '비담임(보건·사서·상담 등)' 줄 → 비교과
  const legacyNon = map.get("비담임(보건·사서·상담 등)");
  if (legacyNon !== undefined && !map.has("비교과(보건·사서·상담 등)")) map.set("비교과(보건·사서·상담 등)", legacyNon);
  for (const item of TYPE_ITEMS) {
    const v = get(item.label);
    if (v === EXCLUDE) excludeTypes.push(item.type);
    else if (v === LAST) lastResortTypes.push(item.type);
    else if (v !== INCLUDE && v) errors.push(`'${item.label}'의 '${v}'는 쓸 수 없는 값입니다. (${INCLUDE} / ${LAST} / ${EXCLUDE})`);
  }

  const num = (key: string) => {
    const v = get(key);
    const n = Number(v);
    if (v && (!Number.isInteger(n) || n < 0)) errors.push(`'${key}'에는 0 이상의 숫자를 넣어 주세요.`);
    return Number.isInteger(n) && n >= 0 ? n : 0;
  };
  const maxPerDay = num("하루 최대 보결");
  const maxPerMonth = num("한 달 최대 보결");
  // 12/4에 생긴 줄 → 예전 양식에 없으면 그대로 둔다
  const dayText = map.get("하루 최대를 넘을 때");
  const dayLimitMode = dayText === DAY_LIMIT_LABELS.hard ? "hard" : dayText === DAY_LIMIT_LABELS.soft ? "soft" : undefined;
  if (dayText && !dayLimitMode) errors.push(`'하루 최대를 넘을 때'의 '${dayText}'는 쓸 수 없는 값입니다. (${DAY_LIMIT_LABELS.soft} / ${DAY_LIMIT_LABELS.hard})`);

  // 엑셀이 날짜를 숫자로 바꿔 놓았을 수도 있다 (1900 날짜 체계의 일련번호)
  let countFrom = get("누적 세기 시작일");
  if (/^\d{5}$/.test(countFrom)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(countFrom) * 86400000);
    countFrom = d.toISOString().slice(0, 10);
  }
  countFrom = countFrom.replace(/[./]/g, "-");
  if (countFrom && !/^\d{4}-\d{2}-\d{2}$/.test(countFrom)) errors.push("'누적 세기 시작일'은 2026-08-01 처럼 넣어 주세요.");

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    rules: {
      ...base,
      order,
      skipHandling: skipHandling ?? base.skipHandling,
      excludeTypes,
      lastResortTypes,
      maxPerDay,
      maxPerMonth,
      dayLimitMode: dayLimitMode ?? base.dayLimitMode ?? "soft",
      countFrom: countFrom || base.countFrom,
    },
  };
}

/** 규칙을 사람이 읽는 문장 목록으로 (확인 화면용) */
export function describeRules(rules: SubRules): string[] {
  const typeText = (list: TeacherType[]) =>
    TYPE_ITEMS.filter((i) => list.includes(i.type))
      .map((i) => i.label)
      .join(", ") || "없음";
  return [
    `순번: ${rules.order.map((o) => SORT_CRITERION_LABELS[o]).join(" → ")}`,
    `수업이 있어 건너뛴 선생님: ${SKIP_LABELS[rules.skipHandling]}`,
    `보결에서 빼는 선생님: ${typeText(rules.excludeTypes)}`,
    `다른 선생님이 모두 안 될 때만: ${typeText(rules.lastResortTypes)}`,
    `하루 최대: ${rules.maxPerDay ? `${rules.maxPerDay}번 (넘을 때: ${DAY_LIMIT_LABELS[rules.dayLimitMode ?? "soft"]})` : "제한 없음"} · 한 달 최대: ${rules.maxPerMonth ? `${rules.maxPerMonth}번` : "제한 없음"}`,
    `보결 횟수 세기 시작: ${rules.countFrom}`,
  ];
}
