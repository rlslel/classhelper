import { describe, expect, it } from "vitest";
import { defaultSubRules } from "@/lib/substitute/rules";
import { describeRules, rowsToRules, rulesToRows } from "@/lib/substitute/rulesSheet";

const base = defaultSubRules({ schoolYear: 2026, semester: 2 });

describe("보결 규칙 엑셀 양식", () => {
  it("내보낸 양식을 그대로 올리면 같은 규칙", () => {
    const res = rowsToRules(rulesToRows(base), base);
    expect(res).toEqual({ ok: true, rules: base });
  });

  it("값을 고쳐 올리면 반영된다", () => {
    const rows = rulesToRows(base).map((r) => {
      if (r[0] === "교감") return [r[0], "포함"];
      if (r[0] === "순번 기준 1") return [r[0], "고정 순번"];
      if (r[0] === "순번 기준 2") return [r[0], "(없음)"];
      if (r[0] === "하루 최대 보결") return [r[0], 3 as unknown as string];
      if (r[0] === "누적 세기 시작일") return [r[0], "2026.09.01"];
      return r;
    });
    const res = rowsToRules(rows, base);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rules.excludeTypes).toEqual(["principal", "native"]); // 교감은 포함, 교장은 그대로 제외
    expect(res.rules.order).toEqual(["fixedOrder"]);
    expect(res.rules.maxPerDay).toBe(3);
    expect(res.rules.countFrom).toBe("2026-09-01");
  });

  it("'하루 최대를 넘을 때' 줄: 고치면 반영, 예전 양식에 없으면 그대로", () => {
    const hardRows = rulesToRows(base).map((r) => (r[0] === "하루 최대를 넘을 때" ? [r[0], "맡기지 않음"] : r));
    const hard = rowsToRules(hardRows, base);
    expect(hard.ok && hard.rules.dayLimitMode).toBe("hard");
    const old = rowsToRules(rulesToRows(base).filter((r) => r[0] !== "하루 최대를 넘을 때"), base);
    expect(old.ok && old.rules.dayLimitMode).toBe("soft");
    const bad = rowsToRules(rulesToRows(base).map((r) => (r[0] === "하루 최대를 넘을 때" ? [r[0], "몰라"] : r)), base);
    expect(bad.ok).toBe(false);
  });

  it("예전 양식(관리자(교장·교감) 한 줄)도 읽고 교감·교장 모두 그 값으로", () => {
    const rows = rulesToRows(base)
      .filter((r) => r[0] !== "교감" && r[0] !== "교장")
      .concat([["관리자(교장·교감)", "최후 순번"]]);
    const res = rowsToRules(rows, base);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rules.lastResortTypes).toEqual(expect.arrayContaining(["admin", "principal"]));
    expect(res.rules.excludeTypes).not.toContain("admin");
  });

  it("예전 양식의 '비담임(보건·사서·상담 등)' 줄은 비교과로 읽는다", () => {
    const rows = rulesToRows(base)
      .filter((r) => !String(r[0]).startsWith("비교과"))
      .concat([["비담임(보건·사서·상담 등)", "제외"]]);
    const res = rowsToRules(rows, base);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rules.excludeTypes).toContain("nonHomeroom");
  });
  it("엑셀이 바꾼 날짜 숫자도 읽는다", () => {
    const rows = rulesToRows(base).map((r) => (r[0] === "누적 세기 시작일" ? [r[0], "46235"] : r));
    const res = rowsToRules(rows, base);
    expect(res.ok && res.rules.countFrom).toBe("2026-08-01");
  });

  it("잘못된 값은 알기 쉬운 오류", () => {
    const rows = rulesToRows(base).map((r) => (r[0] === "원어민" ? [r[0], "가끔"] : r));
    const res = rowsToRules(rows, base);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]).toContain("원어민");
  });

  it("줄이 빠지면 오류", () => {
    const res = rowsToRules([["순번 기준 1", "고정 순번"]], base);
    expect(res.ok).toBe(false);
  });

  it("확인 문장", () => {
    expect(describeRules(base)[0]).toBe("순번: 누적 보결 횟수가 적은 순 → 주당 수업 시수가 적은 순");
  });
});
