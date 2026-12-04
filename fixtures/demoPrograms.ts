// 체험 모드용 외부강사 예시 (CLAUDE.md §8: 외부강사 3~4명)
// - 6학년 코딩 교실: 정기형, 이미 확정된 상태 (보결 연동을 바로 볼 수 있게)
// - 5학년 성교육: 단발형 2차시 연속, 배정 전
// - 3학년 국악: 분할 순환형 하루 2반, 배정 전
// - 4학년 현장체험학습 (행사, 인솔 지원 체육전담A)

import { addDays, mondayOf } from "@/lib/scheduler/dates";
import { generatePlans } from "@/lib/scheduler/externalAssign";
import type { ExternalProgram, GradeData, SchoolData, SchoolEvent, Weekday } from "@/lib/types";

const slots = (pairs: [Weekday, number[]][]) => pairs.flatMap(([weekday, ps]) => ps.map((period) => ({ weekday, period })));
const classes = (grade: number) => Array.from({ length: 8 }, (_, i) => `${grade}-${i + 1}`);

export function generateDemoPrograms(data: SchoolData, today: string): Record<number, GradeData> {
  const nextMonday = addDays(mondayOf(today), 7);

  const coding: ExternalProgram = {
    id: "demo-coding",
    grade: 6,
    name: "코딩 교실",
    instructor: "코딩강사A",
    classIds: classes(6),
    hoursPerClass: 6,
    blockSize: 1,
    slots: slots([
      [2, [1, 2, 3, 4]],
      [4, [1, 2, 3, 4]],
      [5, [3, 4]],
    ]),
    startDate: nextMonday,
    endDate: addDays(nextMonday, 7 * 6 - 3),
    excludeDates: [],
    pattern: "weekly",
    perDay: 4,
    sessions: [],
  };
  coding.sessions = generatePlans(data, coding).plans[0]?.sessions ?? [];

  const sexEd: ExternalProgram = {
    id: "demo-sexed",
    grade: 5,
    name: "성교육",
    instructor: "보건강사B",
    classIds: classes(5),
    hoursPerClass: 2,
    blockSize: 2,
    slots: slots([
      [3, [1, 2, 3, 4]],
      [5, [1, 2, 3, 4]],
    ]),
    startDate: nextMonday,
    endDate: addDays(nextMonday, 18),
    excludeDates: [],
    pattern: "asap",
    perDay: 4,
    sessions: [],
  };

  const gukak: ExternalProgram = {
    id: "demo-gukak",
    grade: 3,
    name: "국악",
    instructor: "국악강사C",
    classIds: classes(3),
    hoursPerClass: 2,
    blockSize: 2,
    slots: slots([
      [1, [1, 2, 3, 4]],
      [5, [1, 2, 3, 4]],
    ]),
    startDate: nextMonday,
    endDate: addDays(nextMonday, 18),
    excludeDates: [],
    pattern: "rotation",
    perDay: 2,
    sessions: [],
  };

  // 4학년 현장체험학습: 다음 주 목요일 하루 전체, 전체 반, 체육전담A가 인솔 지원 (그 시간 5학년 체육은 보결 필요)
  const trip: SchoolEvent = {
    id: "demo-trip",
    grade: 4,
    name: "현장체험학습",
    dates: [addDays(nextMonday, 3)],
    periods: [],
    classIds: classes(4),
    escortTeacherIds: ["pe-a"],
  };

  return {
    3: { programs: [gukak] },
    4: { programs: [], events: [trip] },
    5: { programs: [sexEd] },
    6: { programs: [coding] },
  };
}
