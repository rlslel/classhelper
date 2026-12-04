// 나이스 '전체시간표'(전학년 한 주) PDF 읽기 테스트
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { fixSubstitutes } from "@/lib/parsers/fixSubstitutes";
import {
  isWholeTimetable,
  parseNeisWholeTimetable,
  splitColumnsByGrade,
  toPageItems,
  type PageItem,
} from "@/lib/parsers/neisWholePdf";

/** 가상 전체시간표 한 쪽을 만든다 (실제 파일과 같은 배치, 가상 이름만 씀) */
function fakePage(opts: {
  title?: boolean;
  grades: { grade: number; classes: string[] }[];
  days: { date: string; periods: number[] }[];
  cell: (
    grade: number,
    cls: string,
    date: string,
    period: number,
  ) => string[] | null;
}): PageItem[] {
  const items: PageItem[] = [];
  const t = (str: string, x: number, y: number, w = 30) =>
    items.push({ str, x, y, w, h: 10 });
  if (opts.title) {
    t("전체시간표", 340, 30, 100);
    t("2026학년도 2학기 전학년", 40, 40, 115);
  }
  t("일자", 58, 74, 20);
  t("교시", 108, 74, 20);
  let col = 0;
  const cols: { grade: number; cls: string; x: number }[] = [];
  for (const g of opts.grades) {
    const start = col;
    for (const c of g.classes) {
      const x = 168 + 65 * col++;
      cols.push({ grade: g.grade, cls: c, x });
      t(c, x - 10, 82, 20);
    }
    const mid = (168 + 65 * start + 168 + 65 * (col - 1)) / 2;
    t(`${g.grade} 학년`, mid - 14, 58, 29);
  }
  let y = 113;
  for (const d of opts.days) {
    const ys: number[] = [];
    for (const p of d.periods) {
      t(`${p}교시`, 105, y, 26);
      for (const c of cols) {
        const lines = opts.cell(c.grade, c.cls, d.date, p);
        if (!lines) continue;
        // 두 줄 칸은 교시 표시 위아래로 나뉜다
        lines.forEach((line, i) =>
          t(line, c.x - 29, y + (i - (lines.length - 1) / 2) * 14, 58),
        );
      }
      ys.push(y);
      y += 30;
    }
    t(d.date, 43, (ys[0] + ys[ys.length - 1]) / 2, 50);
  }
  t("가상학교/2026.12.04 09:13/0.0.0.0/출력자", 583, 640, 150); // 바닥글
  return items;
}

