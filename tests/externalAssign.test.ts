import { describe, expect, it } from "vitest";
import { alternativesFor, changesOf, generatePlans, moveSession, summarize } from "@/lib/scheduler/externalAssign";
import { TimetableGrid } from "@/lib/scheduler/grid";
import type { ExternalProgram, SchoolData, Teacher, TimetableCell, Weekday } from "@/lib/types";

const t = (id: string, type: Teacher["type"], grade?: number): Teacher => ({ id, displayName: id, type, grade, excludeFromSub: false });
const c = (classId: string, weekday: Weekday, period: number, subject: string, teacherId: string): TimetableCell => ({
  classId,
  weekday,
  period,
  subject,
  teacherId,
});

// 가상: 6학년 3반. A·B·C 담임, PE 체육전담, SCI 과학전담
const data: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: [t("A", "homeroom", 6), t("B", "homeroom", 6), t("C", "homeroom", 6), t("PE", "specialist"), t("SCI", "specialist")],
  classes: [
    { id: "6-1", grade: 6, name: "1", homeroomTeacherId: "A" },
    { id: "6-2", grade: 6, name: "2", homeroomTeacherId: "B" },
    { id: "6-3", grade: 6, name: "3", homeroomTeacherId: "C" },
  ],
  baseTimetable: [
    c("6-1", 1, 1, "국어", "A"),
    c("6-2", 1, 1, "국어", "B"),
    c("6-3", 1, 1, "국어", "C"),
    c("6-1", 2, 3, "국어", "A"),
    c("6-1", 2, 4, "수학", "A"),
    c("6-2", 2, 3, "사회", "B"),
    c("6-2", 2, 4, "국어", "B"),
    c("6-1", 4, 2, "체육", "PE"),
    c("6-2", 4, 2, "국어", "B"),
    c("6-1", 5, 1, "수학", "A"),
    c("6-2", 5, 1, "체육", "PE"),
    c("6-3", 4, 2, "과학", "SCI"),
  ],
};

const base: ExternalProgram = {
  id: "p1",
  grade: 6,
  name: "코딩",
  instructor: "코딩강사A",
  classIds: ["6-1", "6-2"],
  hoursPerClass: 2,
  blockSize: 1,
  slots: [
    { weekday: 2, period: 3 },
    { weekday: 2, period: 4 },
  ],
  startDate: "2026-12-07",
  endDate: "2026-12-18",
  excludeDates: [],
  pattern: "weekly",
  perDay: 4,
  sessions: [],
};

describe("날짜별 시간표 격자", () => {
  it("변경을 얹으면 칸과 교사 위치가 바뀐다", () => {
    const grid = new TimetableGrid(data, [
      { date: "2026-12-10", classId: "6-1", period: 2, before: null, after: { subject: "코딩", teacherId: null } },
    ]);
    expect(grid.cell("2026-12-10", "6-1", 2)?.subject).toBe("코딩");
    expect(grid.teacherClass("2026-12-10", "PE", 2)).toBeNull(); // 체육전담은 그 시간 비게 됨
    expect(grid.teacherClass("2026-12-17", "PE", 2)).toBe("6-1"); // 다른 주는 그대로
  });
});

