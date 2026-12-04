// 보결('(보)') 칸 원래 선생님 추천 테스트 (가상 이름만 씀)
import { describe, expect, it } from "vitest";
import {
  fixSubstitutes,
  homeroomOf,
  setSubFixApplied,
} from "@/lib/parsers/fixSubstitutes";
import type { ParsedCell, ParsedClassTimetable } from "@/lib/parsers/neisPdf";
import type { Weekday } from "@/lib/types";

/** "월1 국어 담임A" 같은 짧은 표기로 칸 만들기. sub=true 면 보결 칸 */
function cls(
  grade: number,
  name: string,
  rows: [string, string, string, boolean?][],
): ParsedClassTimetable {
  const cells: ParsedCell[] = rows.map(([slot, subject, teacher, sub]) => ({
    weekday: ("월화수목금".indexOf(slot[0]) + 1) as Weekday,
    period: Number(slot.slice(1)),
    subject,
    teacherName: teacher,
    overlap: false,
    ...(sub
      ? { subFix: { from: teacher, to: null, reason: "", applied: false } }
      : {}),
  }));
  return {
    schoolYear: 2026,
    semester: 2,
    grade,
    className: name,
    cells,
    warnings: [],
  };
}

const cellAt = (c: ParsedClassTimetable, slot: string) =>
  c.cells.find(
    (x) =>
      x.weekday === "월화수목금".indexOf(slot[0]) + 1 &&
      x.period === Number(slot.slice(1)),
  )!;

describe("보결 칸 원래 선생님 추천", () => {
  it("담임은 보결 칸을 빼고 센다 (하루 내내 보결이 들어간 반)", () => {
    const c = cls(4, "아람", [
      ["월1", "국어", "담임A"],
      ["월2", "수학", "담임A"],
      ["수1", "국어", "보결X", true],
      ["수2", "수학", "보결X", true],
      ["수3", "사회", "보결X", true],
    ]);
    expect(homeroomOf(c)).toBe("담임A");
  });

  it("① 같은 반 같은 과목 → ② 같은 학년 전담 → ③ 담임 순으로 찾는다", () => {
    const a = cls(5, "가람", [
      ["월1", "국어", "담임A"],
      ["월2", "국어", "담임A"],
      ["화1", "음악", "음악전담"],
      ["수1", "음악", "보결X", true], // ① 이 반 다른 음악 시간
      ["수2", "체육", "보결X", true], // ② 5학년 체육 전담
      ["수3", "수학", "보결X", true], // ③ 담임
    ]);
    const b = cls(5, "나리", [
      ["월1", "국어", "담임B"],
      ["월2", "국어", "담임B"],
      ["월3", "체육", "체육전담"],
      ["화3", "체육", "체육전담"],
    ]);
    const other = cls(6, "가람", [["목1", "체육", "6학년체육"]]); // 다른 학년은 보지 않음
    const [fa] = fixSubstitutes([a, b, other]);
    expect([
      cellAt(fa, "수1").teacherName,
      cellAt(fa, "수1").subFix?.reason,
    ]).toEqual(["음악전담", "이 반 다른 음악 시간"]);
    expect([
      cellAt(fa, "수2").teacherName,
      cellAt(fa, "수2").subFix?.reason,
    ]).toEqual(["체육전담", "5학년 체육 전담"]);
    expect([
      cellAt(fa, "수3").teacherName,
      cellAt(fa, "수3").subFix?.reason,
    ]).toEqual(["담임A", "이 반 담임"]);
    expect(cellAt(fa, "수2").subFix).toMatchObject({
      from: "보결X",
      applied: true,
    });
  });

  it("추천 선생님이 그 시간에 다른 반 수업이 있으면 바꾸지 않고 확인 필요", () => {
    const a = cls(5, "가람", [
      ["월1", "국어", "담임A"],
      ["월2", "국어", "담임A"],
      ["수2", "체육", "보결X", true],
    ]);
    const b = cls(5, "나리", [
      ["월1", "국어", "담임B"],
      ["월2", "국어", "담임B"],
      ["수2", "체육", "체육전담"], // 같은 시간 나리반 수업
    ]);
    const [fa] = fixSubstitutes([a, b]);
    const c = cellAt(fa, "수2");
    expect(c.teacherName).toBe("보결X");
    expect(c.subFix).toMatchObject({
      to: "체육전담",
      applied: false,
      uncertain: true,
    });
    expect(c.subFix?.reason).toContain("5-나리");
  });

  it("모두 되돌리기 / 다시 적용", () => {
    const a = cls(5, "가람", [
      ["월1", "국어", "담임A"],
      ["수3", "수학", "보결X", true],
    ]);
    const fixed = fixSubstitutes([a]);
    const back = setSubFixApplied(fixed, false);
    expect(cellAt(back[0], "수3")).toMatchObject({
      teacherName: "보결X",
      subFix: { applied: false },
    });
    const again = setSubFixApplied(back, true);
    expect(cellAt(again[0], "수3")).toMatchObject({
      teacherName: "담임A",
      subFix: { applied: true },
    });
  });
});