describe("전체시간표 PDF", () => {
  it("학년 머리글 가운데에 맞춰 반 열을 학년으로 나눈다", () => {
    const cols = [168, 233, 298, 363, 428, 493, 558, 623, 688, 753];
    expect(splitColumnsByGrade(cols, [396, 721])).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 1, 1,
    ]);
    expect(splitColumnsByGrade(cols.slice(0, 5), [298])).toEqual([
      0, 0, 0, 0, 0,
    ]);
  });

  it("여러 쪽(반·날짜가 나뉨)을 합쳐 반별 요일 시간표로 만든다", () => {
    const cell = (g: number, c: string, date: string, p: number) => {
      if (c === "디딤1") return null;
      if (date.endsWith("01.") && p === 3) return ["바른생활(가상", "담임)"]; // 두 줄로 나뉜 칸
      if (date.endsWith("03.") && p === 2 && c === "나리")
        return ["(보)체육(가상전담)"];
      return [`국어(${g}${c}담임)`];
    };
    const grades = [
      { grade: 1, classes: ["가람", "나리", "디딤1"] },
      { grade: 2, classes: ["가람"] },
    ];
    const pages = [
      fakePage({
        title: true,
        grades,
        cell,
        days: [
          { date: "2026.11.30.", periods: [1, 2, 3] },
          { date: "2026.12.01.", periods: [1, 2, 3] },
        ],
      }),
      fakePage({
        grades,
        cell,
        days: [
          { date: "2026.12.02.", periods: [1, 2] },
          { date: "2026.12.03.", periods: [1, 2, 3] },
          { date: "2026.12.04.", periods: [1] },
        ],
      }),
      // 금요일이 다음 쪽으로 이어짐 (2교시부터)
      fakePage({
        grades,
        cell,
        days: [{ date: "2026.12.04.", periods: [2, 3] }],
      }),
    ];
    expect(isWholeTimetable(pages)).toBe(true);
    const r = parseNeisWholeTimetable(pages);
    expect(r.warnings).toEqual([]);
    expect(r.classes.map((c) => `${c.grade}-${c.className}`)).toEqual([
      "1-가람",
      "1-나리",
      "2-가람",
    ]);
    const ga = r.classes[0];
    expect(ga.schoolYear).toBe(2026);
    expect(ga.semester).toBe(2);
    expect(
      [1, 2, 3, 4, 5].map(
        (d) => ga.cells.filter((c) => c.weekday === d).length,
      ),
    ).toEqual([3, 3, 2, 3, 3]);
    const tue3 = ga.cells.find((c) => c.weekday === 2 && c.period === 3)!;
    expect([tue3.subject, tue3.teacherName]).toEqual(["바른생활", "가상담임"]);
    // '(보)' 칸은 표시를 떼고, 원래 선생님 찾기 표시(subFix)를 단다
    const na = r.classes[1];
    const thu2 = na.cells.find((c) => c.weekday === 4 && c.period === 2)!;
    expect([thu2.subject, thu2.teacherName]).toEqual(["체육", "가상전담"]);
    expect(thu2.subFix).toEqual({
      from: "가상전담",
      to: null,
      reason: "",
      applied: false,
    });
    expect(r.weeks).toBe(1);
  });

  it("두 주가 들어 있으면 보결·행사 칸을 다른 주로 채운다", () => {
    const grades = [{ grade: 5, classes: ["가람"] }];
    const cell = (_g: number, _c: string, date: string, p: number) => {
      if (date === "2026.11.30." && p === 1) return ["(보)체육(가상보결)"]; // 첫 주 보결
      if (date === "2026.12.08.") return ["자율·자치활동(가상담임)"]; // 둘째 주 화요일 행사
      if (p === 1) return ["체육(가상전담)"];
      return [`국어(가상담임)`];
    };
    const days = (dates: string[]) =>
      dates.map((date) => ({ date, periods: [1, 2, 3] }));
    const r = parseNeisWholeTimetable([
      fakePage({
        title: true,
        grades,
        cell,
        days: days([
          "2026.11.30.",
          "2026.12.01.",
          "2026.12.02.",
          "2026.12.03.",
          "2026.12.04.",
        ]),
      }),
      fakePage({
        grades,
        cell,
        days: days([
          "2026.12.07.",
          "2026.12.08.",
          "2026.12.09.",
          "2026.12.10.",
          "2026.12.11.",
        ]),
      }),
    ]);
    expect(r.weeks).toBe(2);
    expect(r.warnings).toEqual([]);
    const ga = r.classes[0];
    const mon1 = ga.cells.find((c) => c.weekday === 1 && c.period === 1)!;
    expect([mon1.teacherName, mon1.subFix]).toEqual(["가상전담", undefined]); // 둘째 주 평소 수업으로
    const tue2 = ga.cells.find((c) => c.weekday === 2 && c.period === 2)!;
    expect(tue2.subject).toBe("국어"); // 행사 날(하루 내내 같은 과목)보다 평소 날을 고름
    expect(tue2.varies).toBe(true);
    // 고르지 않은 다른 주 수업이 남는다 (시수 확인에서 고를 수 있게)
    expect(tue2.alts?.length).toBeGreaterThan(0);
    expect(tue2.alts?.every((a) => a.subject !== "국어")).toBe(true);
    expect(ga.warnings.join(" ")).toContain("주마다 다른 칸");
  });

  it("빠진 요일은 안내한다 (다른 주에 있으면 채운다)", () => {
    const grades = [{ grade: 3, classes: ["바다"] }];
    const cell = () => ["수학(가상)"];
    const r = parseNeisWholeTimetable([
      fakePage({
        title: true,
        grades,
        cell,
        days: [
          { date: "2026.11.30.", periods: [1] },
          { date: "2026.12.07.", periods: [1] },
        ],
      }),
    ]);
    expect(r.warnings.join(" ")).toContain("화·수·목·금요일 수업이 없습니다");
    expect(r.weeks).toBe(2);
  });

  it("반별 기초시간표 PDF는 전체시간표로 보지 않는다", () => {
    expect(
      isWholeTimetable([
        [{ str: "기초시간표 조회", x: 0, y: 0, w: 10, h: 10 }],
      ]),
    ).toBe(false);
  });
});

const SAMPLE = path.resolve(__dirname, "../samples-private/전체시간표.pdf");

describe.skipIf(!existsSync(SAMPLE))(
  "실제 나이스 전체시간표 PDF (로컬 전용)",
  () => {
    it("모든 반을 읽고 반마다 주 시간이 고르다", async () => {
      const lib = path.resolve(
        __dirname,
        "../node_modules/pdfjs-dist/legacy/build/pdf.mjs",
      );
      const pdfjs = await import(/* @vite-ignore */ pathToFileURL(lib).href);
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(readFileSync(SAMPLE)),
      }).promise;
      const pages: PageItem[][] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        pages.push(
          toPageItems(
            content.items.filter((it: object) => "str" in it),
            (x, y) => vp.convertToViewportPoint(x, y),
          ),
        );
      }
      expect(isWholeTimetable(pages)).toBe(true);
      const r = parseNeisWholeTimetable(pages);
      // 결과 요약만 출력 (실명은 출력하지 않는다)
      console.log(
        r.warnings,
        r.classes
          .map(
            (c) =>
              `${c.grade}-${c.className}:${[1, 2, 3, 4, 5].map((d) => c.cells.filter((x) => x.weekday === d).length).join("")}${c.warnings.length ? `(경고${c.warnings.length})` : ""}`,
          )
          .join(" "),
      );
      const subjects = new Set(
        r.classes.flatMap((c) => c.cells.map((x) => x.subject)),
      );
      console.log([...subjects].join(", "));
      expect(r.classes.length).toBeGreaterThan(40);
      // 보결 칸 추천 요약 (이름 없이 근거만)
      const fixed = fixSubstitutes(r.classes);
      const fixes = fixed.flatMap((c) =>
        c.cells
          .filter((x) => x.subFix)
          .map(
            (x) =>
              `${c.grade}-${c.className} ${"월화수목금"[x.weekday - 1]}${x.period} ${x.subject}: ${x.subFix!.applied ? "적용" : "확인"} ${x.subFix!.reason}`,
          ),
      );
      console.log(fixes.join("\n"));
      expect(fixes.length).toBeGreaterThan(0);
      expect(r.classes.every((c) => c.cells.every((x) => x.teacherName))).toBe(
        true,
      );
    }, 60_000);
  },
);
