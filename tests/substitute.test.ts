import { describe, expect, it } from "vitest";
import { dayStatus, neededSlots, overlappingAbsence } from "@/lib/substitute/availability";
import { assignSubstitute, eligibleTeachers, rankCandidates, rankSlots, removeAbsence } from "@/lib/substitute/ranking";
import { defaultSubRules, nextSchoolDay, resolveSubRules, weekdayOf } from "@/lib/substitute/rules";
import type { SchoolData, SubRules, SubstituteData, Teacher, TimetableCell } from "@/lib/types";

const MON = "2026-11-30";
const TUE = "2026-12-01";

const t = (id: string, displayName: string, type: Teacher["type"], grade?: number): Teacher => ({
  id,
  displayName,
  type,
  grade,
  excludeFromSub: false,
});
const cell = (classId: string, weekday: 1 | 2, period: number, subject: string, teacherId: string): TimetableCell => ({
  classId,
  weekday,
  period,
  subject,
  teacherId,
});

// 가상 학교: 6학년 3반 + 체육전담 + 교감 + 보건
const data: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: [
    t("A", "6-1 담임", "homeroom", 6),
    t("B", "6-2 담임", "homeroom", 6),
    t("C", "6-3 담임", "homeroom", 6),
    t("PE", "체육전담A", "specialist"),
    t("VP", "교감", "admin"),
    t("N", "보건교사", "nonHomeroom"),
  ],
  classes: [
    { id: "6-1", grade: 6, name: "1", homeroomTeacherId: "A" },
    { id: "6-2", grade: 6, name: "2", homeroomTeacherId: "B" },
    { id: "6-3", grade: 6, name: "3", homeroomTeacherId: "C" },
  ],
  baseTimetable: [
    cell("6-1", 1, 1, "국어", "A"),
    cell("6-2", 1, 1, "체육", "PE"),
    cell("6-3", 1, 1, "국어", "C"),
    cell("6-1", 1, 2, "수학", "A"),
    cell("6-2", 1, 2, "국어", "B"),
    cell("6-1", 2, 1, "국어", "A"),
    cell("6-3", 2, 2, "사회", "C"),
  ],
};

const rules: SubRules = defaultSubRules(data.school);
const absentA: SubstituteData = {
  absences: [{ id: "ab1", teacherId: "A", date: MON, periods: [], reason: "병가" }],
  assignments: [],
  skips: [],
};
const slotP1 = { date: MON, period: 1, classId: "6-1", subject: "국어", absentTeacherId: "A" };
const names = (cs: { teacher: Teacher }[]) => cs.map((c) => c.teacher.id);

describe("날짜", () => {
  it("요일을 구하고 주말은 null", () => {
    expect(weekdayOf(MON)).toBe(1);
    expect(weekdayOf("2026-11-28")).toBeNull();
    expect(nextSchoolDay("2026-11-28")).toBe(MON);
  });
});

describe("보결이 필요한 칸", () => {
  it("결근한 교사의 그날 수업을 모두 찾는다", () => {
    const slots = neededSlots(data, absentA, MON);
    expect(slots.map((s) => [s.period, s.classId, s.subject])).toEqual([
      [1, "6-1", "국어"],
      [2, "6-1", "수학"],
    ]);
  });

  it("일부 교시만 빠지면 그 교시만", () => {
    const sub = { ...absentA, absences: [{ ...absentA.absences[0], periods: [2] }] };
    expect(neededSlots(data, sub, MON).map((s) => s.period)).toEqual([2]);
  });

  it("학사일정 쉬는 날에는 수업이 없어 보결도 필요 없다", () => {
    const off = { ...data, calendar: [{ date: MON, name: "개교기념일", source: "manual" as const }] };
    expect(neededSlots(off, absentA, MON)).toEqual([]);
    expect(nextSchoolDay("2026-11-28", [MON])).toBe(TUE);
  });

  it("주말에는 없다", () => {
    expect(neededSlots(data, { ...absentA, absences: [{ ...absentA.absences[0], date: "2026-11-28" }] }, "2026-11-28")).toEqual([]);
  });
});

