import { describe, expect, it } from "vitest";
import { generatePlans } from "@/lib/scheduler/externalAssign";
import { eventChanges, eventConflicts, eventOverlaps, eventSaveConflicts, makeupItems, withEscorts, withoutEscorts } from "@/lib/scheduler/events";
import { dayStatus, neededSlots } from "@/lib/substitute/availability";
import { assignSubstitute, rankCandidates, unassignSubstitute } from "@/lib/substitute/ranking";
import { defaultSubRules } from "@/lib/substitute/rules";
import type { ExternalProgram, SchoolData, SchoolEvent, SubstituteData, Teacher, TimetableCell } from "@/lib/types";

const MON = "2026-12-07";
const t = (id: string, type: Teacher["type"], grade?: number): Teacher => ({ id, displayName: id, type, grade, excludeFromSub: false });
const c = (classId: string, period: number, subject: string, teacherId: string): TimetableCell => ({ classId, weekday: 1, period, subject, teacherId });

// 6학년 2반 + 5학년 1반, 체육전담(PE)은 6-1과 5-1, 과학전담(SCI)은 6-2
const data: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: [t("A", "homeroom", 6), t("B", "homeroom", 6), t("E", "homeroom", 5), t("PE", "specialist"), t("SCI", "specialist")],
  classes: [
    { id: "6-1", grade: 6, name: "1", homeroomTeacherId: "A" },
    { id: "6-2", grade: 6, name: "2", homeroomTeacherId: "B" },
    { id: "5-1", grade: 5, name: "1", homeroomTeacherId: "E" },
  ],
  baseTimetable: [
    c("6-1", 1, "국어", "A"),
    c("6-1", 2, "체육", "PE"),
    c("6-2", 1, "국어", "B"),
    c("6-2", 2, "과학", "SCI"),
    c("5-1", 1, "국어", "E"),
    c("5-1", 2, "수학", "E"),
    c("5-1", 3, "체육", "PE"),
  ],
};

const trip: SchoolEvent = {
  id: "ev1",
  grade: 6,
  name: "현장체험학습",
  dates: [MON],
  periods: [],
  classIds: ["6-1", "6-2"],
  escortTeacherIds: ["PE"],
};
const rules = defaultSubRules(data.school);
const changes = eventChanges(data, [trip]);
const noSub: SubstituteData = { absences: [], assignments: [], skips: [] };

describe("행사 → 시간표 변경", () => {
  it("대상 반의 수업 칸이 모두 행사로 바뀌고, 담임이 함께 있다", () => {
    expect(changes).toHaveLength(4);
    expect(changes.find((x) => x.classId === "6-1" && x.period === 2)!.after).toMatchObject({
      subject: "현장체험학습",
      teacherId: "A",
      event: { name: "현장체험학습" },
    });
    expect(dayStatus(data, noSub, MON, changes).get("A")![2].kind).toBe("class");
  });

  it("인솔하지 않는 전담(과학)은 수업이 빠져 빈 시간이 된다", () => {
    expect(dayStatus(data, noSub, MON).get("SCI")![2].kind).toBe("class");
    expect(dayStatus(data, noSub, MON, changes).get("SCI")![2].kind).toBe("free");
  });
});

describe("행사끼리 겹칠 때", () => {
  const second: SchoolEvent = { ...trip, id: "ev2", name: "학예회 연습", classIds: ["6-1"], periods: [2], escortTeacherIds: [] };

  it("같은 칸은 먼저 등록한 행사로 한 번만 계산된다 (결손이 두 번 세어지지 않음)", () => {
    const ch = eventChanges(data, [trip, second]);
    expect(ch).toHaveLength(4);
    expect(ch.find((x) => x.classId === "6-1" && x.period === 2)!.after.event!.name).toBe("현장체험학습");
    const m = makeupItems(data, [trip, second]);
    const keys = [...m.values()].flat().map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(m.get("PE")).toHaveLength(1);
  });

  it("나중에 넣은 행사에 '어느 행사와 몇 칸 겹치는지' 알려 준다", () => {
    expect(eventOverlaps(data, [trip, second]).get("ev2")).toEqual([{ otherName: "현장체험학습", cells: 1 }]);
    expect(eventOverlaps(data, [trip]).size).toBe(0);
  });
});

