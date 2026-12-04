// 선생님별 시수 확인 테스트 (가상 데이터)
import { describe, expect, it } from "vitest";
import { classHourChecks, fixBaseCell, teacherHourChecks } from "@/lib/timetable/hoursCheck";
import type { SchoolData, Teacher, TimetableCell, Weekday } from "@/lib/types";

const t = (id: string, type: Teacher["type"], expectedHours?: number): Teacher => ({ id, displayName: id, type, excludeFromSub: false, expectedHours });
const cell = (classId: string, weekday: Weekday, period: number, subject: string, teacherId: string, extra: Partial<TimetableCell> = {}): TimetableCell => ({
  classId,
  weekday,
  period,
  subject,
  teacherId,
  ...extra,
});
const alt = { date: "2026-11-24", subject: "국어", teacherId: "A", teacherName: "A" };

const data: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: [t("A", "homeroom"), t("B", "homeroom"), t("P", "specialist", 2), t("X", "specialist")],
  classes: [
    { id: "5-1", grade: 5, name: "1", homeroomTeacherId: "A" },
    { id: "5-2", grade: 5, name: "2", homeroomTeacherId: "B" },
  ],
  baseTimetable: [
    cell("5-1", 1, 1, "국어", "A"),
    cell("5-1", 1, 2, "체육", "P"),
    cell("5-1", 2, 1, "체육", "P", { alts: [alt] }), // 한 주만 체육 → 3시간으로 잡힘
    cell("5-2", 1, 2, "체육", "P"), // 5-1 월2와 같은 시간
    cell("5-2", 3, 1, "행사", "X", { alts: [{ ...alt, teacherId: "B", teacherName: "B" }] }),
  ],
};

describe("선생님별 시수 확인", () => {
  it("2주가 달랐던 칸, 같은 시간 두 반, 실제 시수와 다름을 짚는다", () => {
    const p = teacherHourChecks(data).get("P")!;
    expect(p.hours).toBe(3);
    expect(p.varies).toHaveLength(1);
    expect(p.notes.join("\n")).toContain("2주가 달랐던 칸 1개");
    expect(p.notes.join("\n")).toContain("같은 시간에 두 반: 월2 (5-1·5-2)");
    expect(p.notes.join("\n")).toContain("실제 시수 2시간과 1시간 다릅니다");
    expect(teacherHourChecks(data).get("A")!.notes).toEqual([]);
  });

  it("모든 칸이 한 주에만 있던 선생님", () => {
    expect(teacherHourChecks(data).get("X")!.notes[0]).toContain("모든 칸이 2주 중 한 주에만");
  });

  it("칸 고치기: 다른 주 수업으로 바꾸면 시수가 맞고 표시가 지워진다, null 이면 빈 칸", () => {
    const fixed = fixBaseCell(data, { classId: "5-1", weekday: 2, period: 1 }, { subject: "국어", teacherId: "A" });
    const c = fixed.baseTimetable.find((x) => x.classId === "5-1" && x.weekday === 2)!;
    expect(c).toEqual({ classId: "5-1", weekday: 2, period: 1, subject: "국어", teacherId: "A" });
    expect(teacherHourChecks(fixed).get("P")!.hours).toBe(2);
    const emptied = fixBaseCell(data, { classId: "5-2", weekday: 3, period: 1 }, null);
    expect(emptied.baseTimetable).toHaveLength(data.baseTimetable.length - 1);
  });

  it("같은 학년 다른 반과 주당 총 시간이 다른 반", () => {
    const g: SchoolData = {
      ...data,
      classes: ["1", "2", "3"].map((n) => ({ id: `6-${n}`, grade: 6, name: n, homeroomTeacherId: null })),
      baseTimetable: [
        ...[1, 2].flatMap((p) => ["6-1", "6-2", "6-3"].map((id) => cell(id, 1, p, "국어", "A"))),
        cell("6-3", 1, 3, "국어", "A"),
      ],
    };
    expect(classHourChecks(g)).toEqual([{ classId: "6-3", hours: 3, usual: 2 }]);
  });
});