describe("보결 순번", () => {
  it("관리자·결근자는 빼고, 수업 있는 교사는 사유와 함께 불가능", () => {
    const ranking = rankCandidates(data, absentA, rules, slotP1);
    expect(names(ranking)).not.toContain("VP");
    expect(names(ranking)).not.toContain("A");
    const c = ranking.find((x) => x.teacher.id === "C")!;
    expect(c).toMatchObject({ available: false, reason: "수업 있음(6-3 국어)", hasClass: true });
  });

  it("기본 규칙: 누적 적은 순 → 시수 적은 순, 첫 가능 교사를 추천", () => {
    const ranking = rankCandidates(data, absentA, rules, slotP1);
    // 누적은 모두 0 → 시수: B 1시간(1교시 비어 있음) → 추천
    expect(ranking.find((c) => c.recommended)).toMatchObject({ teacher: { id: "B" }, available: true });
    expect(ranking.filter((c) => c.recommended)).toHaveLength(1);
  });

  it("최후 순번(비담임): 시수가 0이어도 맨 뒤, 다른 교사가 모두 안 될 때만 추천", () => {
    const ranking = rankCandidates(data, absentA, rules, slotP1);
    expect(ranking.at(-1)).toMatchObject({ teacher: { id: "N" }, lastResort: true, available: true, recommended: false });

    // B도 결근이면 1교시에 비어 있는 담임·전담이 없다 → 보건교사 추천
    const noOne: SubstituteData = {
      ...absentA,
      absences: [...absentA.absences, { id: "ab9", teacherId: "B", date: MON, periods: [], reason: "출장" }],
    };
    const r2 = rankCandidates(data, noOne, rules, slotP1);
    expect(r2.find((c) => c.recommended)).toMatchObject({ teacher: { id: "N" }, lastResort: true });
  });

  it("최후 순번 유형을 비우면 일반 순번, 제외 유형에 넣으면 아예 빠진다", () => {
    const normal = rankCandidates(data, absentA, { ...rules, lastResortTypes: [] }, slotP1);
    expect(normal.find((c) => c.recommended)!.teacher.id).toBe("N"); // 시수 0이라 맨 앞
    const excluded = rankCandidates(data, absentA, { ...rules, lastResortTypes: [], excludeTypes: ["admin", "nonHomeroom"] }, slotP1);
    expect(names(excluded)).not.toContain("N");
  });

  it("원어민은 단독으로 수업할 수 없어 처음 값에서 보결 대상이 아니다 (12/2)", () => {
    expect(defaultSubRules(data.school).excludeTypes).toEqual(["admin", "principal", "native"]);
  });

  it("교감·교장을 따로 정한다 (12/4). 예전 규칙은 교장이 관리자(교감) 설정을 따른다", () => {
    // 교감은 포함, 교장은 제외
    const both = { ...rules, excludeTypes: ["principal" as const], lastResortTypes: [] };
    expect(eligibleTeachers({ ...data, teachers: [...data.teachers, t("P", "교장", "principal")] }, both).map((x) => x.id)).toContain("VP");
    expect(eligibleTeachers({ ...data, teachers: [...data.teachers, t("P", "교장", "principal")] }, both).map((x) => x.id)).not.toContain("P");
    // 12/4 전에 저장한 규칙: excludeTypes 에 admin 만 있으면 교장도 제외
    const old = resolveSubRules({ school: data.school, subRules: { ...rules, excludeTypes: ["admin", "native"], lastResortTypes: [] } });
    expect(old.excludeTypes).toContain("principal");
    const oldIn = resolveSubRules({ school: data.school, subRules: { ...rules, excludeTypes: ["native"], lastResortTypes: [] } });
    expect(oldIn.excludeTypes).not.toContain("principal");
  });

  it("예전에 저장한 규칙(새 항목 없음)에도 기본값이 채워진다", () => {
    const old = { ...rules } as Partial<SubRules>;
    delete old.lastResortTypes;
    expect(resolveSubRules({ school: data.school, subRules: old }).lastResortTypes).toEqual(["nonHomeroom"]);
  });

  it("누적 횟수가 많으면 뒤로 간다 (누적 시작일 이전 기록은 세지 않는다)", () => {
    const old = { id: "x", date: "2026-07-01", period: 1, classId: "6-2", subject: "국어", absentTeacherId: "B", subTeacherId: "B" };
    const recent = { ...old, id: "y", date: "2026-11-02", subTeacherId: "N" };
    const ranking = rankCandidates(data, { ...absentA, assignments: [old, recent] }, rules, slotP1);
    expect(ranking.find((c) => c.teacher.id === "B")!.subCount).toBe(0);
    expect(ranking.find((c) => c.teacher.id === "N")!.subCount).toBe(1);
    expect(ranking.find((c) => c.recommended)!.teacher.id).toBe("B");
  });

  it("같은 시간에 이미 보결이면 불가능", () => {
    const absentAC: SubstituteData = {
      ...absentA,
      absences: [...absentA.absences, { id: "ab2", teacherId: "C", date: MON, periods: [1], reason: "출장" }],
    };
    const r1 = rankCandidates(data, absentAC, rules, slotP1);
    const after = assignSubstitute(absentAC, slotP1, "N", r1);
    const r2 = rankCandidates(data, after, rules, { date: MON, period: 1, classId: "6-3", absentTeacherId: "C" });
    expect(r2.find((c) => c.teacher.id === "N")!.reason).toBe("이미 보결(6-1)");
    // 다른 결근자도 목록에는 보이되 사유가 붙는다
    expect(r2.find((c) => c.teacher.id === "A")!.reason).toBe("결근(병가)");
  });

  it("하루 최대 횟수를 넘기면 불가능 (hard)", () => {
    const one = assignSubstitute(absentA, slotP1, "N", rankCandidates(data, absentA, rules, slotP1));
    const strict = { ...rules, maxPerDay: 1, dayLimitMode: "hard" as const };
    const r = rankCandidates(data, one, strict, { ...slotP1, period: 2 });
    expect(r.find((c) => c.teacher.id === "N")!.reason).toBe("오늘 보결 1회");
    expect(rankCandidates(data, one, { ...rules, maxPerDay: 0 }, { ...slotP1, period: 2 }).find((c) => c.teacher.id === "N")!.available).toBe(true);
  });

  it("하루 최대를 넘으면 맨 뒤, 다른 교사가 모두 안 될 때만 추천 (soft, 처음 값)", () => {
    expect(rules.dayLimitMode).toBe("soft");
    // 예전 규칙 파일(항목 없음)도 soft
    expect(resolveSubRules({ school: data.school, subRules: { maxPerDay: 2 } }).dayLimitMode).toBe("soft");
    // 보건(N)을 최후 순번에서 빼고 월 1교시에 1회 맡긴 뒤 → 월 2교시 순번
    const soft = { ...rules, maxPerDay: 1, lastResortTypes: [] };
    const one = assignSubstitute(absentA, slotP1, "N", rankCandidates(data, absentA, soft, slotP1));
    const r = rankCandidates(data, one, soft, { ...slotP1, period: 2 });
    expect(r.find((c) => c.teacher.id === "N")).toMatchObject({ available: true, overDayLimit: true, reason: null });
    expect(names(r).at(-1)).toBe("N");
    expect(r.find((c) => c.recommended)!.teacher.id).not.toBe("N");
  });

  it("soft: 하루 최대 안의 교사가 없으면 '어쩔 수 없이' 추천, hard면 추천 없음", () => {
    // 보결할 수 있는 사람이 보건(N)뿐인 학교: 월 1·2교시 모두 N
    const small: SchoolData = { ...data, teachers: data.teachers.filter((x) => x.id === "A" || x.id === "N") };
    const slots = neededSlots(small, absentA, MON);
    const soft = rankSlots(small, absentA, { ...rules, maxPerDay: 1 }, slots);
    expect(soft[0].find((c) => c.recommended)).toMatchObject({ teacher: { id: "N" }, overDayLimit: false });
    expect(soft[1].find((c) => c.recommended)).toMatchObject({ teacher: { id: "N" }, overDayLimit: true });
    const hard = rankSlots(small, absentA, { ...rules, maxPerDay: 1, dayLimitMode: "hard" }, slots);
    expect(hard[1].find((c) => c.recommended)).toBeUndefined();
  });

  it("한 달 최대 횟수(보결수당 월 한도)를 넘기면 그달은 불가능, 다음 달은 다시 가능", () => {
    const past = (id: string, date: string) => ({
      id,
      date,
      period: 3,
      classId: "6-2",
      subject: "국어",
      absentTeacherId: "C",
      subTeacherId: "B",
    });
    // B는 11월에 이미 2회, 10월에 1회
    const sub = { ...absentA, assignments: [past("m1", "2026-11-02"), past("m2", "2026-11-16"), past("m0", "2026-10-30")] };
    const capped = rankCandidates(data, sub, { ...rules, maxPerMonth: 2 }, slotP1);
    expect(capped.find((c) => c.teacher.id === "B")).toMatchObject({ monthCount: 2, available: false, reason: "이번 달 2회 (월 한도)" });

    expect(rankCandidates(data, sub, { ...rules, maxPerMonth: 3 }, slotP1).find((c) => c.teacher.id === "B")!.available).toBe(true);
    expect(rankCandidates(data, sub, { ...rules, maxPerMonth: 0 }, slotP1).find((c) => c.teacher.id === "B")!.available).toBe(true);

    // 12월 1일 칸이면 11월 기록은 세지 않는다
    const dec = rankCandidates(data, sub, { ...rules, maxPerMonth: 2 }, { date: TUE, period: 1, classId: "6-1", absentTeacherId: "A" });
    expect(dec.find((c) => c.teacher.id === "B")!.monthCount).toBe(0);
  });

  it("같은 학년 우선 / 고정 순번 기준", () => {
    const grade = rankCandidates(data, absentA, { ...rules, order: ["sameGradeFirst"] }, slotP1);
    expect(grade.find((c) => c.recommended)!.teacher.id).toBe("B");
    const fixed = rankCandidates(data, absentA, { ...rules, order: ["fixedOrder"], fixedOrder: ["PE", "C", "B", "N"] }, slotP1);
    expect(names(fixed)).toEqual(["PE", "C", "B", "N"]);
    expect(fixed.find((c) => c.recommended)!.teacher.id).toBe("B");
  });
});

