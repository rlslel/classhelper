import { describe, expect, it } from "vitest";
import { busyTeachersAt } from "@/lib/substitute/availability";
import type { TimetableCell } from "@/lib/types";

const cells: TimetableCell[] = [
  { classId: "6-1", weekday: 2, period: 3, subject: "국어", teacherId: "t1" },
  { classId: "6-2", weekday: 2, period: 3, subject: "체육", teacherId: "pe" },
  { classId: "6-1", weekday: 2, period: 4, subject: "수학", teacherId: "t1" },
];

describe("busyTeachersAt", () => {
  it("그 요일·교시에 수업이 있는 교사만 고른다", () => {
    const busy = busyTeachersAt(cells, 2, 3);
    expect([...busy.keys()].sort()).toEqual(["pe", "t1"]);
    expect(busy.get("pe")?.classId).toBe("6-2");
  });

  it("수업이 없는 시간이면 비어 있다", () => {
    expect(busyTeachersAt(cells, 1, 1).size).toBe(0);
  });
});
