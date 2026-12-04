// 선생님별 시수 확인 (12/4 사용자: 2주 PDF로 올렸더니 실제 12시간인 선생님이 13시간으로 들어감)
// 학교마다 시수 기준이 달라 '정답'을 고정하지 않고, 이상해 보이는 곳만 짚어 준다.
// - 2주가 달랐던 칸(alts)이 시수에 들어 있음 / 모든 칸이 주마다 달랐음(한 주에만 나온 선생님)
// - 같은 시간에 두 반 수업
// - 교감이 넣은 실제 시수(expectedHours)와 다름
// - 같은 학년 다른 반과 주당 총 시간이 다른 반
// 순수 함수 (테스트: tests/hoursCheck.test.ts)

import type { SchoolData, TimetableCell } from "@/lib/types";

const DAY = "월화수목금";
export const slotLabel = (c: Pick<TimetableCell, "weekday" | "period">) => `${DAY[c.weekday - 1]}${c.period}`;

export interface TeacherHourCheck {
  hours: number;
  cells: TimetableCell[];
  /** 2주가 달랐던 칸 */
  varies: TimetableCell[];
  /** 같은 시간 두 반 이상 ("요일|교시" 목록) */
  clashes: string[];
  notes: string[];
}

/** 기초시간표(기간제·날짜별 변경 없이)로 선생님마다 시수와 확인할 점 */
export function teacherHourChecks(data: SchoolData): Map<string, TeacherHourCheck> {
  const out = new Map<string, TeacherHourCheck>();
  for (const t of data.teachers) out.set(t.id, { hours: 0, cells: [], varies: [], clashes: [], notes: [] });
  for (const c of data.baseTimetable) {
    if (!c.teacherId || !c.subject) continue;
    const r = out.get(c.teacherId);
    if (!r) continue;
    r.hours++;
    r.cells.push(c);
    if (c.alts?.length) r.varies.push(c);
  }
  for (const t of data.teachers) {
    const r = out.get(t.id)!;
    const bySlot = new Map<string, TimetableCell[]>();
    for (const c of r.cells) {
      const k = `${c.weekday}|${c.period}`;
      bySlot.set(k, [...(bySlot.get(k) ?? []), c]);
    }
    for (const [k, list] of bySlot) {
      if (new Set(list.map((c) => c.classId)).size > 1) r.clashes.push(k);
    }
    if (r.varies.length > 0 && r.varies.length === r.cells.length)
      r.notes.push(`모든 칸이 2주 중 한 주에만 있었습니다 (특별한 주에만 나온 선생님일 수 있음)`);
    else if (r.varies.length > 0) r.notes.push(`2주가 달랐던 칸 ${r.varies.length}개 포함 (${r.varies.map(slotLabel).join("·")})`);
    for (const k of r.clashes) {
      const list = bySlot.get(k)!;
      r.notes.push(`같은 시간에 두 반: ${slotLabel(list[0])} (${list.map((c) => c.classId).join("·")})`);
    }
    if (t.expectedHours != null && t.expectedHours !== r.hours)
      r.notes.push(`실제 시수 ${t.expectedHours}시간과 ${Math.abs(r.hours - t.expectedHours)}시간 다릅니다 (지금 ${r.hours}시간)`);
  }
  return out;
}

/** 같은 학년의 다른 반들과 주당 총 시간이 다른 반 */
export function classHourChecks(data: SchoolData): { classId: string; hours: number; usual: number }[] {
  const hours = new Map<string, number>();
  for (const c of data.baseTimetable) if (c.subject) hours.set(c.classId, (hours.get(c.classId) ?? 0) + 1);
  const out: { classId: string; hours: number; usual: number }[] = [];
  const grades = new Set(data.classes.map((c) => c.grade));
  for (const g of grades) {
    const list = data.classes.filter((c) => c.grade === g && (hours.get(c.id) ?? 0) > 0);
    if (list.length < 3) continue; // 반이 적으면 '보통'을 정하기 어렵다
    const count = new Map<number, number>();
    for (const c of list) count.set(hours.get(c.id)!, (count.get(hours.get(c.id)!) ?? 0) + 1);
    const [usual, n] = [...count].sort((a, b) => b[1] - a[1])[0];
    if (n * 2 <= list.length) continue; // 절반 넘게 같은 값이 없으면 짚지 않는다
    for (const c of list) if (hours.get(c.id) !== usual) out.push({ classId: c.id, hours: hours.get(c.id)!, usual });
  }
  return out;
}

/**
 * 기초시간표 한 칸 고치기. change = null 이면 빈 칸으로(칸 삭제).
 * 고친 칸은 '2주가 달랐음(alts)' 표시를 지운다
 */
export function fixBaseCell(
  data: SchoolData,
  target: Pick<TimetableCell, "classId" | "weekday" | "period">,
  change: { subject: string; teacherId: string | null } | null,
): SchoolData {
  const same = (c: TimetableCell) => c.classId === target.classId && c.weekday === target.weekday && c.period === target.period;
  const baseTimetable = change
    ? data.baseTimetable.map((c) => {
        if (!same(c)) return c;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { alts, ...rest } = c;
        return { ...rest, subject: change.subject, teacherId: change.teacherId };
      })
    : data.baseTimetable.filter((c) => !same(c));
  return { ...data, baseTimetable };
}
