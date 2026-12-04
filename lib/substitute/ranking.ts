// 보결 순번 (CLAUDE.md §6) — 규칙(SubRules)에 따라 후보를 줄 세우고, 가능/불가능과 그 사유를 붙인다.

import type { CellChange, SchoolData, SubAssignment, SubRules, SubstituteData, Teacher } from "@/lib/types";
import { absenceCovers, cellsOn, weeklyHours, type NeededSlot } from "./availability";
import { newId, weekdayOf } from "./rules";

export interface Candidate {
  teacher: Teacher;
  available: boolean;
  /** 불가능한 이유 (예: "수업 있음(3-2 국어)") */
  reason: string | null;
  /** 불가능한 이유가 '그 시간 수업'인지 (건너뜀 기록 대상) */
  hasClass: boolean;
  /** 누적 보결 횟수 (누적 시작일부터) */
  subCount: number;
  weeklyHours: number;
  /** 이번 달(그 날짜의 연·월) 보결 횟수 */
  monthCount: number;
  /** 지난번에 수업이 있어 건너뛰어서 이번에 우선 */
  hasPriority: boolean;
  /** 최후 순번 (다른 교사가 모두 안 될 때만 추천) */
  lastResort: boolean;
  /** 오늘 이미 하루 최대만큼 맡음 (dayLimitMode soft: 맡을 수는 있지만 맨 뒤, '어쩔 수 없음') */
  overDayLimit: boolean;
  /** 오늘 이미 맡은 보결 횟수 */
  todayCount: number;
  recommended: boolean;
  /** 같은 시간 다른 반에 이미 ⭐추천된 교사면 그 반 (rankSlots만 채움) */
  heldFor?: string;
}

const classLabel = (classId: string) => classId;

/** 순번에 들어갈 수 있는 교사 (규칙의 제외 조건 반영) */
export function eligibleTeachers(data: SchoolData, rules: SubRules): Teacher[] {
  return data.teachers.filter((t) => !t.excludeFromSub && !rules.excludeTypes.includes(t.type));
}