describe("행사 저장 전 겹침 검사 (겹치면 저장하지 않음)", () => {
  it("다른 행사와 겹치면 알려 주고, 겹치지 않으면 빈 목록", () => {
    const clash: SchoolEvent = { ...trip, id: "ev3", name: "학예회", classIds: ["6-2"], periods: [1] };
    expect(eventSaveConflicts(data, clash, [trip], [])).toEqual([`행사 '현장체험학습'과(와) 1칸이 겹칩니다 (${MON}).`]);
    const otherDay: SchoolEvent = { ...clash, dates: ["2026-12-14"] };
    expect(eventSaveConflicts(data, otherDay, [trip], [])).toEqual([]);
  });

  it("자기 자신(고치기)은 겹침으로 보지 않는다", () => {
    expect(eventSaveConflicts(data, trip, [trip], [])).toEqual([]);
  });

  it("확정된 외부강사 회차와 겹치면 알려 준다", () => {
    const program: ExternalProgram = {
      id: "p",
      grade: 6,
      name: "코딩",
      instructor: "강사",
      classIds: ["6-1"],
      hoursPerClass: 1,
      blockSize: 1,
      slots: [{ weekday: 1, period: 1 }],
      startDate: MON,
      endDate: MON,
      excludeDates: [],
      pattern: "asap",
      perDay: 4,
      sessions: [],
    };
    const confirmed = { ...program, sessions: generatePlans(data, program).plans[0].sessions };
    const msgs = eventSaveConflicts(data, trip, [], [confirmed]);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toContain("외부강사 '코딩' 확정 회차와 1칸");
  });
});

describe("전담 결손 목록", () => {
  it("빠지는 전담 수업을 선생님별로 모은다", () => {
    const m = makeupItems(data, [trip]);
    expect([...m.keys()].sort()).toEqual(["PE", "SCI"]);
    expect(m.get("PE")!.map((x) => `${x.date} ${x.period} ${x.classId} ${x.subject}`)).toEqual([`${MON} 2 6-1 체육`]);
  });
});

describe("인솔 지원 교사", () => {
  const sub = withEscorts(noSub, [trip]);

  it("인솔 교사의 다른 반 수업은 보결이 필요한 칸으로 나온다", () => {
    const slots = neededSlots(data, sub, MON, changes);
    expect(slots.map((s) => `${s.period} ${s.classId} ${s.subject} ${s.absence.reason}`)).toEqual(["3 5-1 체육 행사 인솔"]);
  });

  it("인솔 교사는 행사 시간 동안 보결 불가 (행사 인솔), 인솔하지 않는 전담은 후보", () => {
    const withE: SubstituteData = { ...sub, absences: [...sub.absences, { id: "ab", teacherId: "E", date: MON, periods: [], reason: "병가" }] };
    const r = rankCandidates(data, withE, rules, { date: MON, period: 2, classId: "5-1", absentTeacherId: "E" }, changes);
    expect(r.find((x) => x.teacher.id === "PE")!.reason).toBe("행사 인솔(현장체험학습)");
    expect(r.find((x) => x.teacher.id === "SCI")!.available).toBe(true);
    expect(r.find((x) => x.teacher.id === "B")!.reason).toBe("수업 있음(6-2 현장체험학습)");
  });

  it("빈 시간 격자에도 행사 인솔로 표시된다", () => {
    const s = dayStatus(data, sub, MON, changes).get("PE")![3];
    expect(s).toMatchObject({ kind: "absent", absence: { reason: "행사 인솔" } });
  });

  it("저장할 때는 자동으로 만든 행사 인솔을 뺀다", () => {
    expect(withoutEscorts(sub).absences).toEqual([]);
  });
});

