// 체험 모드용 '가상초등학교' 데이터 생성기
// - 6개 학년 × 8반, 가상 교사 약 60명 (모두 별칭, 실존 인물 없음)
// - 같은 seed면 항상 같은 학교가 만들어진다 (시연·테스트 재현용)
// - 학년별 시수와 전담 배치는 시연용 가정값이다. 실제 학교 기준이 아니다.

import { schoolDays } from "@/lib/scheduler/dates";
import type { OffDay, SchoolClass, SchoolData, SubstituteData, Teacher, TimetableCell, Weekday } from "@/lib/types";
import { WEEKDAYS } from "@/lib/types";

const CLASSES_PER_GRADE = 8;

/** 학년별 요일당 교시 수 (월~금) */
const DAY_LENGTHS: Record<number, number[]> = {
  1: [5, 5, 4, 5, 4],
  2: [5, 5, 4, 5, 4],
  3: [6, 5, 6, 5, 5],
  4: [6, 5, 6, 5, 5],
  5: [5, 6, 5, 6, 6],
  6: [5, 6, 5, 6, 6],
};

/** 학년별 주당 교과 시수 (합계 = DAY_LENGTHS 합계) */
const SUBJECT_HOURS: Record<number, Record<string, number>> = {
  1: { 국어: 7, 수학: 4, 바른생활: 2, 슬기로운생활: 3, 즐거운생활: 5, 창체: 2 },
  2: { 국어: 7, 수학: 4, 바른생활: 2, 슬기로운생활: 3, 즐거운생활: 5, 창체: 2 },
  3: { 국어: 6, 수학: 4, 사회: 3, 과학: 3, 영어: 2, 체육: 3, 음악: 2, 미술: 2, 도덕: 1, 창체: 1 },
  4: { 국어: 6, 수학: 4, 사회: 3, 과학: 3, 영어: 2, 체육: 3, 음악: 2, 미술: 2, 도덕: 1, 창체: 1 },
  5: { 국어: 5, 수학: 4, 사회: 3, 과학: 3, 영어: 3, 체육: 3, 음악: 2, 미술: 2, 도덕: 1, 실과: 2 },
  6: { 국어: 5, 수학: 4, 사회: 3, 과학: 3, 영어: 3, 체육: 3, 음악: 2, 미술: 2, 도덕: 1, 실과: 2 },
};

/** 전담·원어민 교사가 맡는 반과 교과 */
interface SpecialistPlan {
  id: string;
  displayName: string;
  type: "specialist" | "native";
  subject: string;
  /** 반마다 맡는 주당 시수 */
  hoursPerClass: number;
  classIds: string[];
}

