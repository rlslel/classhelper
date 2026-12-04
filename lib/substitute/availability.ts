// 그날 누가 언제 비어 있는지 계산한다 (CLAUDE.md §6, §10 핵심 아이디어)
// 기초시간표 + 날짜별 변경(외부강사 등) + 결근 + 이미 배정된 보결을 겹친다.

import { TimetableGrid } from "@/lib/scheduler/grid";
import type { Absence, CellChange, SchoolData, SubAssignment, SubstituteData, TimetableCell, Weekday } from "@/lib/types";
import { weekdayOf } from "./rules";

/** 그 날짜가 학사일정 쉬는 날이면 그 정보 */
export const offDayOf = (data: SchoolData, date: string) => data.calendar?.find((d) => d.date === date) ?? null;

/**
 * 그 날짜의 실제 시간표 칸 목록 (기초시간표 + 외부강사 등 날짜별 변경).
 * 외부강사 칸은 그 반 담임이 함께 있는 시간이다 → 담임은 수업 있음, 담임 결근이면 보결이 필요하다 (11/30 사용자).
 */
/** 그날 기간제 선생님이 맡는 원래 선생님 → 기간제 선생님 (12/4) */
export function coversOn(data: SchoolData, date: string): Map<string, string> {
  return new Map((data.covers ?? []).filter((c) => c.from <= date && date <= c.to).map((c) => [c.teacherId, c.coverTeacherId]));
}

export function cellsOn(data: SchoolData, date: string, changes: CellChange[] = []): TimetableCell[] {
  const cells = rawCellsOn(data, date, changes);
  // 기간제 선생님 기간이면 원래 선생님 칸을 기간제 선생님으로 (외부강사·행사 칸의 담임도 함께 바뀐다)
  const covers = coversOn(data, date);
  if (covers.size === 0) return cells;
  return cells.map((c) => (c.teacherId && covers.has(c.teacherId) ? { ...c, teacherId: covers.get(c.teacherId)! } : c));
}

function rawCellsOn(data: SchoolData, date: string, changes: CellChange[]): TimetableCell[] {
  const weekday = weekdayOf(date);
  if (!weekday) return [];
  // 학사일정 쉬는 날에는 수업이 없다
  if (offDayOf(data, date)) return [];
  if (changes.length === 0) return data.baseTimetable.filter((c) => c.weekday === weekday);
  const grid = new TimetableGrid(data, changes.filter((c) => c.date === date));
  const out: TimetableCell[] = [];
  for (const cls of data.classes) {
    for (let p = 1; p <= Math.max(data.school.maxPeriods, 8); p++) {
      const cell = grid.cell(date, cls.id, p);
      if (!cell) continue;
      // 외부강사 수업은 담임이 함께 있는 시간 → 담임 수업 있음 (담임 결근이면 보결 필요)
      const subject = cell.external ? `${cell.subject}(외부강사)` : cell.subject;
      out.push({ classId: cls.id, weekday, period: p, subject, teacherId: cell.teacherId, ...(cell.event ? { event: cell.event } : {}) });
    }
  }
  return out;
}

/**
 * 특정 요일·교시에 수업이 있는 교사 목록을 만든다.
 * 값: 교사 id → 그 시간에 들어가는 수업 칸
 */
export function busyTeachersAt(
  cells: TimetableCell[],
  weekday: Weekday,
  period: number,
): Map<string, TimetableCell> {
  const busy = new Map<string, TimetableCell>();
  for (const cell of cells) {
    if (cell.weekday === weekday && cell.period === period && cell.teacherId) {
      busy.set(cell.teacherId, cell);
    }
  }
  return busy;
}

/** 결근이 그 교시를 덮는지 (교시가 비어 있으면 하루 전체) */
export const absenceCovers = (a: Absence, period: number) => a.periods.length === 0 || a.periods.includes(period);

/** 한 교사의 한 교시 상태 */
export type SlotStatus =
  | { kind: "free" }
  | { kind: "class"; cell: TimetableCell }
  | { kind: "absent"; absence: Absence; cell?: TimetableCell }
  | { kind: "sub"; assignment: SubAssignment };

/** 그날 교사×교시 상태표. teacherId → period(1부터) → 상태 */
export function dayStatus(
  data: SchoolData,
  sub: SubstituteData,
  date: string,
  changes: CellChange[] = [],
): Map<string, SlotStatus[]> {
  const weekday = weekdayOf(date);
  const max = data.school.maxPeriods;
  const result = new Map<string, SlotStatus[]>();
  for (const t of data.teachers) {
    result.set(
      t.id,
      Array.from({ length: max + 1 }, () => ({ kind: "free" }) as SlotStatus),
    );
  }
  if (!weekday) return result;

  for (const cell of cellsOn(data, date, changes)) {
    if (!cell.teacherId) continue;
    const row = result.get(cell.teacherId);
    if (row && cell.period <= max) row[cell.period] = { kind: "class", cell };
  }
  for (const a of sub.assignments) {
    if (a.date !== date) continue;
    const row = result.get(a.subTeacherId);
    if (row && a.period <= max) row[a.period] = { kind: "sub", assignment: a };
  }
  for (const absence of sub.absences) {
    if (absence.date !== date) continue;
    const row = result.get(absence.teacherId);
    if (!row) continue;
    for (let p = 1; p <= max; p++) {
      if (!absenceCovers(absence, p)) continue;
      const prev = row[p];
      row[p] = { kind: "absent", absence, cell: prev.kind === "class" ? prev.cell : undefined };
    }
  }
  return result;
}