describe("행사 날 담임 결근 → 인솔 대체 (하루 한 사람)", () => {
  // 6-1 담임 A가 체험학습 날 병가 (인솔 지원 교사 없음)
  const noEscort = { ...trip, escortTeacherIds: [] };
  const ch = eventChanges(data, [noEscort]);
  const sickA: SubstituteData = { ...noSub, absences: [{ id: "ab", teacherId: "A", date: MON, periods: [], reason: "병가" }] };

  it("행사 칸은 교시마다가 아니라 '인솔 대체' 한 칸으로 묶인다", () => {
    const slots = neededSlots(data, sickA, MON, ch);
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ classId: "6-1", periods: [1, 2], subject: "현장체험학습 인솔 대체", escortCover: { eventName: "현장체험학습" } });
  });

  it("행사 시간 내내 비어 있는 사람만 맡을 수 있다", () => {
    const slot = neededSlots(data, sickA, MON, ch)[0];
    const r = rankCandidates(data, sickA, rules, slot, ch);
    // PE: 1교시 비고 2교시(6-1 체육)는 행사로 빠짐, 3교시 5-1 체육은 행사 시간 밖 → 가능
    expect(r.find((x) => x.teacher.id === "PE")!.available).toBe(true);
    // E(5-1 담임): 1·2교시 수업 → 불가, 교시까지 알려 준다
    expect(r.find((x) => x.teacher.id === "E")!.reason).toBe("수업 있음(1교시 5-1 국어)");
  });

  it("한 번 누르면 행사 시간 모든 교시가 같은 선생님으로 배정되고, 취소도 한꺼번에", () => {
    const slot = neededSlots(data, sickA, MON, ch)[0];
    const r = rankCandidates(data, sickA, rules, slot, ch);
    const after = assignSubstitute(sickA, slot, "PE", r);
    expect(after.assignments.map((a) => `${a.period}:${a.subTeacherId}`)).toEqual(["1:PE", "2:PE"]);
    expect(neededSlots(data, after, MON, ch)[0].assignment?.subTeacherId).toBe("PE");
    expect(dayStatus(data, after, MON, ch).get("PE")![1].kind).toBe("sub");
    expect(unassignSubstitute(after, slot).assignments).toEqual([]);
  });
  it("교시마다 다른 선생님이 배정돼 있으면 '배정됨'이 아니라 다시 배정할 칸으로 보인다 (12/3)", () => {
    const mk = (id: string, period: number, subTeacherId: string) => ({ id, date: MON, period, classId: "6-1", subject: "국어", absentTeacherId: "A", subTeacherId });
    const mixed = { ...sickA, assignments: [mk("x1", 1, "PE"), mk("x2", 2, "SCI")] };
    const slot = neededSlots(data, mixed, MON, ch)[0];
    expect(slot.assignment).toBeNull();
    expect(slot.partial?.map((a) => a.subTeacherId)).toEqual(["PE", "SCI"]);
    // 다시 고르면 두 교시 모두 한 사람으로 바뀐다
    const after = assignSubstitute(mixed, slot, "PE", rankCandidates(data, mixed, rules, slot, ch));
    expect(after.assignments.map((a) => `${a.period}:${a.subTeacherId}`)).toEqual(["1:PE", "2:PE"]);
    expect(neededSlots(data, after, MON, ch)[0].partial).toBeUndefined();
  });

  it("월 한도는 인솔 대체 교시 수만큼 남아 있어야 한다 (12/3)", () => {
    const slot = neededSlots(data, sickA, MON, ch)[0];
    const prev = (id: string, date: string) => ({ id, date, period: 1, classId: "6-2", subject: "국어", absentTeacherId: "B", subTeacherId: "PE" });
    const used2 = { ...sickA, assignments: [prev("m1", "2026-12-01"), prev("m2", "2026-12-02")] };
    const pe = (max: number) => rankCandidates(data, used2, { ...rules, maxPerMonth: max }, slot, ch).find((x) => x.teacher.id === "PE")!;
    expect(pe(3).available).toBe(false); // 2회 + 2교시 > 3
    expect(pe(3).reason).toContain("월 한도 3회");
    expect(pe(4).available).toBe(true); // 2회 + 2교시 = 4
  });
});

describe("행사와 외부강사", () => {
  const program: ExternalProgram = {
    id: "p",
    grade: 6,
    name: "코딩",
    instructor: "강사",
    classIds: ["6-1"],
    hoursPerClass: 1,
    blockSize: 1,
    slots: [{ weekday: 1, period: 1 }],
    startDate: MON,
    endDate: "2026-12-18",
    excludeDates: [],
    pattern: "asap",
    perDay: 4,
    sessions: [],
  };

  it("자동 배정은 행사 시간에 회차를 놓지 않는다", () => {
    const best = generatePlans(data, program, changes).plans[0];
    expect(best.sessions.map((s) => s.date)).toEqual(["2026-12-14"]);
  });

  it("이미 확정된 회차가 행사와 겹치면 알려 준다", () => {
    const confirmed = { ...program, sessions: generatePlans(data, program).plans[0].sessions };
    expect(confirmed.sessions[0].date).toBe(MON);
    expect(eventConflicts(data, [trip], [confirmed])).toMatchObject([{ classId: "6-1", date: MON, period: 1, eventName: "현장체험학습" }]);
  });
});
