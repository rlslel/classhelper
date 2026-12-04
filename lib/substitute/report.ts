// 보결 기록 정리 (12/4 사용자: "나이스와 연동이 안 되면 두 번 일하는 것 아닌가")
// - 월별 집계: 선생님별 보결 횟수 → 보결수업수당 정산용 엑셀 (학교마다 따로 만들던 대장을 대신)
// - 나이스 입력용: 날짜 → 반 → 교시 순 목록 + '나이스 입력함' 체크 (나이스 학급시간표에 옮겨 적기 쉽게)
// 순수 함수 (테스트: tests/report.test.ts)

import type { SchoolData, SubAssignment, SubRules, SubstituteData } from "@/lib/types";

const DAY = "일월화수목금토";
export const weekdayLabel = (date: string) => DAY[new Date(`${date}T00:00:00`).getDay()];

export interface ReportRow {
  assignment: SubAssignment;
  date: string;
  weekday: string;
  period: number;
  classId: string;
  subject: string;
  absentName: string;
  reason: string;
  subName: string;
}

/** 배정 기록 → 표 한 줄 (사유는 그날 결근 기록에서) */
function toRow(data: SchoolData, sub: SubstituteData, a: SubAssignment): ReportRow {
  const name = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? "(알 수 없음)";
  const ab = sub.absences.find((x) => x.teacherId === a.absentTeacherId && x.date === a.date);
  return {
    assignment: a,
    date: a.date,
    weekday: weekdayLabel(a.date),
    period: a.period,
    classId: a.classId,
    subject: a.subject,
    absentName: name(a.absentTeacherId),
    reason: ab ? (ab.reason === "행사 인솔" && ab.memo ? `행사 인솔(${ab.memo})` : ab.reason) : "",
    subName: name(a.subTeacherId),
  };
}

/** 나이스 입력용: 기간 안의 배정을 날짜 → 반 → 교시 순으로 */
export function neisEntryRows(data: SchoolData, sub: SubstituteData, from: string, to: string): ReportRow[] {
  const classIndex = new Map(data.classes.map((c, i) => [c.id, i]));
  return sub.assignments
    .filter((a) => a.date >= from && a.date <= to)
    .map((a) => toRow(data, sub, a))
    .sort(
      (x, y) =>
        x.date.localeCompare(y.date) ||
        (classIndex.get(x.classId) ?? 999) - (classIndex.get(y.classId) ?? 999) ||
        x.classId.localeCompare(y.classId) ||
        x.period - y.period,
    );
}

/** '나이스 입력함' 체크 켜기/끄기 (여러 개 한 번에) */
export function setNeisDone(sub: SubstituteData, ids: string[], done: boolean): SubstituteData {
  const set = new Set(ids);
  return {
    ...sub,
    assignments: sub.assignments.map((a) => {
      if (!set.has(a.id)) return a;
      if (done) return { ...a, neisDone: true };
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { neisDone, ...rest } = a;
      return rest;
    }),
  };
}

export interface TallyRow {
  teacherId: string;
  name: string;
  /** 그 달 보결 횟수 (교시 단위) */
  month: number;
  /** 누적 시작일(규칙의 countFrom)부터 그 달 말까지 */
  total: number;
  rows: ReportRow[];
}

/** 월별 집계: 그 달 보결을 맡은 선생님만, 횟수 많은 순 → 이름 순 */
export function monthlyTally(data: SchoolData, sub: SubstituteData, rules: Pick<SubRules, "countFrom">, month: string): TallyRow[] {
  const monthEnd = `${month}-31`;
  const byTeacher = new Map<string, TallyRow>();
  for (const a of sub.assignments) {
    if (!a.date.startsWith(month)) continue;
    const r = byTeacher.get(a.subTeacherId) ?? {
      teacherId: a.subTeacherId,
      name: data.teachers.find((t) => t.id === a.subTeacherId)?.displayName ?? "(알 수 없음)",
      month: 0,
      total: 0,
      rows: [],
    };
    r.month++;
    r.rows.push(toRow(data, sub, a));
    byTeacher.set(a.subTeacherId, r);
  }
  for (const r of byTeacher.values()) {
    r.total = sub.assignments.filter((a) => a.subTeacherId === r.teacherId && a.date >= rules.countFrom && a.date <= monthEnd).length;
    r.rows.sort((x, y) => x.date.localeCompare(y.date) || x.period - y.period);
  }
  return [...byTeacher.values()].sort((a, b) => b.month - a.month || a.name.localeCompare(b.name, "ko", { numeric: true }));
}

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 엑셀 시트 두 개: 선생님별 집계, 보결 기록 */
export function tallySheets(tally: TallyRow[], month: string, countFrom: string): { name: string; rows: (string | number)[][] }[] {
  const [y, m] = month.split("-");
  const summary: (string | number)[][] = [
    [`${y}년 ${Number(m)}월 보결 집계`],
    ["선생님", `${Number(m)}월 보결(교시)`, `누적(${short(countFrom)}부터)`, "날짜·교시"],
    ...tally.map((t) => [t.name, t.month, t.total, t.rows.map((r) => `${short(r.date)}(${r.weekday}) ${r.period}교시 ${r.classId}`).join(", ")]),
    ["합계", tally.reduce((s, t) => s + t.month, 0), "", ""],
  ];
  const log: (string | number)[][] = [
    ["날짜", "요일", "교시", "반", "과목", "결근 선생님", "사유", "보결 선생님"],
    ...tally
      .flatMap((t) => t.rows)
      .sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period || a.classId.localeCompare(b.classId))
      .map((r) => [r.date, r.weekday, r.period, r.classId, r.subject, r.absentName, r.reason, r.subName]),
  ];
  return [
    { name: "선생님별", rows: summary },
    { name: "보결 기록", rows: log },
  ];
}
