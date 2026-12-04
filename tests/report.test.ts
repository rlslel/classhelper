// 보결 월별 집계·나이스 입력용 목록 테스트 (가상 데이터)
import { describe, expect, it } from "vitest";
import { monthlyTally, neisEntryRows, setNeisDone, tallySheets } from "@/lib/substitute/report";
import type { SchoolData, SubAssignment, SubstituteData, Teacher } from "@/lib/types";

const t = (id: string): Teacher => ({ id, displayName: `${id}선생님`, type: "homeroom", excludeFromSub: false });
const data: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: ["A", "B", "C"].map(t),
  classes: [
    { id: "5-1", grade: 5, name: "1", homeroomTeacherId: "A" },
    { id: "5-2", grade: 5, name: "2", homeroomTeacherId: "B" },
  ],
  baseTimetable: [],
};
const as = (id: string, date: string, period: number, classId: string, sub: string): SubAssignment => ({
  id,
  date,
  period,
  classId,
  subject: "국어",
  absentTeacherId: "A",
  subTeacherId: sub,
});
const sub: SubstituteData = {
  absences: [
    { id: "x1", teacherId: "A", date: "2026-12-07", periods: [], reason: "병가" },
    { id: "x2", teacherId: "A", date: "2026-11-30", periods: [], reason: "출장" },
  ],
  assignments: [
    as("1", "2026-12-07", 3, "5-2", "B"),
    as("2", "2026-12-07", 1, "5-1", "C"),
    as("3", "2026-12-07", 2, "5-1", "B"),
    as("4", "2026-11-30", 1, "5-1", "B"), // 지난달
  ],
  skips: [],
};

describe("나이스 입력용 목록", () => {
  it("날짜 → 반(학급 순서) → 교시 순, 사유는 결근 기록에서", () => {
    const rows = neisEntryRows(data, sub, "2026-12-01", "2026-12-31");
    expect(rows.map((r) => `${r.classId} ${r.period}`)).toEqual(["5-1 1", "5-1 2", "5-2 3"]);
    expect(rows[0]).toMatchObject({ weekday: "월", absentName: "A선생님", reason: "병가", subName: "C선생님" });
  });

  it("나이스 입력함 체크 켜고 끄기", () => {
    const on = setNeisDone(sub, ["1", "2"], true);
    expect(on.assignments.filter((a) => a.neisDone).map((a) => a.id)).toEqual(["1", "2"]);
    const off = setNeisDone(on, ["1"], false);
    expect(off.assignments.find((a) => a.id === "1")).not.toHaveProperty("neisDone");
  });
});

describe("월별 집계", () => {
  it("그 달 횟수 많은 순, 누적은 시작일부터 그 달 말까지", () => {
    const tally = monthlyTally(data, sub, { countFrom: "2026-08-01" }, "2026-12");
    expect(tally.map((r) => [r.name, r.month, r.total])).toEqual([
      ["B선생님", 2, 3],
      ["C선생님", 1, 1],
    ]);
    const sheets = tallySheets(tally, "2026-12", "2026-08-01");
    expect(sheets[0].rows[0]).toEqual(["2026년 12월 보결 집계"]);
    expect(sheets[0].rows.at(-1)).toEqual(["합계", 3, "", ""]);
    expect(sheets[0].rows[2][3]).toBe("12/7(월) 2교시 5-1, 12/7(월) 3교시 5-2");
    expect(sheets[1].rows).toHaveLength(4); // 머리글 + 3건
  });
});