/** 보결이 필요한 칸 */
export interface NeededSlot {
  date: string;
  /** 첫 교시 (묶음이면 맨 앞) */
  period: number;
  /** 이 칸이 덮는 교시들. 보통 [period], 행사 인솔 대체는 행사 시간 전체 */
  periods: number[];
  classId: string;
  subject: string;
  absentTeacherId: string;
  absence: Absence;
  /** 행사(현장체험학습 등) 인솔 대체: 행사 시간 동안 한 사람이 맡는다 */
  escortCover?: { eventName: string };
  /** 이미 배정되었으면 그 배정 (묶음이면 첫 교시 배정) */
  assignment: SubAssignment | null;
  /** 묶음 칸인데 교시마다 다른 교사가 배정돼 있거나 일부만 배정됨 → 다시 배정 필요 */
  partial?: SubAssignment[];
}

/** 같은 교사·같은 날 결근 중 교시가 겹치는 것 (결근 중복 입력 막기, 12/3) */
export function overlappingAbsence(sub: SubstituteData, teacherId: string, date: string, periods: number[]): Absence | null {
  return (
    sub.absences.find(
      (a) =>
        a.teacherId === teacherId &&
        a.date === date &&
        (a.periods.length === 0 || periods.length === 0 || a.periods.some((p) => periods.includes(p))),
    ) ?? null
  );
}

/** 그날 결근한 교사의 수업 칸을 모두 찾는다 (교시순) */
export function neededSlots(
  data: SchoolData,
  sub: SubstituteData,
  date: string,
  changes: CellChange[] = [],
): NeededSlot[] {
  const weekday = weekdayOf(date);
  if (!weekday || offDayOf(data, date)) return [];
  const cells = cellsOn(data, date, changes);
  const slots: NeededSlot[] = [];
  // 같은 교사의 결근이 겹쳐 들어와도 같은 칸은 한 번만 (12/3 수정)
  const seen = new Set<string>();
  for (const absence of sub.absences) {
    if (absence.date !== date) continue;
    // 외부강사 수업 칸도 담임이 함께 있어야 하므로 보결이 필요하다
    const eventCells = new Map<string, TimetableCell[]>();
    for (const cell of cells) {
      if (cell.teacherId !== absence.teacherId || !absenceCovers(absence, cell.period)) continue;
      if (cell.event) {
        // 행사 칸은 반·행사별로 모아 "인솔 대체" 한 칸으로 만든다 (12/2 사용자: 한 사람이 행사 내내 따라가야 함)
        const k = `${cell.classId}|${cell.event.eventId}`;
        eventCells.set(k, [...(eventCells.get(k) ?? []), cell]);
        continue;
      }
      const key = `${cell.classId}|${cell.period}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const assignment =
        sub.assignments.find((a) => a.date === date && a.period === cell.period && a.classId === cell.classId) ?? null;
      slots.push({
        date,
        period: cell.period,
        periods: [cell.period],
        classId: cell.classId,
        subject: cell.subject,
        absentTeacherId: absence.teacherId,
        absence,
        assignment,
      });
    }
    for (const [k, group] of eventCells) {
      if (seen.has(k)) continue;
      seen.add(k);
      const periods = group.map((c) => c.period).sort((a, b) => a - b);
      const first = group[0];
      // 모든 교시가 같은 교사로 배정됐을 때만 '배정됨'. 교시마다 다르거나 빠진 교시가 있으면
      // (예: 교시별로 보결을 넣은 뒤 행사가 생김) 다시 배정하도록 '미배정 + 섞임'으로 둔다 (12/3 수정)
      const parts = periods.map(
        (p) => sub.assignments.find((a) => a.date === date && a.period === p && a.classId === first.classId) ?? null,
      );
      const same = parts.every((a) => a && a.subTeacherId === parts[0]?.subTeacherId);
      const assignment = same ? parts[0] : null;
      const mixed = !same && parts.some((a) => a);
      slots.push({
        date,
        period: periods[0],
        periods,
        classId: first.classId,
        subject: `${first.event!.name} 인솔 대체`,
        absentTeacherId: absence.teacherId,
        absence,
        escortCover: { eventName: first.event!.name },
        assignment,
        ...(mixed ? { partial: parts.filter((a): a is SubAssignment => !!a) } : {}),
      });
    }
  }
  return slots.sort((a, b) => a.period - b.period || a.classId.localeCompare(b.classId, "ko", { numeric: true }));
}

/** 교사별 주당 수업 시수 (기간제 선생님은 맡은 원래 선생님의 시수) */
export function weeklyHours(data: SchoolData): Map<string, number> {
  const hours = new Map<string, number>();
  for (const c of data.baseTimetable) {
    if (c.teacherId) hours.set(c.teacherId, (hours.get(c.teacherId) ?? 0) + 1);
  }
  for (const cv of data.covers ?? []) hours.set(cv.coverTeacherId, (hours.get(cv.coverTeacherId) ?? 0) + (hours.get(cv.teacherId) ?? 0));
  return hours;
}
