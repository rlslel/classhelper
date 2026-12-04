import { describe, expect, it } from "vitest";
import { mergeOffDays, parseOffDays, rowsOf, schoolYearRange } from "@/lib/neis";

describe("나이스 학사일정 → 쉬는 날", () => {
  const rows = [
    { AA_YMD: "20261225", EVENT_NM: "성탄절", SBTR_DD_SC_NM: "공휴일" },
    { AA_YMD: "20261226", EVENT_NM: "토요휴업일", SBTR_DD_SC_NM: "휴업일" }, // 토요일 → 뺀다
    { AA_YMD: "20261224", EVENT_NM: "학예회", SBTR_DD_SC_NM: "해당없음" }, // 행사일 → 뺀다
    { AA_YMD: "20270111", EVENT_NM: "겨울방학", SBTR_DD_SC_NM: "휴업일" },
    { AA_YMD: "20270111", EVENT_NM: "재량휴업일", SBTR_DD_SC_NM: "휴업일" },
  ];

  it("휴업일·공휴일 평일만 고르고, 같은 날 이름은 합친다", () => {
    expect(parseOffDays(rows)).toEqual([
      { date: "2026-12-25", name: "성탄절", source: "neis" },
      { date: "2027-01-11", name: "겨울방학, 재량휴업일", source: "neis" },
    ]);
  });

  it("다시 불러와도 직접 넣은 날은 남는다", () => {
    const merged = mergeOffDays(
      [
        { date: "2026-12-25", name: "성탄절(직접)", source: "manual" },
        { date: "2026-05-01", name: "옛 나이스", source: "neis" },
      ],
      parseOffDays(rows),
    );
    expect(merged.map((d) => `${d.date} ${d.name}`)).toEqual(["2026-12-25 성탄절(직접)", "2027-01-11 겨울방학, 재량휴업일"]);
  });

  it("학년도 기간은 3월 1일 ~ 다음 해 2월 말", () => {
    expect(schoolYearRange(2026)).toEqual({ from: "2026-03-01", to: "2027-02-28" });
    expect(schoolYearRange(2027)).toEqual({ from: "2027-03-01", to: "2028-02-29" });
  });

  it("나이스 응답 해석: 데이터 없음은 빈 목록, 인증키 오류는 알기 쉬운 오류", () => {
    expect(rowsOf({ RESULT: { CODE: "INFO-200", MESSAGE: "해당하는 데이터가 없습니다." } }, "SchoolSchedule")).toEqual([]);
    expect(() => rowsOf({ RESULT: { CODE: "ERROR-290", MESSAGE: "인증키가 유효하지 않습니다." } }, "SchoolSchedule")).toThrow("인증키");
    expect(rowsOf({ SchoolSchedule: [{ head: [] }, { row: [{ a: 1 }] }] }, "SchoolSchedule")).toEqual([{ a: 1 }]);
  });
});
