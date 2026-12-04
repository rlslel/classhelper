// 이름 옆 학급·유형 표시 테스트 (가상 이름)
import { describe, expect, it } from "vitest";
import { teacherLabel } from "@/app/_components/teacherUtils";
import type { Teacher } from "@/lib/types";

const t = (p: Partial<Teacher>): Teacher => ({ id: "x", displayName: "가나다", type: "homeroom", excludeFromSub: false, ...p });

describe("teacherLabel", () => {
  it("실제 이름에는 학급·유형을 붙인다", () => {
    expect(teacherLabel(t({ classId: "3-2", grade: 3 }))).toBe("가나다 (3-2 담임)");
    expect(teacherLabel(t({ type: "specialist", grade: 5 }))).toBe("가나다 (5학년 전담)");
    expect(teacherLabel(t({ type: "specialist" }))).toBe("가나다 (전담)");
    expect(teacherLabel(t({ type: "nonHomeroom" }))).toBe("가나다 (비교과)");
    expect(teacherLabel(t({ type: "admin" }))).toBe("가나다 (교감)");
  });
  it("별칭에 이미 들어 있으면 그대로", () => {
    expect(teacherLabel(t({ displayName: "6-1 담임", classId: "6-1" }))).toBe("6-1 담임");
    expect(teacherLabel(t({ displayName: "체육전담A", type: "specialist" }))).toBe("체육전담A");
    expect(teacherLabel(t({ displayName: "교감", type: "admin" }))).toBe("교감");
  });
});
