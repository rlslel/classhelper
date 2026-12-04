// 직접 테스트용 '가상 나이스 기초시간표 PDF'를 만든다.
//   실행: npm run test-data   → 테스트자료/ 폴더에 만들어진다 (git에는 올라가지 않음)
//
// - 가상초등학교(48반) 시간표를 실제 나이스 PDF와 같은 배치로 그린다
// - 교사 이름은 모두 지어낸 이름이다
// - 실제 PDF처럼: 반 이름이 숫자가 아닌 반, 두 줄로 나뉘는 긴 과목명, '*' 겹침 표시, 바닥글(학교명·출력자·IP) 포함
// - 만든 뒤 프로그램의 파서로 다시 읽어 칸 수가 맞는지 스스로 확인한다

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { generateDemoSchool } from "@/fixtures/demoSchool";
import { parseNeisTimetable, type PdfTextItem } from "@/lib/parsers/neisPdf";
import type { TimetableCell } from "@/lib/types";

const OUT = path.resolve("테스트자료");
const FONT_PATH = "C:/Windows/Fonts/malgun.ttf";

// ---- 지어낸 이름 ----
const SURNAMES = "김이박최정강조윤장임한오서신권황안송전홍".split("");
const GIVEN = ["가람", "나래", "다온", "라온", "마루", "바름", "사랑", "아름", "자람", "하늘", "보람", "새롬", "슬기", "한별", "은솔", "도담", "해솔", "누리", "단비", "여름", "초롱", "푸름", "한결", "빛나", "솔지"];
function fakeName(i: number) {
  return SURNAMES[i % SURNAMES.length] + GIVEN[(i * 7) % GIVEN.length];
}

// 6학년은 반 이름을 숫자 대신 이름으로 (실제 학교처럼)
const NAMED_CLASSES = ["바다", "하늘", "누리", "가람", "나래", "보람", "슬기", "온새미"];
const className = (classId: string) => {
  const [grade, n] = classId.split("-").map(Number);
  return grade === 6 ? NAMED_CLASSES[n - 1] : String(n);
};

// 일부 칸은 실제처럼 긴 이름으로 바꾼다 (두 줄로 나뉨)
const LONG_SUBJECTS: Record<string, string> = { 창체: "자율·자치활동", 실과: "바른글씨글쓰기6(활동)" };

// ---- 실제 나이스 PDF와 같은 좌표 (A4 595×842) ----
const COL_CENTER = [155.5, 243.8, 332.2, 420.5, 508.8];
// 행 높이는 실제(28~35pt)보다 조금 넉넉하게 44pt로 했다. 파서는 상대 위치로 읽으므로 결과는 같다.
const ROW_HEIGHT = 44;
const HEADER_BOTTOM = 660;
const ROW_EDGES = Array.from({ length: 9 }, (_, i) => HEADER_BOTTOM - ROW_HEIGHT * i);
/** 글자 기준선: 두 줄(과목+교사)이 칸 가운데에 오도록 */
const ROW_BASE = ROW_EDGES.slice(0, 8).map((top) => top - ROW_HEIGHT / 2 - 3);
const COL_WIDTH = 88.33;
const COL_LEFT = COL_CENTER[0] - COL_WIDTH / 2;
const TABLE_TOP = 690;

function drawCentered(page: PDFPage, font: PDFFont, text: string, cx: number, y: number, size = 10) {
  page.drawText(text, { x: cx - font.widthOfTextAtSize(text, size) / 2, y, size, font, color: rgb(0, 0, 0) });
}

/** 과목명을 7글자마다 줄바꿈 (실제 PDF처럼) */
function wrap(text: string, max = 7): string[] {
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += max) lines.push(text.slice(i, i + max));
  return lines;
}

async function makePdf(
  fontBytes: Buffer,
  opts: { grade: number; name: string; cells: { weekday: number; period: number; subject: string; teacher: string | null; overlap: boolean }[] },
) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await doc.embedFont(fontBytes, { subset: true });
  const page = doc.addPage([595, 842]);

  page.drawText("기초시간표 조회", { x: 225.6, y: 756.6, size: 20, font: f });
  page.drawText(`2026학년도 2학기 ${opts.grade} 학년 ${opts.name} 반`, { x: 42.5, y: 726, size: 9, font: f });
  page.drawText("2026.11.25.", { x: 501.5, y: 726, size: 9, font: f });
  page.drawText("※ 참고", { x: 42.5, y: 705.4, size: 10, font: f });
  page.drawText("*과목명 : 다른 반과 교사가 겹침", { x: 92.5, y: 705.4, size: 10, font: f });

  // 표 선
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
  const right = COL_LEFT + COL_WIDTH * 5;
  for (const y of [TABLE_TOP, ...ROW_EDGES]) line(42, y, right, y);
  for (const x of [42, ...Array.from({ length: 6 }, (_, i) => COL_LEFT + COL_WIDTH * i)]) line(x, TABLE_TOP, x, ROW_EDGES.at(-1)!);

  drawCentered(page, f, "교시", 76, 672.2, 12);
  ["월요일", "화요일", "수요일", "목요일", "금요일"].forEach((d, i) => drawCentered(page, f, d, COL_CENTER[i], 672.2, 12));
  ROW_BASE.forEach((y, i) => drawCentered(page, f, `${i + 1}교시`, 76, y));

  for (const c of opts.cells) {
    const subject = (c.overlap ? "*" : "") + c.subject;
    const lines = [...wrap(subject), ...(c.teacher ? [`(${c.teacher})`] : [])];
    const top = ROW_BASE[c.period - 1] + ((lines.length - 1) * 14) / 2;
    lines.forEach((text, k) => drawCentered(page, f, text, COL_CENTER[c.weekday - 1], top - k * 14));
  }

  // 바닥글: 프로그램이 읽으면 안 되는 부분 (모두 가상)
  page.drawText("가상초등학교/2026.11.25 09:00/10.0.***.1/가상출력자", { x: 380, y: 13, size: 6, font: f });
  page.drawText("가상초등학교", { x: 494.3, y: 46.9, size: 10, font: f });
  page.drawText("1 / 1", { x: 279.7, y: 47.5, size: 10, font: f });
  return doc.save();
}

