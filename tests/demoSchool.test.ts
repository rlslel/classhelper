import { describe, expect, it } from "vitest";
import { DEMO_CONFIG, generateDemoSchool } from "@/fixtures/demoSchool";

const generated = generateDemoSchool();
// 시수 확인 예시(alts 칸, 12/4)는 일부러 바꾼 칸이므로 원래 수업으로 되돌려 검사한다
const data = {
  ...generated,
  baseTimetable: generated.baseTimetable.map((c) =>
    c.alts?.length ? { ...c, subject: c.alts[0].subject, teacherId: c.alts[0].teacherId } : c,
  ),
};

describe("가상초등학교 생성기", () => {
  it("6개 학년 × 8반, 교사 약 60명을 만든다", () => {
    expect(data.classes).toHaveLength(48);
    expect(data.teachers.length).toBeGreaterThanOrEqual(55);
    expect(data.teachers.length).toBeLessThanOrEqual(65);
  });

  it("같은 seed면 같은 결과가 나온다", () => {
    expect(generateDemoSchool()).toEqual(generated);
  });

  it("한 교사가 같은 요일·교시에 두 반에 들어가지 않는다", () => {
    const seen = new Set<string>();
    for (const cell of data.baseTimetable) {
      const key = `${cell.teacherId}|${cell.weekday}|${cell.period}`;
      expect(seen.has(key), `중복: ${key}`).toBe(false);
      seen.add(key);
    }
  });

  it("반마다 요일별 교시 수와 교과별 주당 시수가 설정과 같다", () => {
    for (const c of data.classes) {
      const cells = data.baseTimetable.filter((x) => x.classId === c.id);
      const perDay = [1, 2, 3, 4, 5].map((d) => cells.filter((x) => x.weekday === d).length);
      expect(perDay).toEqual(DEMO_CONFIG.DAY_LENGTHS[c.grade]);

      const hours: Record<string, number> = {};
      for (const x of cells) hours[x.subject] = (hours[x.subject] ?? 0) + 1;
      expect(hours).toEqual(DEMO_CONFIG.SUBJECT_HOURS[c.grade]);
    }
  });

  it("전담·원어민 교사는 계획한 반에 계획한 시수만큼 들어간다", () => {
    for (const plan of DEMO_CONFIG.SPECIALIST_PLANS) {
      const cells = data.baseTimetable.filter((x) => x.teacherId === plan.id);
      expect(cells).toHaveLength(plan.classIds.length * plan.hoursPerClass);
      expect(cells.every((x) => x.subject === plan.subject)).toBe(true);
    }
  });

  it("비담임·관리자는 시간표에 나오지 않는다", () => {
    const noClassIds = data.teachers
      .filter((t) => t.type === "nonHomeroom" || t.type === "admin")
      .map((t) => t.id);
    expect(data.baseTimetable.some((x) => noClassIds.includes(x.teacherId ?? ""))).toBe(false);
  });
});

describe("시수 확인 예시 (12/4)", () => {
  it("음악전담A에 2주가 달랐던 칸이 하나 있다", () => {
    const varies = generated.baseTimetable.filter((c) => c.alts?.length);
    expect(varies).toHaveLength(1);
    expect(generated.teachers.find((t) => t.id === varies[0].teacherId)?.displayName).toBe("음악전담A");
  });
});