describe("외부강사 자동 배정", () => {
  it("담임 칸에 먼저 놓는다: 정기형 주 1회, 강사 시간 겹침 없음, 전담 요청 없음", () => {
    const { plans } = generatePlans(data, base);
    const best = plans[0];
    expect(best.placedHours).toBe(4);
    expect(best.requests).toEqual([]);
    // 반마다 주 1회
    for (const cls of ["6-1", "6-2"]) {
      const weeks = best.sessions.filter((s) => s.classId === cls).map((s) => s.date);
      expect(new Set(weeks).size).toBe(2);
    }
    // 강사는 같은 시간에 한 반만
    const keys = best.sessions.flatMap((s) => s.periods.map((p) => `${s.date}|${p}`));
    expect(new Set(keys).size).toBe(keys.length);
    // 빠지는 담임 수업 집계 (나이스 참고용)
    expect(Object.values(best.dropped["6-1"]).reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("담임 칸이 없으면 전담 수업을 같은 학년 다른 반과 맞바꿔 자리를 만든다 → 변경 요청", () => {
    const prog: ExternalProgram = { ...base, classIds: ["6-1"], hoursPerClass: 1, slots: [{ weekday: 4, period: 2 }] };
    const best = generatePlans(data, prog).plans[0];
    expect(best.sessions).toHaveLength(1);
    expect(best.requests).toEqual([
      {
        teacherId: "PE",
        subject: "체육",
        kind: "swapWithClass",
        from: { classId: "6-1", date: "2026-12-10", period: 2 },
        to: { date: "2026-12-11", period: 1 },
        otherClassId: "6-2",
      },
    ]);
    // 결과 시간표: 6-1 목2 코딩, 6-1 금1 체육, 6-2 목2 체육, 6-2 금1 국어
    const grid = new TimetableGrid(data, best.sessions[0].changes);
    expect(grid.cell("2026-12-10", "6-1", 2)?.external?.instructor).toBe("코딩강사A");
    // 외부강사 시간에는 담임(A)이 함께 있다 → A는 그 시간 6-1 수업 중
    expect(grid.cell("2026-12-10", "6-1", 2)?.teacherId).toBe("A");
    expect(grid.teacherClass("2026-12-10", "A", 2)).toBe("6-1");
    expect(grid.cell("2026-12-11", "6-1", 1)).toMatchObject({ subject: "체육", teacherId: "PE" });
    expect(grid.cell("2026-12-10", "6-2", 2)).toMatchObject({ subject: "체육", teacherId: "PE" });
    expect(grid.cell("2026-12-11", "6-2", 1)).toMatchObject({ subject: "국어", teacherId: "B" });
    expect(grid.teacherClass("2026-12-10", "PE", 2)).toBe("6-2");
  });

  it("빠지는 담임 수업: 맞바꾼 상대 반의 담임 수업은 옮겨 갔을 뿐이라 세지 않는다 (12/3)", () => {
    const prog: ExternalProgram = { ...base, classIds: ["6-1"], hoursPerClass: 1, slots: [{ weekday: 4, period: 2 }] };
    const best = generatePlans(data, prog).plans[0];
    // 6-1: 금1 수학이 체육으로 바뀌어 빠짐. 6-2: 목2 국어가 금1로 옮겨 갔을 뿐
    expect(best.dropped).toEqual({ "6-1": { 수학: 1 } });
  });

  it("전담 수업을 비어 있는 시간으로 옮겨 자리를 만들 수도 있다 (맞바꿀 반이 없을 때)", () => {
    const prog: ExternalProgram = { ...base, classIds: ["6-3"], hoursPerClass: 1, slots: [{ weekday: 4, period: 2 }] };
    const best = generatePlans(data, prog).plans[0];
    expect(best.requests[0]).toMatchObject({ teacherId: "SCI", kind: "moveToFree", to: { date: "2026-12-07", period: 1 } });
  });

  it("전담 수업을 옮길 곳도 없으면 배정 못 함 + 이유", () => {
    // 6-3의 담임 칸(월1)이 있는 월요일을 모두 빼면 과학을 옮길 곳이 없다
    const prog: ExternalProgram = {
      ...base,
      classIds: ["6-3"],
      hoursPerClass: 1,
      slots: [{ weekday: 4, period: 2 }],
      excludeDates: ["2026-12-07", "2026-12-14"],
    };
    const best = generatePlans(data, prog).plans[0];
    expect(best.sessions).toEqual([]);
    expect(best.unplaced[0]).toMatchObject({ classId: "6-3", missing: 1 });
    expect(best.unplaced[0].reason).toContain("놓을 수 있는 칸이 없습니다");
  });

  it("2차시 연속(블록)은 연속된 가능 교시에만 놓는다", () => {
    const prog: ExternalProgram = { ...base, classIds: ["6-1"], hoursPerClass: 2, blockSize: 2 };
    const best = generatePlans(data, prog).plans[0];
    expect(best.sessions).toHaveLength(1);
    expect(best.sessions[0].periods).toEqual([3, 4]);
  });

  it("분할 순환형: 하루 최대 k반", () => {
    const prog: ExternalProgram = {
      ...base,
      classIds: ["6-1", "6-2", "6-3"],
      hoursPerClass: 1,
      pattern: "rotation",
      perDay: 2,
      slots: [{ weekday: 1, period: 1 }],
      endDate: "2026-12-11",
    };
    // 월요일 1교시 하나뿐 + 강사 한 명 → 그 주에는 1반만 가능
    const best = generatePlans(data, { ...prog, endDate: "2026-12-25" }).plans[0];
    const perDay = new Map<string, number>();
    for (const s of best.sessions) perDay.set(s.date, (perDay.get(s.date) ?? 0) + 1);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(2);
    expect(best.sessions).toHaveLength(3);
  });

  it("이미 확정된 같은 강사의 수업 시간은 피한다", () => {
    const existing = [
      {
        date: "2026-12-08",
        classId: "5-1",
        period: 3,
        before: null,
        after: { subject: "코딩", teacherId: null, external: { programId: "other", instructor: "코딩강사A" } },
      },
    ];
    const best = generatePlans(data, base, existing).plans[0];
    expect(best.sessions.some((s) => s.date === "2026-12-08" && s.periods.includes(3))).toBe(false);
  });

  it("강사 시간이 모자라면 용량과 필요 차시를 알려 준다", () => {
    // 화 3·4교시 × 2주 = 4차시인데 3반 × 2차시 = 6차시 필요
    const r = generatePlans(data, { ...base, classIds: ["6-1", "6-2", "6-3"] });
    expect([r.capacityHours, r.neededHours]).toEqual([4, 6]);
    const ok = generatePlans(data, base);
    expect(ok.capacityHours).toBeGreaterThanOrEqual(ok.neededHours);
  });

  it("강사 시간 용량에서 같은 강사의 다른 프로그램 수업 시간은 뺀다 (12/3)", () => {
    const existing = [
      {
        date: "2026-12-08",
        classId: "5-1",
        period: 3,
        before: null,
        after: { subject: "코딩", teacherId: null, external: { programId: "other", instructor: "코딩강사A" } },
      },
    ];
    const r = generatePlans(data, base, existing);
    expect([r.capacityHours, r.busyHours]).toEqual([3, 1]);
  });

  it("학사일정 쉬는 날에는 놓지 않고, 강사 시간 용량에서도 뺀다", () => {
    const withCal: SchoolData = { ...data, calendar: [{ date: "2026-12-08", name: "재량휴업일", source: "manual" }] };
    const r = generatePlans(withCal, base);
    expect(r.plans[0].sessions.some((s) => s.date === "2026-12-08")).toBe(false);
    expect(r.capacityHours).toBe(2); // 화 3·4교시 × (2주 - 하루)
  });

  it("빼는 날짜에는 놓지 않는다", () => {
    const best = generatePlans(data, { ...base, excludeDates: ["2026-12-08"] }).plans[0];
    expect(best.sessions.some((s) => s.date === "2026-12-08")).toBe(false);
  });

  it("서로 다른 추천 안을 여러 개 만들고, 좋은 순서로 정렬한다", () => {
    const { plans, candidateSlots } = generatePlans(data, base);
    expect(plans.length).toBeGreaterThanOrEqual(2);
    const sigs = plans.map((p) => p.sessions.map((s) => `${s.classId}${s.date}${s.periods[0]}`).sort().join());
    expect(new Set(sigs).size).toBe(plans.length);
    expect(candidateSlots).toBeGreaterThan(0);
    for (let i = 1; i < plans.length; i++) expect(plans[i - 1].placedHours).toBeGreaterThanOrEqual(plans[i].placedHours);
  });
});

describe("회차 옮기기", () => {
  it("다른 자리 목록을 주고, 옮기면 그 회차만 바뀐다", () => {
    const prog = { ...base, endDate: "2026-12-25" }; // 3주 → 남는 자리가 있다
    const best = generatePlans(data, prog).plans[0];
    const target = best.sessions[0];
    const alts = alternativesFor(data, prog, best.sessions, target.id);
    expect(alts.length).toBeGreaterThan(0);
    // 같은 반 다른 회차와 같은 날·같은 자리는 나오지 않는다
    const otherDates = best.sessions.filter((s) => s.id !== target.id && s.classId === target.classId).map((s) => s.date);
    expect(alts.every((a) => !otherDates.includes(a.date))).toBe(true);
    const moved = moveSession(best.sessions, target.id, alts[0]);
    expect(moved.find((s) => s.id === target.id)!.date).toBe(alts[0].date);
    expect(summarize(data, prog, moved).placedHours).toBe(4);
  });

  it("확정 회차의 변경 칸을 모은다", () => {
    const best = generatePlans(data, base).plans[0];
    expect(changesOf([{ ...base, sessions: best.sessions }])).toHaveLength(4);
  });
});