async function extract(bytes: Uint8Array): Promise<PdfTextItem[]> {
  const lib = path.resolve("node_modules/pdfjs-dist/legacy/build/pdf.mjs");
  const pdfjs = await import(pathToFileURL(lib).href);
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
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

async function main() {
  const school = generateDemoSchool();
  const fontBytes = readFileSync(FONT_PATH);
  const nameOf = new Map(school.teachers.map((t, i) => [t.id, fakeName(i)]));

  // 폴더를 지우지 않고 파일만 덮어쓴다 (탐색기에서 폴더를 열어 둬도 되도록)
  const allDir = path.join(OUT, "1_전체학교_48반");
  const sixDir = path.join(OUT, "2_6학년만_8반");
  const etcDir = path.join(OUT, "3_오류_확인용");
  for (const d of [allDir, sixDir, etcDir]) mkdirSync(d, { recursive: true });

  // '*' 겹침 표시는 실제처럼 몇 칸에만 붙인다 (6학년 1~3반의 첫 체육 칸)
  const keyOf = (c: TimetableCell) => `${c.classId}|${c.weekday}|${c.period}`;
  const overlapKeys = new Set(
    ["6-1", "6-2", "6-3"].map((id) => keyOf(school.baseTimetable.find((c) => c.classId === id && c.subject === "체육")!)),
  );
  // 반마다 첫 번째 창체·실과 칸은 긴 이름으로 (두 줄로 나뉘는 경우 확인용)
  const longKeys = new Set(
    school.classes.flatMap((cls) => {
      const first = school.baseTimetable.find((c) => c.classId === cls.id && c.subject in LONG_SUBJECTS);
      return first ? [keyOf(first)] : [];
    }),
  );

  let checked = 0;
  for (const cls of school.classes) {
    const cells = school.baseTimetable
      .filter((c) => c.classId === cls.id)
      .map((c: TimetableCell) => ({
        weekday: c.weekday,
        period: c.period,
        subject: longKeys.has(keyOf(c)) ? LONG_SUBJECTS[c.subject] : c.subject,
        teacher: c.teacherId ? nameOf.get(c.teacherId)! : null,
        overlap: overlapKeys.has(keyOf(c)),
      }));
    const name = className(cls.id);
    const bytes = await makePdf(fontBytes, { grade: cls.grade, name, cells });
    const fileName = `기초시간표_${cls.grade}학년_${name}반.pdf`;
    writeFileSync(path.join(allDir, fileName), bytes);
    if (cls.grade === 6) writeFileSync(path.join(sixDir, fileName), bytes);

    // 스스로 확인: 프로그램 파서로 다시 읽기
    const parsed = parseNeisTimetable(await extract(bytes), fileName);
    const ok =
      parsed.grade === cls.grade &&
      parsed.className === name &&
      parsed.cells.length === cells.length &&
      parsed.warnings.length === 0 &&
      cells.every((c) =>
        parsed.cells.some(
          (p) =>
            p.weekday === c.weekday &&
            p.period === c.period &&
            p.subject === c.subject &&
            p.teacherName === c.teacher &&
            p.overlap === c.overlap,
        ),
      );
    if (!ok) throw new Error(`${fileName}: 다시 읽은 결과가 다릅니다`);
    checked++;
  }

  // 오류 확인용: 시간표가 아닌 PDF
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await doc.embedFont(fontBytes, { subset: true });
  doc.addPage([595, 842]).drawText("가정통신문 (시간표가 아닌 문서)", { x: 60, y: 760, size: 16, font: f });
  writeFileSync(path.join(etcDir, "시간표가_아닌_문서.pdf"), await doc.save());

  // 교사 이름 ↔ 가상학교 별칭 대응표 (결과 확인용)
  const rows = school.teachers
    .filter((t) => school.baseTimetable.some((c) => c.teacherId === t.id))
    .map((t) => `| ${nameOf.get(t.id)} | ${t.displayName.replace(/^6-(\d)/, (_, n) => `6-${NAMED_CLASSES[n - 1]}`)} |`);
  writeFileSync(
    path.join(OUT, "가상교사_명단.md"),
    `# 가상 교사 명단 (지어낸 이름)\n\n| PDF 속 이름 | 역할 |\n|---|---|\n${rows.join("\n")}\n`,
  );

  console.log(`완료: ${checked}개 학급 PDF를 만들고 프로그램으로 다시 읽어 모두 맞는지 확인했습니다.`);
  console.log(`위치: ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
