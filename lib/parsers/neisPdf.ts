// 나이스 '기초시간표 조회' PDF → 학급 시간표 (CLAUDE.md §5-1)
//
// 이 파일의 parseNeisTimetable은 순수 함수다. PDF에서 뽑은 텍스트 조각(글자 + 좌표)을 받아
// 요일 머리글의 x 위치로 열을, 'n교시'의 y 위치로 행을 정한 뒤 칸마다 글자를 모은다.
// 바닥글(학교명·출력 시각·IP·출력자)은 표 바깥이라 읽지 않는다.

import type { Weekday } from "@/lib/types";
import { toPageItems, type PageItem } from "./neisWholePdf";

/** PDF 텍스트 조각. 좌표는 PDF 기준(아래쪽이 y=0) */
export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ParsedCell {
  weekday: Weekday;
  period: number;
  subject: string;
  /** 괄호 안 교사 이름. 없으면 null */
  teacherName: string | null;
  /** 과목명 앞에 '*'가 있던 칸 (다른 반과 교사가 겹침) */
  overlap: boolean;
  /** 전체시간표에서 보결('(보)')로 들어온 칸을 원래 선생님으로 바꾼 기록 (fixSubstitutes) */
  subFix?: SubFix;
  /** 여러 주를 비교했더니 주마다 달랐던 칸 */
  varies?: boolean;
  /** 주마다 달랐던 칸에서 고르지 않은 다른 주의 수업 (subject "" = 그 주엔 빈 칸) */
  alts?: { date: string; subject: string; teacherName: string }[];
}

export interface SubFix {
  /** PDF에 적힌 보결 선생님 */
  from: string | null;
  /** 추천한 원래 선생님 (못 찾으면 null) */
  to: string | null;
  /** 추천 근거 (예: '5학년 체육 전담', '이 반 담임') */
  reason: string;
  /** 지금 칸에 추천을 적용했는지 */
  applied: boolean;
  /** 추천 선생님이 그 시간에 다른 반 수업이 있어 적용하지 않음 */
  uncertain?: boolean;
}

export interface ParsedClassTimetable {
  schoolYear: number | null;
  semester: number | null;
  grade: number;
  /** 반 이름. 숫자가 아닐 수 있다 (예: "바다") */
  className: string;
  cells: ParsedCell[];
  /** 사용자에게 보여줄 확인 필요 사항 */
  warnings: string[];
}

const WEEKDAY_HEADERS: Record<string, Weekday> = {
  월요일: 1,
  화요일: 2,
  수요일: 3,
  목요일: 4,
  금요일: 5,
};
const CLASS_LINE =
  /(\d{4})\s*학년도\s*(\d)\s*학기\s*(\d)\s*학년\s*(.+?)\s*반\s*$/;
const PERIOD_LABEL = /^(\d{1,2})\s*교시$/;
const TEACHER_LINE = /^\((.*)\)$/;

const centerX = (it: PdfTextItem) => it.x + it.width / 2;
const centerY = (it: PdfTextItem) => it.y + it.height / 2;