const ids = (grade: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${grade}-${from + i}`);

const SPECIALIST_PLANS: SpecialistPlan[] = [
  { id: "pe-a", displayName: "체육전담A", type: "specialist", subject: "체육", hoursPerClass: 3, classIds: ids(5, 1, 6) },
  { id: "pe-b", displayName: "체육전담B", type: "specialist", subject: "체육", hoursPerClass: 3, classIds: [...ids(5, 7, 8), ...ids(6, 1, 4)] },
  { id: "pe-c", displayName: "체육전담C", type: "specialist", subject: "체육", hoursPerClass: 3, classIds: ids(6, 5, 8) },
  { id: "sci-a", displayName: "과학전담A", type: "specialist", subject: "과학", hoursPerClass: 3, classIds: ids(5, 1, 6) },
  { id: "sci-b", displayName: "과학전담B", type: "specialist", subject: "과학", hoursPerClass: 3, classIds: [...ids(5, 7, 8), ...ids(6, 1, 4)] },
  { id: "sci-c", displayName: "과학전담C", type: "specialist", subject: "과학", hoursPerClass: 3, classIds: ids(6, 5, 8) },
  { id: "eng-a", displayName: "영어전담A", type: "specialist", subject: "영어", hoursPerClass: 2, classIds: ids(3, 1, 8) },
  { id: "eng-b", displayName: "영어전담B", type: "specialist", subject: "영어", hoursPerClass: 2, classIds: ids(4, 1, 8) },
  { id: "music-a", displayName: "음악전담A", type: "specialist", subject: "음악", hoursPerClass: 2, classIds: ids(4, 1, 8) },
  // 원어민은 5학년 영어 3시간 중 1시간만 맡는다 (나머지는 담임)
  { id: "native-a", displayName: "원어민A", type: "native", subject: "영어", hoursPerClass: 1, classIds: ids(5, 1, 8) },
];

const NON_HOMEROOM: Teacher[] = [
  { id: "principal", displayName: "교장", type: "principal", excludeFromSub: false }, // 넣을지 말지는 보결 규칙(유형별)이 정한다
  { id: "vice", displayName: "교감", type: "admin", excludeFromSub: false },
  { id: "nurse", displayName: "보건교사", type: "nonHomeroom", excludeFromSub: false },
  { id: "librarian", displayName: "사서교사", type: "nonHomeroom", excludeFromSub: false },
  { id: "counselor", displayName: "상담교사", type: "nonHomeroom", excludeFromSub: false },
];

/** 체험 모드 학사일정 (가상): 개교기념일·성탄절·신정·겨울방학 */
const DEMO_CALENDAR: OffDay[] = [
  { date: "2026-12-11", name: "개교기념일(가상)", source: "manual" },
  { date: "2026-12-25", name: "성탄절", source: "neis" },
  { date: "2027-01-01", name: "신정", source: "neis" },
  ...schoolDays("2027-01-18", "2027-02-26").map((date) => ({ date, name: "겨울방학", source: "neis" as const })),
];

/** 재현 가능한 난수 (mulberry32) */
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const slotKey = (weekday: Weekday, period: number) => `${weekday}-${period}`;

/** 한 번 시도. 배치가 막히면 null을 돌려주고 다른 seed로 다시 시도한다. */
function tryGenerate(seed: number): SchoolData | null {
  const rng = createRng(seed);

  const classes: SchoolClass[] = [];
  const teachers: Teacher[] = [];
  for (let grade = 1; grade <= 6; grade++) {
    for (let n = 1; n <= CLASSES_PER_GRADE; n++) {
      const classId = `${grade}-${n}`;
      const teacherId = `hr-${classId}`;
      classes.push({ id: classId, grade, name: String(n), homeroomTeacherId: teacherId });
      teachers.push({
        id: teacherId,
        displayName: `${classId} 담임`,
        type: "homeroom",
        grade,
        classId,
        excludeFromSub: false,
      });
    }
  }
  for (const plan of SPECIALIST_PLANS) {
    teachers.push({ id: plan.id, displayName: plan.displayName, type: plan.type, excludeFromSub: false });
  }
  teachers.push(...NON_HOMEROOM);

  const gradeOf = (classId: string) => Number(classId.split("-")[0]);
  const classSlots = (classId: string) => {
    const lengths = DAY_LENGTHS[gradeOf(classId)];
    const slots: { weekday: Weekday; period: number }[] = [];
    for (const weekday of WEEKDAYS) {
      for (let period = 1; period <= lengths[weekday - 1]; period++) slots.push({ weekday, period });
    }
    return slots;
  };

  // 반별 칸 (key: "요일-교시")
  const grid = new Map<string, Map<string, TimetableCell>>();
  for (const c of classes) grid.set(c.id, new Map());
  // 교사별 사용 중인 칸
  const teacherBusy = new Map<string, Set<string>>();

  // 1) 전담·원어민 수업을 먼저 놓는다 (교사 중복 금지)
  for (const plan of SPECIALIST_PLANS) {
    const busy = new Set<string>();
    teacherBusy.set(plan.id, busy);
    for (const classId of shuffle(plan.classIds, rng)) {
      const cells = grid.get(classId)!;
      for (let h = 0; h < plan.hoursPerClass; h++) {
        const sameDayCount = (weekday: Weekday) =>
          [...cells.values()].filter((c) => c.weekday === weekday && c.subject === plan.subject).length;
        const free = shuffle(classSlots(classId), rng).filter((s) => {
          const key = slotKey(s.weekday, s.period);
          return !cells.has(key) && !busy.has(key);
        });
        // 같은 교과가 하루에 몰리지 않게 먼저 시도하고, 안 되면 조건을 푼다
        const pick = free.find((s) => sameDayCount(s.weekday) === 0) ?? free[0];
        if (!pick) return null;
        const key = slotKey(pick.weekday, pick.period);
        cells.set(key, { classId, weekday: pick.weekday, period: pick.period, subject: plan.subject, teacherId: plan.id });
        busy.add(key);
      }
    }
  }

  // 2) 남은 칸을 담임 교과로 채운다 (같은 교과는 하루 최대 2시간)
  for (const c of classes) {
    const cells = grid.get(c.id)!;
    const remaining = new Map(Object.entries(SUBJECT_HOURS[c.grade]));
    for (const cell of cells.values()) {
      remaining.set(cell.subject, (remaining.get(cell.subject) ?? 0) - 1);
    }
    const freeSlots = classSlots(c.id).filter((s) => !cells.has(slotKey(s.weekday, s.period)));
    const total = [...remaining.values()].reduce((a, b) => a + b, 0);
    if (total !== freeSlots.length || [...remaining.values()].some((v) => v < 0)) {
      throw new Error(`[가상학교] ${c.id} 시수 설정이 맞지 않습니다`);
    }
    for (const s of freeSlots) {
      const todayCount = (subject: string) =>
        [...cells.values()].filter((x) => x.weekday === s.weekday && x.subject === subject).length;
      const candidates = shuffle([...remaining.entries()], rng)
        .filter(([subject, left]) => left > 0 && todayCount(subject) < 2)
        .sort((a, b) => b[1] - a[1]);
      if (candidates.length === 0) return null;
      const [subject] = candidates[0];
      remaining.set(subject, remaining.get(subject)! - 1);
      cells.set(slotKey(s.weekday, s.period), {
        classId: c.id,
        weekday: s.weekday,
        period: s.period,
        subject,
        teacherId: c.homeroomTeacherId,
      });
    }
  }

  const baseTimetable = classes.flatMap((c) =>
    [...grid.get(c.id)!.values()].sort((a, b) => a.weekday - b.weekday || a.period - b.period),
  );

  addVariesExample(baseTimetable, teachers, classes);

  return {
    school: { name: "가상초등학교", schoolYear: 2026, semester: 2, maxPeriods: 6 },
    calendar: DEMO_CALENDAR,
    teachers,
    classes,
    baseTimetable,
  };
}

/** 가상초등학교 데이터를 만든다. */
export function generateDemoSchool(seed = 20261126): SchoolData {
  for (let attempt = 0; attempt < 50; attempt++) {
    const data = tryGenerate(seed + attempt);
    if (data) return data;
  }
  throw new Error("[가상학교] 시간표를 만들지 못했습니다");
}

/**
 * 체험 모드용 결근 예시 (CLAUDE.md §8). date 날짜에 3건을 넣는다.
 * - 6-1 담임 병가(하루 전체), 체육전담A 출장(3~4교시), 4-3 담임 연가(5~6교시)
 */
export function generateDemoSubstitute(date: string): SubstituteData {
  return {
    absences: [
      { id: "demo-ab-1", teacherId: "hr-6-1", date, periods: [], reason: "병가" },
      { id: "demo-ab-2", teacherId: "pe-a", date, periods: [3, 4], reason: "출장", memo: "교육청 연수" },
      { id: "demo-ab-3", teacherId: "hr-4-3", date, periods: [5, 6], reason: "연가" },
    ],
    assignments: [],
    skips: [],
  };
}

// 테스트에서 시수 검증에 쓴다
export const DEMO_CONFIG = { DAY_LENGTHS, SUBJECT_HOURS, SPECIALIST_PLANS };

/**
 * 시수 확인 예시 (12/4): 2주로 올렸을 때 한 주에만 있던 음악 수업이 들어가 음악전담A가 1시간 많아진 모습.
 * 3-2 담임 수업 한 칸을 음악전담A로 바꾸고, 다른 주의 원래 수업을 alts 로 남긴다
 */
function addVariesExample(cells: TimetableCell[], teachers: Teacher[], classes: SchoolClass[]) {
  const music = teachers.find((t) => t.displayName === "음악전담A");
  const cls = classes.find((c) => c.id === "3-2");
  if (!music || !cls?.homeroomTeacherId) return;
  const busy = new Set(cells.filter((c) => c.teacherId === music.id).map((c) => `${c.weekday}|${c.period}`));
  const target = cells.find((c) => c.classId === cls.id && c.teacherId === cls.homeroomTeacherId && !busy.has(`${c.weekday}|${c.period}`));
  if (!target) return;
  const hr = teachers.find((t) => t.id === cls.homeroomTeacherId)!;
  target.alts = [{ date: "2026-11-24", subject: target.subject, teacherId: hr.id, teacherName: hr.displayName }];
  target.subject = "음악";
  target.teacherId = music.id;
}