describe("건너뛴 사람 처리", () => {
  const fixedRules: SubRules = { ...rules, order: ["fixedOrder"], fixedOrder: ["C", "B", "N", "PE"] };

  it("우선 배정: 수업이 있어 건너뛴 교사는 다음 보결 때 맨 앞", () => {
    const r1 = rankCandidates(data, absentA, fixedRules, slotP1); // C는 1교시 수업 → B 추천
    expect(r1.find((c) => c.recommended)!.teacher.id).toBe("B");
    const after = assignSubstitute(absentA, slotP1, "B", r1);
    expect(after.skips.map((s) => s.teacherId)).toEqual(["C"]);

    // 다음 날 1교시: C는 비어 있고 우선권이 있다
    const withTue = { ...after, absences: [...after.absences, { id: "ab3", teacherId: "A", date: TUE, periods: [], reason: "병가" as const }] };
    const r2 = rankCandidates(data, withTue, { ...fixedRules, fixedOrder: ["N", "B", "C", "PE"] }, { date: TUE, period: 1, classId: "6-1", absentTeacherId: "A" });
    expect(r2[0]).toMatchObject({ teacher: { id: "C" }, hasPriority: true, recommended: true });

    // C가 한 번 맡으면 우선권이 사라진다
    const used = assignSubstitute(withTue, { date: TUE, period: 1, classId: "6-1", subject: "국어", absentTeacherId: "A" }, "C", r2);
    const r3 = rankCandidates(data, used, { ...fixedRules, fixedOrder: ["N", "B", "C", "PE"] }, { date: TUE, period: 3, classId: "6-1", absentTeacherId: "A" });
    expect(r3.find((c) => c.teacher.id === "C")!.hasPriority).toBe(false);
  });

  it("그냥 넘김: 우선권이 생기지 않는다", () => {
    const pass = { ...fixedRules, skipHandling: "pass" as const };
    const after = assignSubstitute(absentA, slotP1, "B", rankCandidates(data, absentA, pass, slotP1));
    const r = rankCandidates(data, after, pass, { date: TUE, period: 1, classId: "6-1", absentTeacherId: "A" });
    expect(r.every((c) => !c.hasPriority)).toBe(true);
  });

  it("배정을 바꾸면 이전 건너뜀 기록도 지운다", () => {
    const r1 = rankCandidates(data, absentA, fixedRules, slotP1);
    const once = assignSubstitute(absentA, slotP1, "B", r1);
    const changed = assignSubstitute(once, slotP1, "N", rankCandidates(data, once, fixedRules, slotP1));
    expect(changed.assignments).toHaveLength(1);
    expect(changed.assignments[0].subTeacherId).toBe("N");
    expect(changed.skips.every((s) => s.assignmentId === changed.assignments[0].id)).toBe(true);
  });
});

