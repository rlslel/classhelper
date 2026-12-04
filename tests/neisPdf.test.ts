import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { fakeNeisItems } from "@/fixtures/neisPdfItems";
import { parseNeisTimetable, splitCellText, type PdfTextItem } from "@/lib/parsers/neisPdf";

const HEADER = "2026학년도 2학기 6 학년 바다 반";

describe("칸 글자 나누기", () => {
  it("괄호 줄은 교사, 나머지는 이어 붙여 과목", () => {
    expect(splitCellText(["바른글씨글쓰기", "6(활동)", "(김가상)"])).toEqual({
      subject: "바른글씨글쓰기6(활동)",
      teacherName: "김가상",
      overlap: false,
    });
  });

  it("'*'가 붙으면 떼고 겹침으로 표시", () => {
    expect(splitCellText(["*체육", "(박가상)"])).toEqual({ subject: "체육", teacherName: "박가상", overlap: true });
  });

  it("한 줄에 붙어 나와도 나눈다", () => {
    expect(splitCellText(["국어(김가상)"])).toEqual({ subject: "국어", teacherName: "김가상", overlap: false });
  });

  it("교사가 없으면 null", () => {
    expect(splitCellText(["창체"]).teacherName).toBeNull();
  });
});

describe("나이스 기초시간표 PDF 읽기 (가상 PDF)", () => {
  const grid = [
    ["국어(김가상)", "사회(김가상)", "수학(김가상)", "바른글씨글쓰기/6(활동)(김가상)", "수학(김가상)"],
    ["국어(김가상)", "*체육(박가상)", "영어(김가상)", "체육(박가상)", null],
    ["사회(김가상)", "과학(최가상)", null, "과학(최가상)", "영어(김가상)"],
  ];
  const parsed = parseNeisTimetable(fakeNeisItems({ header: HEADER, grid }));

  it("학년도·학기·학년·반 이름(숫자가 아니어도)을 읽는다", () => {
    expect(parsed).toMatchObject({ schoolYear: 2026, semester: 2, grade: 6, className: "바다" });
  });

  it("빈칸을 빼고 모든 칸을 요일·교시에 맞게 읽는다", () => {
    expect(parsed.cells).toHaveLength(13);
    expect(parsed.cells.find((c) => c.weekday === 4 && c.period === 1)).toEqual({
      weekday: 4,
      period: 1,
      subject: "바른글씨글쓰기6(활동)",
      teacherName: "김가상",
      overlap: false,
    });
    expect(parsed.cells.find((c) => c.weekday === 2 && c.period === 2)).toMatchObject({
      subject: "체육",
      teacherName: "박가상",
      overlap: true,
    });
    expect(parsed.cells.some((c) => c.weekday === 5 && c.period === 2)).toBe(false);
  });

  it("바닥글(학교명·출력자·IP)은 읽지 않는다", () => {
    const all = JSON.stringify(parsed);
    expect(all).not.toContain("출력자가상");
    expect(all).not.toContain("가상초등학교");
    expect(parsed.warnings).toEqual([]);
  });

  it("교사 이름이 없는 칸은 경고한다", () => {
    const items = fakeNeisItems({ header: HEADER, grid: [] });
    items.push({ str: "창체", x: 145, y: 640, width: 20, height: 10 });
    const p = parseNeisTimetable(items);
    expect(p.cells).toEqual([{ weekday: 1, period: 1, subject: "창체", teacherName: null, overlap: false }]);
    expect(p.warnings[0]).toContain("교사 이름이 없습니다");
  });

  it("기초시간표 PDF가 아니면 알기 쉬운 오류", () => {
    expect(() => parseNeisTimetable([{ str: "다른 문서", x: 0, y: 0, width: 10, height: 10 }], "a.pdf")).toThrow(
      "기초시간표 조회",
    );
  });
});

// 실제 나이스 PDF(samples-private/, 커밋 안 됨)가 있는 컴퓨터에서만 돌아간다.
// 실명이 화면에 찍히지 않도록 개수와 구조만 확인한다.
const SAMPLE = path.resolve(__dirname, "../samples-private/기초시간표.pdf");

describe.skipIf(!existsSync(SAMPLE))("실제 나이스 PDF (로컬 전용)", () => {
  async function extract(file: string): Promise<PdfTextItem[]> {
    const lib = path.resolve(__dirname, "../node_modules/pdfjs-dist/legacy/build/pdf.mjs");
    const pdfjs = await import(/* @vite-ignore */ pathToFileURL(lib).href);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)) }).promise;
    const content = await (await doc.getPage(1)).getTextContent();
    return content.items
      .filter((it: { str?: string }) => "str" in it)
      .map((it: { str: string; transform: number[]; width: number; height: number }) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        width: it.width,
        height: it.height,
      }));
  }

  it("6학년 바다반, 주 29시간(6·6·5·6·6), 교사 3명, 경고 없음", async () => {
    const p = parseNeisTimetable(await extract(SAMPLE));
    expect([p.grade, p.className, p.cells.length, p.warnings.length]).toEqual([6, "바다", 29, 0]);
    const perDay = [1, 2, 3, 4, 5].map((d) => p.cells.filter((c) => c.weekday === d).length);
    expect(perDay).toEqual([6, 6, 5, 6, 6]);
    expect(new Set(p.cells.map((c) => c.teacherName)).size).toBe(3);
    // 두 줄로 나뉜 긴 과목명(…6(활동))이 한 칸으로 합쳐졌는지 (학교 고유 과목명은 코드에 남기지 않는다)
    expect(p.cells.some((c) => c.subject.length > 6 && /\d\(활동\)$/.test(c.subject))).toBe(true);
  }, 30_000); // pdf.js 첫 로딩이 느릴 수 있다
});
