// 여러 날 결근(일주일 휴가·몇 주 병가)과 기간제 선생님 (12/4 사용자)
// - 기간 결근: 수업일마다 결근 한 줄씩 + 같은 groupId (주말·학사일정 쉬는 날은 뺀다)
// - 기간 자동 배정: 날짜 순서대로 칸마다 ⭐추천 선생님을 배정 (앞에서 배정한 횟수가 바로 누적에 반영)
// - 기간제 선생님: SchoolData.covers. 원래 선생님은 그 기간 '기간제 대체' 가상 결근으로 보결 후보에서 빠진다
// 순수 함수 (테스트: tests/longAbsence.test.ts)

import { schoolDays } from "@/lib/scheduler/dates";
import { neededSlots, type NeededSlot } from "./availability";
import { assignSubstitute, rankSlots, removeAbsence } from "./ranking";
import { newId } from "./rules";
import type { Absence, CellChange, SchoolData, SubRules, SubstituteData } from "@/lib/types";

export const COVER_PREFIX = "cover-";

/** from ~ to 사이의 수업일 (주말·학사일정 쉬는 날 제외) */
export function rangeSchoolDays(data: SchoolData, from: string, to: string): string[] {
  if (!to || to < from) return schoolDays(from, from, (data.calendar ?? []).map((d) => d.date));
  return schoolDays(from, to, (data.calendar ?? []).map((d) => d.date));
}

/** 기간 결근: 날마다 한 줄, 같은 groupId (하루면 groupId 없음) */
export function makeRangeAbsences(base: Omit<Absence, "id" | "date" | "groupId">, dates: string[]): Absence[] {
  const groupId = dates.length > 1 ? newId("grp") : undefined;
  return dates.map((date) => ({ ...base, id: newId("ab"), date, ...(groupId ? { groupId } : {}) }));
}

/** 같은 묶음의 결근들 (날짜순) */
export const absenceGroup = (sub: SubstituteData, groupId: string) =>
  sub.absences.filter((a) => a.groupId === groupId).sort((a, b) => a.date.localeCompare(b.date));

/** 묶음 전체 지우기 (그 결근으로 배정한 보결도 함께) */
export function removeAbsenceGroup(sub: SubstituteData, groupId: string): SubstituteData {
  return absenceGroup(sub, groupId).reduce((s, a) => removeAbsence(s, a.id), sub);
}

/**
 * 여러 날의 보결을 한 번에 배정한다. 날짜 순서대로 그날 칸을 줄 세워(rankSlots) ⭐추천을 배정하므로
 * 앞날 배정이 다음 날 누적 횟수·월 한도에 바로 반영되어 한 선생님에게 몰리지 않는다.
 * onlySlot 을 주면 그 칸만 (예: 한 결근 묶음의 칸)
 */
export function autoAssignDates(
  data: SchoolData,
  sub: SubstituteData,
  rules: SubRules,
  dates: string[],
  changes: CellChange[] = [],
  onlySlot: (slot: NeededSlot) => boolean = () => true,
): { sub: SubstituteData; assigned: number; left: { date: string; slot: NeededSlot }[] } {
  let cur = sub;
  let assigned = 0;
  const left: { date: string; slot: NeededSlot }[] = [];
  const key = (s: NeededSlot) => `${s.date}|${s.period}|${s.classId}`;
  for (const date of [...dates].sort()) {
    const tried = new Set<string>();
    // 한 칸 배정할 때마다 다시 줄 세운다 → 같은 날 안에서도 방금 맡은 선생님의 누적이 반영된다
    for (;;) {
      const slots = neededSlots(data, cur, date, changes);
      const i = slots.findIndex((s) => !s.assignment && onlySlot(s) && !tried.has(key(s)));
      if (i < 0) break;
      const slot = slots[i];
      tried.add(key(slot));
      const ranking = rankSlots(data, cur, rules, slots, changes)[i];
      const pick = ranking.find((c) => c.recommended);
      if (!pick) {
        left.push({ date, slot });
        continue;
      }
      cur = assignSubstitute(cur, slot, pick.teacher.id, ranking);
      assigned++;
    }
  }
  return { sub: cur, assigned, left };
}

/** 기간제 선생님 기간 동안 원래 선생님의 '기간제 대체' 가상 결근 (보결 계산용, 저장하지 않음) */
export function coverAbsences(data: SchoolData): Absence[] {
  return (data.covers ?? []).flatMap((cv) => {
    const name = data.teachers.find((t) => t.id === cv.coverTeacherId)?.displayName ?? "";
    return rangeSchoolDays(data, cv.from, cv.to).map((date) => ({
      id: `${COVER_PREFIX}${cv.id}-${date}`,
      teacherId: cv.teacherId,
      date,
      periods: [],
      reason: "기간제 대체" as const,
      memo: name,
    }));
  });
}