describe("외부강사 변경과 연동", () => {
  const ext = (classId: string, period: number) => ({
    date: MON,
    classId,
    period,
    before: null,
    after: { subject: "코딩", teacherId: null, external: { programId: "p", instructor: "코딩강사A" } },
  });

  // 11/30 사용자: 외부강사는 수업만 하고 담임은 교실에 함께 있어야 한다
  it("담임이 결근하면 외부강사 수업 시간도 보결이 필요하다", () => {
    const slots = neededSlots(data, absentA, MON, [ext("6-1", 1)]);
    expect(slots.map((s) => s.period)).toEqual([1, 2]);
    expect(slots[0].subject).toBe("코딩(외부강사)");
  });

  it("외부강사 시간에도 그 반 담임은 '수업 있음'이다", () => {
    expect(dayStatus(data, absentA, MON, [ext("6-2", 2)]).get("B")![2].kind).toBe("class");
    const r = rankCandidates(data, absentA, rules, { date: MON, period: 2, classId: "6-1", absentTeacherId: "A" }, [ext("6-2", 2)]);
    expect(r.find((c) => c.teacher.id === "B")).toMatchObject({ available: false, reason: "수업 있음(6-2 코딩(외부강사))" });
  });
});

describe("그날 상태표·결근 삭제", () => {
  it("교사×교시마다 수업·결근·보결·빈 시간을 표시", () => {
    const after = assignSubstitute(absentA, slotP1, "N", rankCandidates(data, absentA, rules, slotP1));
    const status = dayStatus(data, after, MON);
    expect(status.get("A")![1]).toMatchObject({ kind: "absent", cell: { subject: "국어" } });
    expect(status.get("PE")![1]).toMatchObject({ kind: "class" });
    expect(status.get("N")![1]).toMatchObject({ kind: "sub", assignment: { classId: "6-1" } });
    expect(status.get("B")![1]).toEqual({ kind: "free" });
  });

  it("결근을 지우면 그 결근의 배정도 지운다", () => {
    const after = assignSubstitute(absentA, slotP1, "N", rankCandidates(data, absentA, rules, slotP1));
    const removed = removeAbsence(after, "ab1");
    expect(removed.absences).toEqual([]);
    expect(removed.assignments).toEqual([]);
  });
});