/** 정렬된 중심값 목록에서 value에 가장 가까운 것의 번호 (허용 거리 밖이면 -1) */
function nearestIndex(
  centers: number[],
  value: number,
  maxDistance: number,
): number {
  let best = -1;
  let bestDist = Infinity;
  centers.forEach((c, i) => {
    const d = Math.abs(c - value);
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return bestDist <= maxDistance ? best : -1;
}

/** 이웃한 값들 사이 간격의 최솟값 (칸 너비·높이 추정용) */
function minGap(sorted: number[]): number {
  let gap = Infinity;
  for (let i = 1; i < sorted.length; i++)
    gap = Math.min(gap, Math.abs(sorted[i] - sorted[i - 1]));
  return gap;
}

/** 칸 안의 글자들을 과목명과 교사명으로 나눈다 */
export function splitCellText(lines: string[]): {
  subject: string;
  teacherName: string | null;
  overlap: boolean;
} {
  let teacherName: string | null = null;
  const subjectParts: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    const m = TEACHER_LINE.exec(line);
    if (m) teacherName = m[1].trim() || null;
    else if (line) subjectParts.push(line);
  }
  let subject = subjectParts.join("");
  // 한 줄에 "국어(홍길동)"처럼 붙어 나오는 경우
  if (!teacherName) {
    const inline = /^(.*?)\(([^()]+)\)$/.exec(subject);
    if (inline) {
      subject = inline[1];
      teacherName = inline[2].trim();
    }
  }
  const overlap = subject.startsWith("*");
  if (overlap) subject = subject.slice(1);
  return { subject: subject.trim(), teacherName, overlap };
}

export function parseNeisTimetable(
  items: PdfTextItem[],
  fileName = "PDF",
): ParsedClassTimetable {
  const texts = items.filter((it) => it.str.trim() !== "");
  const warnings: string[] = [];

  // 1) 학년·반 줄
  const classItem = texts.find((it) => CLASS_LINE.test(it.str.trim()));
  if (!classItem) {
    throw new Error(
      `${fileName}: '○학년 ○반' 줄을 찾지 못했습니다. 나이스 '기초시간표 조회' PDF가 맞는지 확인해 주세요.`,
    );
  }
  const [, year, semester, grade, className] = CLASS_LINE.exec(
    classItem.str.trim(),
  )!;

  // 2) 열: 요일 머리글
  const headerItems = texts.filter((it) => it.str.trim() in WEEKDAY_HEADERS);
  const headers = headerItems
    .map((it) => ({
      weekday: WEEKDAY_HEADERS[it.str.trim()],
      x: centerX(it),
      y: centerY(it),
    }))
    .sort((a, b) => a.x - b.x);
  if (headers.length < 5) {
    throw new Error(`${fileName}: 월~금 요일 머리글을 찾지 못했습니다.`);
  }
  const colCenters = headers.map((h) => h.x);
  const colHalf = minGap(colCenters) / 2;
  const headerY = Math.min(...headers.map((h) => h.y));

  // 3) 행: 'n교시' (요일 머리글보다 아래, 왼쪽 열)
  const periodLabels = texts
    .filter(
      (it) =>
        PERIOD_LABEL.test(it.str.trim()) &&
        centerY(it) < headerY &&
        centerX(it) < colCenters[0] - colHalf,
    )
    .map((it) => ({
      period: Number(PERIOD_LABEL.exec(it.str.trim())![1]),
      y: centerY(it),
    }))
    .sort((a, b) => b.y - a.y);
  if (periodLabels.length === 0) {
    throw new Error(`${fileName}: '1교시' 같은 교시 표시를 찾지 못했습니다.`);
  }
  const rowCenters = periodLabels.map((p) => p.y);
  const rowHalf = (rowCenters.length > 1 ? minGap(rowCenters) : 30) / 2;
  const tableBottom = rowCenters[rowCenters.length - 1] - rowHalf;

  // 4) 표 안의 조각을 칸에 나눠 담는다
  const buckets = new Map<string, PdfTextItem[]>();
  for (const it of texts) {
    if (it === classItem || headerItems.includes(it)) continue;
    const cy = centerY(it);
    if (cy >= headerY || cy < tableBottom) continue; // 머리글 위, 바닥글
    const col = nearestIndex(colCenters, centerX(it), colHalf);
    if (col < 0) continue; // 교시 열 등
    const row = nearestIndex(rowCenters, cy, rowHalf);
    if (row < 0) continue;
    const key = `${col}|${row}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(it);
  }

  const cells: ParsedCell[] = [];
  for (const [key, parts] of buckets) {
    const [col, row] = key.split("|").map(Number);
    // 위 → 아래, 같은 줄이면 왼쪽 → 오른쪽
    parts.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: string[] = [];
    let lastY: number | null = null;
    for (const p of parts) {
      if (lastY !== null && Math.abs(p.y - lastY) < 2)
        lines[lines.length - 1] += p.str;
      else lines.push(p.str);
      lastY = p.y;
    }
    const { subject, teacherName, overlap } = splitCellText(lines);
    const weekday = headers[col].weekday;
    const period = periodLabels[row].period;
    if (!subject) continue;
    if (!teacherName)
      warnings.push(
        `${"월화수목금"[weekday - 1]} ${period}교시 '${subject}': 교사 이름이 없습니다.`,
      );
    cells.push({ weekday, period, subject, teacherName, overlap });
  }
  cells.sort((a, b) => a.weekday - b.weekday || a.period - b.period);

  if (cells.length === 0) warnings.push("읽은 수업이 하나도 없습니다.");

  return {
    schoolYear: Number(year),
    semester: Number(semester),
    grade: Number(grade),
    className: className.trim(),
    cells,
    warnings,
  };
}

/**
 * 브라우저에서 PDF의 모든 쪽 글자를 뽑는다.
 * - firstPage: 1쪽, PDF 좌표 (반별 '기초시간표 조회'용)
 * - pages: 모든 쪽, 화면 좌표 (전학년 '전체시간표'용, 가로로 돌린 쪽도 바로 읽힘)
 * 파일은 이 컴퓨터 안에서만 읽고 어디에도 보내지 않는다.
 */
export async function extractPdf(
  data: ArrayBuffer,
): Promise<{ firstPage: PdfTextItem[]; pages: PageItem[][] }> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/pdf.worker.min.mjs`;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  try {
    const firstPage: PdfTextItem[] = [];
    const pages: PageItem[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const items = content.items.filter((it) => "str" in it) as {
        str: string;
        transform: number[];
        width: number;
        height: number;
      }[];
      if (i === 1) {
        for (const it of items)
          firstPage.push({
            str: it.str,
            x: it.transform[4],
            y: it.transform[5],
            width: it.width,
            height: it.height,
          });
      }
      const vp = page.getViewport({ scale: 1 });
      pages.push(toPageItems(items, (x, y) => vp.convertToViewportPoint(x, y)));
    }
    return { firstPage, pages };
  } finally {
    await doc.destroy();
  }
}

/**
 * 브라우저에서 PDF 파일의 1쪽 텍스트 조각을 뽑는다.
 * 파일은 이 컴퓨터 안에서만 읽고 어디에도 보내지 않는다.
 */
export async function extractPdfTextItems(
  data: ArrayBuffer,
): Promise<PdfTextItem[]> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    // scripts/copy-pdf-worker.mjs가 public/ 으로 복사해 둔 파일
    pdfjs.GlobalWorkerOptions.workerSrc = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/pdf.worker.min.mjs`;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  try {
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const it of content.items) {
      if (!("str" in it)) continue;
      items.push({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        width: it.width,
        height: it.height,
      });
    }
    return items;
  } finally {
    await doc.destroy();
  }
}
