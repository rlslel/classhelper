// 여러 날 결근·기간 자동 배정·기간제 선생님 테스트 (가상 데이터)
import { describe, expect, it } from "vitest";
import { withEscorts, withoutEscorts } from "@/lib/scheduler/events";
import { cellsOn, neededSlots, weeklyHours } from "@/lib/substitute/availability";
import {
  absenceGroup,
  autoAssignDates,
  coverAbsences,
  makeRangeAbsences,
  rangeSchoolDays,
  removeAbsenceGroup,
} from "@/lib/substitute/longAbsence";
import { eligibleTeachers, rankCandidates } from "@/lib/substitute/ranking";
import { defaultSubRules } from "@/lib/substitute/rules";
import type { SchoolData, SubstituteData, Teacher, TimetableCell, Weekday } from "@/lib/types";

const t = (id: string, type: Teacher["type"], grade?: number): Teacher => ({ id, displayName: id, type, grade, excludeFromSub: false });
const cell = (classId: string, weekday: Weekday, period: number, subject: string, teacherId: string): TimetableCell => ({
  classId,
  weekday,
  period,
  subject,
  teacherId,
});

// 담임 A(6-1)는 매일 1·2교시 수업, 담임 B·C·D는 수업 없음(보결 후보)
const data: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: [t("A", "homeroom", 6), t("B", "homeroom", 6), t("C", "homeroom", 6), t("D", "homeroom", 6)],
  classes: [{ id: "6-1", grade: 6, name: "1", homeroomTeacherId: "A" }],
  baseTimetable: ([1, 2, 3, 4, 5] as Weekday[]).flatMap((d) => [cell("6-1", d, 1, "국어", "A"), cell("6-1", d, 2, "수학", "A")]),
  calendar: [{ date: "2026-12-11", name: "개교기념일", source: "manual" }],
};
const rules = { ...defaultSubRules(data.school), maxPerDay: 0 };
const empty: SubstituteData = { absences: [], assignments: [], skips: [] };