describe("12/3 검토에서 고친 것", () => {
  it("같은 교사 결근을 두 번 넣어도 보결 칸은 한 번만", () => {
    const twice = { ...absentA, absences: [...absentA.absences, { ...absentA.absences[0], id: "ab2" }] };
    expect(neededSlots(data, twice, MON)).toHaveLength(neededSlots(data, absentA, MON).length);
  });

  it("겹치는 결근을 찾는다 (하루 전체·교시 겹침)", () => {
    expect(overlappingAbsence(absentA, "A", MON, [2])?.id).toBe("ab1"); // 하루 전체와 겹침
    const part = { ...absentA, absences: [{ id: "p", teacherId: "C", date: MON, periods: [1, 2], reason: "출장" as const }] };
    expect(overlappingAbsence(part, "C", MON, [2, 3])?.id).toBe("p");
    expect(overlappingAbsence(part, "C", MON, [3, 4])).toBeNull();
    expect(overlappingAbsence(part, "C", MON, [])?.id).toBe("p"); // 새로 넣는 것이 하루 전체
    expect(overlappingAbsence(part, "C", TUE, [1])).toBeNull();
    expect(overlappingAbsence(part, "B", MON, [1])).toBeNull();
  });

  it("같은 교시 두 반에 같은 교사를 추천하지 않는다", () => {
    // 1교시: 6-1 담임 A, 6-3 담임 C 결근 → 빈 사람은 B와 보건(최후 순번)
    const two = { ...absentA, absences: [...absentA.absences, { id: "abC", teacherId: "C", date: MON, periods: [1], reason: "연가" as const }] };
    const slots = neededSlots(data, two, MON).filter((s) => s.period === 1);
    expect(slots.map((s) => s.classId)).toEqual(["6-1", "6-3"]);
    // 칸마다 따로 세면 둘 다 B
    expect(slots.map((s) => rankCandidates(data, two, rules, s).find((c) => c.recommended)!.teacher.id)).toEqual(["B", "B"]);
    const [r1, r3] = rankSlots(data, two, rules, slots);
    expect(r1.find((c) => c.recommended)!.teacher.id).toBe("B");
    expect(r3.find((c) => c.recommended)!.teacher.id).toBe("N");
    expect(r3.find((c) => c.teacher.id === "B")).toMatchObject({ available: true, heldFor: "6-1", recommended: false });
  });

  it("건너뛴 우선권은 날짜가 아니라 배정한 차례로 풀린다", () => {
    const mk = (id: string, date: string, period: number, subTeacherId: string) => ({ id, date, period, classId: "6-1", subject: "국어", absentTeacherId: "A", subTeacherId });
    const abs = [absentA.absences[0], { id: "abT", teacherId: "A", date: TUE, periods: [], reason: "병가" as const }];
    // 먼저 화요일 보결에서 C가 수업 있어 건너뜀 (B 배정)
    const skipped: SubstituteData = { absences: abs, assignments: [mk("s1", TUE, 1, "B")], skips: [{ date: TUE, period: 1, teacherId: "C", assignmentId: "s1" }] };
    const slotMonP2 = { date: MON, period: 2, classId: "6-1", absentTeacherId: "A" };
    expect(rankCandidates(data, skipped, rules, slotMonP2).find((c) => c.teacher.id === "C")!.hasPriority).toBe(true);
    // 그 뒤에 (더 앞 날짜인) 월요일 결근을 넣어 C를 배정 → 우선권이 풀려야 한다
    const later = { ...skipped, assignments: [...skipped.assignments, mk("s2", MON, 2, "C")] };
    const slotTueP1Other = { date: TUE, period: 3, classId: "6-1", absentTeacherId: "A" };
    expect(rankCandidates(data, later, rules, slotTueP1Other).find((c) => c.teacher.id === "C")!.hasPriority).toBe(false);
  });
});