export function rankCandidates(
  data: SchoolData,
  sub: SubstituteData,
  rules: SubRules,
  slot: Pick<NeededSlot, "date" | "period" | "classId" | "absentTeacherId"> & { periods?: number[] },
  changes: CellChange[] = [],
): Candidate[] {
  // 묶음 칸(행사 인솔 대체)은 그 교시 모두 비어 있어야 맡을 수 있다
  const periods = slot.periods?.length ? slot.periods : [slot.period];
  const isGroup = periods.length > 1;
  const weekday = weekdayOf(slot.date);
  // 그날 실제 시간표 (외부강사 변경 반영)
  const dayCells = weekday ? cellsOn(data, slot.date, changes) : [];
  const hours = weeklyHours(data);
  const absentTeacher = data.teachers.find((t) => t.id === slot.absentTeacherId);
  const slotGrade = data.classes.find((c) => c.id === slot.classId)?.grade ?? absentTeacher?.grade;
  // 지금 칸에 이미 배정된 것은 '다른 배정'에서 뺀다 (다시 고를 수 있게)
  const others = sub.assignments.filter(
    (a) => !(a.date === slot.date && periods.includes(a.period) && a.classId === slot.classId),
  );

  const candidates: Candidate[] = eligibleTeachers(data, rules)
    .filter((t) => t.id !== slot.absentTeacherId)
    .map((teacher) => {
      const subCount = sub.assignments.filter((a) => a.subTeacherId === teacher.id && a.date >= rules.countFrom).length;

      // 건너뛴 사람 우선: 마지막으로 보결을 맡은 뒤에 건너뛴 기록이 있으면 우선.
      // '뒤'는 수업 날짜가 아니라 배정한 차례(배정 기록 순서)로 따진다 (12/3 수정:
      // 앞 날짜의 결근을 나중에 넣어 배정해도 우선권이 풀리게)
      let hasPriority = false;
      if (rules.skipHandling === "priority") {
        const lastAssigned = Math.max(-1, ...others.map((a, i) => (a.subTeacherId === teacher.id ? i : -1)));
        const lastSkipped = Math.max(
          -1,
          ...sub.skips.filter((s) => s.teacherId === teacher.id).map((s) => others.findIndex((a) => a.id === s.assignmentId)),
        );
        hasPriority = lastSkipped > lastAssigned;
      }

      let reason: string | null = null;
      let hasClass = false;
      const absence = sub.absences.find(
        (a) => a.teacherId === teacher.id && a.date === slot.date && periods.some((p) => absenceCovers(a, p)),
      );
      const lesson = dayCells.find((c) => c.teacherId === teacher.id && periods.includes(c.period));
      const sameTime = others.find((a) => a.subTeacherId === teacher.id && a.date === slot.date && periods.includes(a.period));
      const todayCount = others.filter((a) => a.subTeacherId === teacher.id && a.date === slot.date).length;
      const month = slot.date.slice(0, 7); // "2026-11"
      const monthCount = others.filter((a) => a.subTeacherId === teacher.id && a.date.startsWith(month)).length;
      const maxPerMonth = rules.maxPerMonth ?? 0;
      const hardDayLimit = rules.dayLimitMode === "hard";
      // 인솔 대체는 하루 최대 횟수와 상관없이 한 사람이 맡는 일이라 그 제한은 보지 않는다
      const overDay = !isGroup && rules.maxPerDay > 0 && todayCount >= rules.maxPerDay;

      if (absence) reason = absence.reason === "행사 인솔" ? `행사 인솔(${absence.memo ?? ""})` : `결근(${absence.reason})`;
      else if (lesson) {
        reason = isGroup
          ? `수업 있음(${lesson.period}교시 ${classLabel(lesson.classId)} ${lesson.subject})`
          : `수업 있음(${classLabel(lesson.classId)} ${lesson.subject})`;
        hasClass = true;
      } else if (sameTime) reason = `이미 보결(${classLabel(sameTime.classId)})`;
      else if (overDay && hardDayLimit) reason = `오늘 보결 ${todayCount}회`;
      // 인솔 대체는 교시 수만큼 횟수가 쌓이므로 그만큼 남아 있어야 한다
      else if (maxPerMonth > 0 && monthCount + periods.length > maxPerMonth)
        reason = isGroup
          ? `이번 달 ${monthCount}회 + ${periods.length}교시 (월 한도 ${maxPerMonth}회)`
          : `이번 달 ${monthCount}회 (월 한도)`;

      return {
        teacher,
        available: reason === null,
        reason,
        hasClass,
        subCount,
        weeklyHours: hours.get(teacher.id) ?? 0,
        monthCount,
        hasPriority,
        lastResort: (rules.lastResortTypes ?? []).includes(teacher.type),
        // 다른 이유(수업 있음 등)로 어차피 못 맡으면 표시하지 않는다
        overDayLimit: overDay && !hardDayLimit && reason === null,
        todayCount,
        recommended: false,
      };
    });

  const fixedIndex = (id: string) => {
    const i = rules.fixedOrder.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const compareBy: Record<SubRules["order"][number], (a: Candidate, b: Candidate) => number> = {
    fewestSubs: (a, b) => a.subCount - b.subCount,
    fixedOrder: (a, b) => fixedIndex(a.teacher.id) - fixedIndex(b.teacher.id),
    fewestWeeklyHours: (a, b) => a.weeklyHours - b.weeklyHours,
    sameGradeFirst: (a, b) => Number(b.teacher.grade === slotGrade) - Number(a.teacher.grade === slotGrade),
  };

  candidates.sort((a, b) => {
    // 하루 최대를 넘은 교사는 맨 뒤 (최후 순번보다도 뒤). 그중에서는 오늘 적게 맡은 순
    if (a.overDayLimit !== b.overDayLimit) return a.overDayLimit ? 1 : -1;
    if (a.overDayLimit && a.todayCount !== b.todayCount) return a.todayCount - b.todayCount;
    // 최후 순번은 그다음으로 뒤 (건너뜀 우선권이 있어도)
    if (a.lastResort !== b.lastResort) return a.lastResort ? 1 : -1;
    if (rules.skipHandling === "priority" && a.hasPriority !== b.hasPriority) return a.hasPriority ? -1 : 1;
    for (const key of rules.order) {
      const d = compareBy[key](a, b);
      if (d !== 0) return d;
    }
    // 끝까지 같으면 고정 순번 → 이름 순 (늘 같은 결과가 나오게)
    return fixedIndex(a.teacher.id) - fixedIndex(b.teacher.id) || a.teacher.displayName.localeCompare(b.teacher.displayName, "ko", { numeric: true });
  });

  const first = candidates.find((c) => c.available);
  if (first) first.recommended = true;
  return candidates;
}

/**
 * 그날 보결 칸 전체의 순번 (화면용, 12/3 수정).
 * 칸마다 따로 줄 세우면 같은 교시 두 반에 같은 교사가 ⭐추천될 수 있다.
 * 그래서 아직 배정 안 된 칸을 교시순으로 보며, 앞 칸에 추천된 교사는
 * 같은 시간의 다음 칸 추천에서 빼고(heldFor 표시), 하루 최대 횟수에도 미리 센다.
 * 추천만 바꾸고 직접 고르는 것은 막지 않는다.
 */
export function rankSlots(
  data: SchoolData,
  sub: SubstituteData,
  rules: SubRules,
  slots: NeededSlot[],
  changes: CellChange[] = [],
): Candidate[][] {
  const held: { teacherId: string; classId: string; periods: number[] }[] = [];
  return slots.map((slot) => {
    const ranking = rankCandidates(data, sub, rules, slot, changes);
    if (slot.assignment) return ranking;
    const periods = slot.periods?.length ? slot.periods : [slot.period];
    for (const c of ranking) {
      const clash = held.find((h) => h.teacherId === c.teacher.id && h.periods.some((p) => periods.includes(p)));
      if (clash) c.heldFor = clash.classId;
    }
    const dayLimitHit = (c: Candidate) => {
      if (periods.length > 1 || rules.maxPerDay <= 0) return false;
      const today = sub.assignments.filter((a) => a.subTeacherId === c.teacher.id && a.date === slot.date).length;
      const tentative = held.filter((h) => h.teacherId === c.teacher.id).reduce((n, h) => n + h.periods.length, 0);
      return today + tentative >= rules.maxPerDay;
    };
    for (const c of ranking) c.recommended = false;
    // 하루 최대 안에서 먼저 찾고, soft면 아무도 없을 때 '어쩔 수 없이' 오늘 가장 적게 맡은 사람
    const tentativeOf = (c: Candidate) =>
      sub.assignments.filter((a) => a.subTeacherId === c.teacher.id && a.date === slot.date).length +
      held.filter((h) => h.teacherId === c.teacher.id).reduce((n, h) => n + h.periods.length, 0);
    const fallback = () =>
      rules.dayLimitMode === "hard"
        ? undefined
        : ranking
            .filter((c) => c.available && !c.heldFor)
            .reduce<Candidate | undefined>((best, c) => (!best || tentativeOf(c) < tentativeOf(best) ? c : best), undefined);
    const pick = ranking.find((c) => c.available && !c.heldFor && !dayLimitHit(c)) ?? fallback();
    if (pick && dayLimitHit(pick)) pick.overDayLimit = true;
    if (pick) {
      pick.recommended = true;
      held.push({ teacherId: pick.teacher.id, classId: slot.classId, periods });
    }
    return ranking;
  });
}

/**
 * 배정을 확정한다. 고른 교사보다 순번이 앞섰지만 수업이 있어 못 맡은 교사는 '건너뜀'으로 기록한다.
 * 같은 칸에 이미 배정이 있으면 바꾼다.
 */
export function assignSubstitute(
  sub: SubstituteData,
  slot: Pick<NeededSlot, "date" | "period" | "classId" | "subject" | "absentTeacherId"> & { periods?: number[] },
  teacherId: string,
  ranking: Candidate[],
): SubstituteData {
  const cleared = unassignSubstitute(sub, slot);
  const periods = slot.periods?.length ? slot.periods : [slot.period];
  // 묶음 칸(인솔 대체)은 교시마다 배정 기록을 남긴다 → 누적·월 한도·빈 시간 계산이 교시 단위로 맞는다
  const created: SubAssignment[] = periods.map((period) => ({
    id: newId("sub"),
    date: slot.date,
    period,
    classId: slot.classId,
    subject: slot.subject,
    absentTeacherId: slot.absentTeacherId,
    subTeacherId: teacherId,
  }));
  const assignment = created[0];
  const chosenIndex = ranking.findIndex((c) => c.teacher.id === teacherId);
  const skipped = ranking
    .slice(0, Math.max(chosenIndex, 0))
    .filter((c) => c.hasClass)
    .map((c) => ({ date: slot.date, period: slot.period, teacherId: c.teacher.id, assignmentId: assignment.id }));
  return {
    ...cleared,
    assignments: [...cleared.assignments, ...created],
    skips: [...cleared.skips, ...skipped],
  };
}

/** 그 칸의 배정(과 건너뜀 기록)을 지운다 */
export function unassignSubstitute(
  sub: SubstituteData,
  slot: Pick<NeededSlot, "date" | "period" | "classId"> & { periods?: number[] },
): SubstituteData {
  const periods = slot.periods?.length ? slot.periods : [slot.period];
  const removed = sub.assignments.filter(
    (a) => a.date === slot.date && periods.includes(a.period) && a.classId === slot.classId,
  );
  const removedIds = new Set(removed.map((a) => a.id));
  return {
    ...sub,
    assignments: sub.assignments.filter((a) => !removedIds.has(a.id)),
    skips: sub.skips.filter((s) => !removedIds.has(s.assignmentId)),
  };
}

/** 결근을 지운다. 그 결근 때문에 생긴 배정도 함께 지운다 */
export function removeAbsence(sub: SubstituteData, absenceId: string): SubstituteData {
  const absence = sub.absences.find((a) => a.id === absenceId);
  if (!absence) return sub;
  let next: SubstituteData = { ...sub, absences: sub.absences.filter((a) => a.id !== absenceId) };
  for (const a of sub.assignments) {
    if (a.absentTeacherId === absence.teacherId && a.date === absence.date && absenceCovers(absence, a.period)) {
      next = unassignSubstitute(next, a);
    }
  }
  return next;
}