describe("기간 결근", () => {
  it("수업일만 날마다 한 줄씩, 같은 묶음으로 (주말·학사일정 쉬는 날 제외)", () => {
    // 12/7(월) ~ 12/14(월): 12/11 개교기념일, 12/12·13 주말 제외 → 5일
    const dates = rangeSchoolDays(data, "2026-12-07", "2026-12-14");
    expect(dates).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-14"]);
    const abs = makeRangeAbsences({ teacherId: "A", periods: [], reason: "연가", memo: "신혼여행" }, dates);
    expect(new Set(abs.map((a) => a.groupId)).size).toBe(1);
    expect(abs[0].groupId).toBeTruthy();
    // 하루면 묶음 없음
    expect(makeRangeAbsences({ teacherId: "A", periods: [], reason: "병가" }, ["2026-12-07"])[0].groupId).toBeUndefined();
  });

  it("기간 전체 자동 배정: 날짜 순서로 고르게 나누고, 묶음 지우기는 배정도 함께 지운다", () => {
    const dates = rangeSchoolDays(data, "2026-12-07", "2026-12-10"); // 4일 × 2교시 = 8칸
    const abs = makeRangeAbsences({ teacherId: "A", periods: [], reason: "연가" }, dates);
    const sub: SubstituteData = { ...empty, absences: abs };
    const r = autoAssignDates(data, sub, rules, dates);
    expect(r.assigned).toBe(8);
    expect(r.left).toEqual([]);
    // 누적이 바로 반영되어 B·C·D가 2~3번씩 고르게 맡는다
    const counts = ["B", "C", "D"].map((id) => r.sub.assignments.filter((a) => a.subTeacherId === id).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    const gid = abs[0].groupId!;
    expect(absenceGroup(r.sub, gid)).toHaveLength(4);
    const removed = removeAbsenceGroup(r.sub, gid);
    expect([removed.absences.length, removed.assignments.length]).toEqual([0, 0]);
  });

  it("하루 한도를 지키고, 못 한 칸은 남는다", () => {
    const one = { ...data, teachers: [t("A", "homeroom", 6), t("B", "homeroom", 6)] };
    const dates = ["2026-12-07"];
    const sub: SubstituteData = { ...empty, absences: makeRangeAbsences({ teacherId: "A", periods: [], reason: "병가" }, dates) };
    const r = autoAssignDates(one, sub, { ...rules, maxPerDay: 1, dayLimitMode: "hard" }, dates);
    expect(r.assigned).toBe(1);
    expect(r.left).toHaveLength(1);
    // soft(처음 값): 다른 사람이 없으니 B가 '어쩔 수 없이' 둘 다 맡는다
    const s = autoAssignDates(one, sub, { ...rules, maxPerDay: 1 }, dates);
    expect([s.assigned, s.left.length]).toEqual([2, 0]);
  });

  it("soft: 하루 최대 안의 사람이 있으면 한 사람에게 몰지 않는다", () => {
    const three = { ...data, teachers: [t("A", "homeroom", 6), t("B", "homeroom", 6), t("C", "homeroom", 6)] };
    const dates = ["2026-12-07"];
    const sub: SubstituteData = { ...empty, absences: makeRangeAbsences({ teacherId: "A", periods: [], reason: "병가" }, dates) };
    const s = autoAssignDates(three, sub, { ...rules, maxPerDay: 1 }, dates);
    const counts = ["B", "C"].map((id) => s.sub.assignments.filter((a) => a.subTeacherId === id).length);
    expect(counts).toEqual([1, 1]);
  });
});

describe("기간제 선생님", () => {
  const withCover: SchoolData = {
    ...data,
    teachers: [...data.teachers, t("K", "homeroom", 6)],
    covers: [{ id: "cv1", teacherId: "A", coverTeacherId: "K", from: "2026-12-07", to: "2026-12-31" }],
  };

  it("기간 동안 원래 선생님 칸이 기간제 선생님으로 바뀐다 (기간 밖은 그대로)", () => {
    expect(cellsOn(withCover, "2026-12-08").map((c) => c.teacherId)).toEqual(["K", "K"]);
    expect(cellsOn(withCover, "2026-12-04").map((c) => c.teacherId)).toEqual(["A", "A"]);
    // 기간제 선생님의 주당 시수 = 원래 선생님 시수
    expect(weeklyHours(withCover).get("K")).toBe(10);
  });

  it("원래 선생님은 보결 후보에서 빠지고, 저장할 때 가상 결근은 빠진다", () => {
    const sub = withEscorts(empty, [], withCover);
    expect(coverAbsences(withCover)).toHaveLength(rangeSchoolDays(withCover, "2026-12-07", "2026-12-31").length);
    // 12/8에 B가 결근 → 후보에 A(휴직 중)는 안 됨, K(기간제)는 그 시간 수업 있음
    const subB = { ...sub, absences: [...sub.absences, { id: "b1", teacherId: "B", date: "2026-12-08", periods: [], reason: "병가" as const }] };
    const withB = { ...withCover, baseTimetable: [...withCover.baseTimetable, cell("6-1", 2, 3, "사회", "B")] };
    const slot = neededSlots(withB, subB, "2026-12-08")[0];
    const ranking = rankCandidates(withB, subB, rules, slot);
    const a = ranking.find((c) => c.teacher.id === "A");
    expect(a?.available ?? false).toBe(false);
    expect(eligibleTeachers(withB, rules).map((x) => x.id)).toContain("K");
    // A 결근으로 생기는 보결 칸은 없다 (K가 맡음)
    expect(neededSlots(withCover, sub, "2026-12-08")).toEqual([]);
    expect(withoutEscorts(subB).absences.map((x) => x.id)).toEqual(["b1"]);
  });
});
