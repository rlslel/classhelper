import { describe, expect, it } from "vitest";
import { buildAliases, guessHomeroom, importTimetables } from "@/lib/parsers/importTimetables";
import type { ParsedCell, ParsedClassTimetable } from "@/lib/parsers/neisPdf";
import type { SchoolData } from "@/lib/types";

const cell = (weekday: 1 | 2 | 3 | 4 | 5, period: number, subject: string, teacherName: string | null): ParsedCell => ({
  weekday,
  period,
  subject,
  teacherName,
  overlap: false,
});

const cls = (grade: number, className: string, cells: ParsedCell[]): ParsedClassTimetable => ({
  schoolYear: 2026,
  semester: 2,
  grade,
  className,
  cells,
  warnings: [],
});

// 가상 교사: 김담임(6-바다), 이담임(6-하늘), 박체육(두 반 체육)
const bada = cls(6, "바다", [
  cell(1, 1, "국어", "김담임"),
  cell(1, 2, "수학", "김담임"),
  cell(1, 3, "체육", "박체육"),
]);
const haneul = cls(6, "하늘", [
  cell(1, 1, "체육", "박체육"),
  cell(1, 2, "국어", "이담임"),
  cell(1, 3, "사회", "이담임"),
]);

const empty: SchoolData = {
  school: { name: "가상", schoolYear: 2026, semester: 2, maxPeriods: 6 },
  teachers: [],
  classes: [],
  baseTimetable: [],
};

const homeroomByClass = { "6-바다": "김담임", "6-하늘": "이담임" };

describe("담임 추정", () => {
  it("가장 많이 나오는 교사를 담임 후보로", () => {
    expect(guessHomeroom(bada)).toBe("김담임");
    expect(guessHomeroom(cls(6, "빈", []))).toBeNull();
  });
});

describe("학급 시간표 합치기", () => {
  const result = importTimetables(empty, [bada, haneul], { homeroomByClass, useAlias: false });

  it("반 시간표 속 이름으로 교사 명단을 만든다 (같은 사람은 한 번)", () => {
    expect(result.data.teachers.map((t) => [t.displayName, t.type])).toEqual([
      ["김담임", "homeroom"],
      ["박체육", "specialist"],
      ["이담임", "homeroom"],
    ]);
  });

  it("교사별 시간표가 저절로 생긴다: 박체육은 두 반에 들어간다", () => {
    const pe = result.data.teachers.find((t) => t.displayName === "박체육")!;
    const classes = result.data.baseTimetable.filter((c) => c.teacherId === pe.id).map((c) => c.classId);
    expect(classes.sort()).toEqual(["6-바다", "6-하늘"]);
  });

  it("학급과 담임을 연결한다", () => {
    const badaClass = result.data.classes.find((c) => c.id === "6-바다")!;
    const hr = result.data.teachers.find((t) => t.id === badaClass.homeroomTeacherId)!;
    expect(hr).toMatchObject({ displayName: "김담임", grade: 6, classId: "6-바다" });
    expect(result.addedClasses.sort()).toEqual(["6-바다", "6-하늘"]);
  });

  it("같은 반을 다시 올리면 그 반 시간표만 바뀌고 교사는 늘지 않는다", () => {
    const again = importTimetables(result.data, [cls(6, "바다", [cell(2, 1, "미술", "김담임")])], {
      homeroomByClass,
      useAlias: false,
    });
    expect(again.updatedClasses).toEqual(["6-바다"]);
    expect(again.addedTeachers).toEqual([]);
    expect(again.data.baseTimetable.filter((c) => c.classId === "6-바다")).toHaveLength(1);
    expect(again.data.baseTimetable.filter((c) => c.classId === "6-하늘")).toHaveLength(3);
  });
});

describe("별칭으로 바꾸기", () => {
  it("담임은 'n-반 담임', 나머지는 '교과전담A'", () => {
    const alias = buildAliases([bada, haneul], homeroomByClass);
    expect(Object.fromEntries(alias)).toEqual({
      김담임: "6-바다 담임",
      이담임: "6-하늘 담임",
      박체육: "체육전담A",
    });
  });

  it("나눠 올릴 때 다른 사람이 같은 별칭으로 합쳐지지 않는다", () => {
    const first = importTimetables(empty, [bada], { homeroomByClass, useAlias: true });
    // 두 번째 묶음의 체육 교사는 다른 사람(최체육)
    const other = cls(6, "하늘", [cell(1, 1, "체육", "최체육"), cell(1, 2, "국어", "이담임")]);
    const second = importTimetables(first.data, [other], { homeroomByClass, useAlias: true });
    expect(second.aliases["최체육"]).toBe("체육전담B");
    expect(second.data.teachers.filter((t) => t.displayName.startsWith("체육전담"))).toHaveLength(2);
  });

  it("기억해 둔 별칭이 있으면 같은 사람은 같은 별칭으로 이어진다", () => {
    const first = importTimetables(empty, [bada], { homeroomByClass, useAlias: true });
    const second = importTimetables(first.data, [haneul], {
      homeroomByClass,
      useAlias: true,
      rememberedAliases: first.aliases,
    });
    expect(second.aliases["박체육"]).toBe("체육전담A");
    expect(second.addedTeachers).toEqual(["6-하늘 담임"]);
  });

  it("별칭을 쓰면 실명이 데이터에 남지 않는다", () => {
    const r = importTimetables(empty, [bada, haneul], { homeroomByClass, useAlias: true });
    const json = JSON.stringify(r.data);
    for (const name of ["김담임", "이담임", "박체육"]) expect(json).not.toContain(name);
    expect(r.data.teachers.map((t) => t.displayName).sort()).toEqual(["6-바다 담임", "6-하늘 담임", "체육전담A"]);
  });
});
