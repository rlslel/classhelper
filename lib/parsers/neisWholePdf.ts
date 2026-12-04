// 나이스 '전체시간표'(전학년, 한 주 날짜별) PDF → 학급 시간표 여러 개 (12/4 사용자)
//
// 반별 '기초시간표 조회'를 한 반씩 내려받는 대신, 전학년 한 주 시간표 PDF 하나로 모든 반을 읽는다.
// 실제 파일 구조 (가로 A4, 여러 쪽):
//   - 머리글: 'n 학년'(여러 반에 걸친 칸) 아래에 반 이름(가람, 나리, …, 디딤1)
//   - 왼쪽 두 열: 일자(2026.11.30. (월)) · 교시(1교시~)
//   - 칸: '국어(홍길동)'. 길면 '바른생활(홍' / '길동)'처럼 두 줄로 나뉜다
//   - 열이 많아 쪽마다 10반 정도씩 나뉘고, 날짜(행)도 여러 쪽에 걸친다. 쪽마다 머리글이 다시 나온다
//   - 바닥글(학교명·출력 시각·IP·출력자)은 표 바깥이라 읽지 않는다
// 그 주의 '실제' 시간표이므로 날짜를 요일로 바꿔 요일별 고정 시간표로 쓴다.
// 두 주 이상이 들어 있으면 같은 요일·교시를 서로 비교해 평소 수업을 고른다 (보결·행사 칸 걸러 내기, 12/4).
// 이 파일의 parseNeisWholeTimetable은 순수 함수다 (좌표는 화면 기준: 왼쪽 위가 0, 아래로 갈수록 y가 커진다).

import type { Weekday } from "@/lib/types";
import {
  splitCellText,
  type ParsedCell,
  type ParsedClassTimetable,
} from "./neisPdf";

/** 화면 기준 글자 조각. x = 왼쪽 끝, y = 글자 기준선, w = 너비, h = 글자 높이 */
export interface PageItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WholeTimetableResult {
  classes: ParsedClassTimetable[];
  /** 파일 전체에 대한 안내 (빠진 요일 등) */
  warnings: string[];
  /** 들어 있던 주 수 (두 주 이상이면 서로 비교해 평소 수업을 고른다) */
  weeks: number;
}

const GRADE_LABEL = /^(\d)\s*학년$/;
const PERIOD_LABEL = /^(\d{1,2})\s*교시$/;
const DATE_LABEL = /^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?$/;
const YEAR_LINE = /(\d{4})\s*학년도\s*(\d)\s*학기/;
/** 그 주에 보결로 바뀐 칸 표시 */
const SUB_MARK = /^\(보\)\s*/;

/** pdf.js 글자 조각 + 쪽 보기 변환 → 화면 기준 조각 (가로로 돌린 쪽도 바로 읽힌다) */
export function toPageItems(
  items: { str: string; transform: number[]; width: number; height: number }[],
  toView: (x: number, y: number) => number[],
): PageItem[] {
  const out: PageItem[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const [a, b, c, d, e, f] = it.transform;
    const scale = Math.hypot(a, b) || 1;
    const [x1, y1] = toView(e, f);
    const [x2] = toView(e + (a / scale) * it.width, f + (b / scale) * it.width);
    out.push({
      str: it.str,
      x: Math.min(x1, x2),
      y: y1,
      w: Math.abs(x2 - x1),
      h: Math.hypot(c, d) || it.height || 10,
    });
  }
  return out;
}

const cx = (it: PageItem) => it.x + it.w / 2;
/** 글자 가운데 높이 (기준선에서 글자 높이의 반만큼 위) */
const cy = (it: PageItem) => it.y - it.h / 2;

/** 이 PDF가 전학년 '전체시간표'인지 */
export function isWholeTimetable(pages: PageItem[][]): boolean {
  const first = (pages[0] ?? []).map((it) => it.str.replace(/\s/g, ""));
  return (
    first.some((s) => s.includes("전체시간표") || s.endsWith("전학년")) &&
    first.includes("일자")
  );
}

/**
 * 반 이름 열들을 학년 머리글에 나눠 준다.
 * 학년 머리글은 그 학년 반들의 가운데에 있으므로, 이어진 묶음으로 나눴을 때
 * 묶음 가운데와 머리글 위치가 가장 가까운 나눔을 고른다.
 */
export function splitColumnsByGrade(
  colCenters: number[],
  gradeCenters: number[],
): number[] {
  const n = colCenters.length;
  const k = gradeCenters.length;
  if (k === 0) return [];
  if (k === 1) return colCenters.map(() => 0);
  let best: number[] = [];
  let bestCost = Infinity;
  // 경계 위치를 모두 시도 (학년 머리글은 한 쪽에 많아야 2~3개)
  const walk = (start: number, g: number, acc: number[], cost: number) => {
    if (cost >= bestCost) return;
    if (g === k - 1) {
      if (start >= n) return;
      const group = colCenters.slice(start);
      const c =
        cost +
        Math.abs(
          group.reduce((a, b) => a + b, 0) / group.length - gradeCenters[g],
        );
      if (c < bestCost) {
        bestCost = c;
        best = [...acc, ...group.map(() => g)];
      }
      return;
    }
    for (let end = start + 1; end <= n - (k - 1 - g); end++) {
      const group = colCenters.slice(start, end);
      const c = Math.abs(
        group.reduce((a, b) => a + b, 0) / group.length - gradeCenters[g],
      );
      walk(end, g + 1, [...acc, ...group.map(() => g)], cost + c);
    }
  };
  walk(0, 0, [], 0);
  return best;
}

function nearest(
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

const weekdayOfDate = (y: number, m: number, d: number): number =>
  new Date(y, m - 1, d).getDay();

export function parseNeisWholeTimetable(
  pages: PageItem[][],
  fileName = "PDF",
): WholeTimetableResult {
  let schoolYear: number | null = null;
  let semester: number | null = null;
  /** 반 → "요일|교시" → 날짜마다 읽은 칸 (여러 주가 들어 있으면 여러 개) */
  const byClass = new Map<
    string,
    {
      grade: number;
      className: string;
      slots: Map<string, RawCell[]>;
      /** 날짜 → 그날 이 반의 과목들 (행사 날 짐작용) */
      daySubjects: Map<string, Set<string>>;
      warnings: string[];
    }
  >();
  const datesOfWeekday = new Map<number, Set<string>>();
  const fileWarnings: string[] = [];

  pages.forEach((raw, pageIndex) => {
    const texts = raw
      .filter((it) => it.str.trim() !== "")
      .map((it) => ({ ...it, str: it.str.trim() }));
    for (const it of texts) {
      const m = YEAR_LINE.exec(it.str);
      if (m && schoolYear === null) {
        schoolYear = Number(m[1]);
        semester = Number(m[2]);
      }
    }
    const periodHeader = texts.find((it) => it.str === "교시");
    const gradeLabels = texts.filter((it) => GRADE_LABEL.test(it.str));
    if (!periodHeader || gradeLabels.length === 0) return; // 머리글 없는 쪽 (빈 쪽 등)

    // 1) 반 이름: 학년 머리글 아래 ~ '교시' 머리글 높이, 교시 열보다 오른쪽
    const gradeY = Math.min(...gradeLabels.map(cy));
    const headerBottom = cy(periodHeader) + periodHeader.h * 1.3;
    const left = periodHeader.x + periodHeader.w;
    const classItems = texts
      .filter(
        (it) =>
          cy(it) > gradeY + 1 &&
          cy(it) <= headerBottom &&
          it.x > left &&
          !GRADE_LABEL.test(it.str) &&
          it.str !== "일자" &&
          it.str !== "교시",
      )
      .sort((a, b) => cx(a) - cx(b));
    if (classItems.length === 0) return;
    const colCenters = classItems.map(cx);
    const colGap =
      colCenters.length > 1
        ? Math.min(...colCenters.slice(1).map((c, i) => c - colCenters[i]))
        : 60;
    const gradesSorted = gradeLabels
      .map((it) => ({ grade: Number(GRADE_LABEL.exec(it.str)![1]), x: cx(it) }))
      .sort((a, b) => a.x - b.x);
    const gradeIndex = splitColumnsByGrade(
      colCenters,
      gradesSorted.map((g) => g.x),
    );
    const columns = classItems.map((it, i) => ({
      grade: gradesSorted[gradeIndex[i]].grade,
      className: it.str,
    }));

    // 2) 행: 'n교시' (머리글 아래, 왼쪽 교시 열)
    const periodLabels = texts
      .filter(
        (it) =>
          PERIOD_LABEL.test(it.str) &&
          cy(it) > headerBottom &&
          cx(it) < colCenters[0] - colGap / 2,
      )
      .map((it) => ({
        period: Number(PERIOD_LABEL.exec(it.str)![1]),
        y: cy(it),
      }))
      .sort((a, b) => a.y - b.y);
    if (periodLabels.length === 0) return;

    // 3) 날짜: 교시 열보다 왼쪽. 날짜 칸은 그날 교시들의 가운데에 있다
    const dateLabels = texts
      .filter(
        (it) =>
          DATE_LABEL.test(it.str) &&
          cy(it) > headerBottom &&
          it.x < periodHeader.x,
      )
      .map((it) => {
        const [, y, m, d] = DATE_LABEL.exec(it.str)!.map(Number);
        return {
          date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
          weekday: weekdayOfDate(y, m, d),
          y: cy(it),
        };
      });
    if (dateLabels.length === 0) {
      fileWarnings.push(`${pageIndex + 1}쪽: 날짜를 찾지 못해 건너뛰었습니다.`);
      return;
    }
    // 교시 번호가 다시 작아지면 다음 날짜
    const groups: { from: number; to: number }[] = [];
    periodLabels.forEach((p, i) => {
      if (i === 0 || p.period <= periodLabels[i - 1].period)
        groups.push({ from: i, to: i });
      else groups[groups.length - 1].to = i;
    });
    const rowDate: (typeof dateLabels)[number][] = [];
    for (const g of groups) {
      const mid = (periodLabels[g.from].y + periodLabels[g.to].y) / 2;
      const date = dateLabels.reduce((a, b) =>
        Math.abs(b.y - mid) < Math.abs(a.y - mid) ? b : a,
      );
      for (let i = g.from; i <= g.to; i++) rowDate[i] = date;
    }

    // 행 경계: 이웃한 교시 표시의 가운데
    const ys = periodLabels.map((p) => p.y);
    const bounds = ys.map((y, i) => {
      const up =
        i > 0
          ? (y + ys[i - 1]) / 2
          : y - (ys.length > 1 ? (ys[1] - ys[0]) / 2 : 20);
      const down =
        i < ys.length - 1
          ? (y + ys[i + 1]) / 2
          : y + (ys.length > 1 ? (ys[i] - ys[i - 1]) / 2 : 20);
      return [up, down] as const;
    });
    const rowOf = (y: number) =>
      bounds.findIndex(([up, down]) => y >= up && y < down);

    // 4) 칸 글자 모으기
    const buckets = new Map<string, PageItem[]>();
    for (const it of texts) {
      if (cy(it) <= headerBottom || it.x < left) continue;
      if (PERIOD_LABEL.test(it.str) || DATE_LABEL.test(it.str)) continue;
      const row = rowOf(cy(it));
      if (row < 0) continue;
      const col = nearest(colCenters, cx(it), colGap / 2);
      if (col < 0) continue;
      const key = `${row}|${col}`;
      buckets.set(key, [...(buckets.get(key) ?? []), it]);
    }

    for (const [key, parts] of buckets) {
      const [row, col] = key.split("|").map(Number);
      const date = rowDate[row];
      if (date.weekday < 1 || date.weekday > 5) continue; // 토·일
      datesOfWeekday.set(
        date.weekday,
        (datesOfWeekday.get(date.weekday) ?? new Set()).add(date.date),
      );

      parts.sort((a, b) => a.y - b.y || a.x - b.x);
      const lines: string[] = [];
      let lastY: number | null = null;
      for (const p of parts) {
        if (lastY !== null && Math.abs(p.y - lastY) < 2)
          lines[lines.length - 1] += p.str;
        else lines.push(p.str);
        lastY = p.y;
      }
      const joined = lines.join("");
      const substituted = SUB_MARK.test(joined);
      const { subject, teacherName, overlap } = splitCellText([
        joined.replace(SUB_MARK, ""),
      ]);
      if (!subject) continue;

      const { grade, className } = columns[col];
      const ck = `${grade}-${className}`;
      if (!byClass.has(ck))
        byClass.set(ck, {
          grade,
          className,
          slots: new Map(),
          daySubjects: new Map(),
          warnings: [],
        });
      const cls = byClass.get(ck)!;
      const weekday = date.weekday as Weekday;
      const period = periodLabels[row].period;
      const sk = `${weekday}|${period}`;
      cls.slots.set(sk, [
        ...(cls.slots.get(sk) ?? []).filter((x) => x.date !== date.date),
        { date: date.date, subject, teacherName, overlap, substituted },
      ]);
      cls.daySubjects.set(
        date.date,
        (cls.daySubjects.get(date.date) ?? new Set()).add(subject),
      );
    }
  });

  if (byClass.size === 0) {
    throw new Error(`${fileName}: 전체시간표에서 반과 수업을 찾지 못했습니다.`);
  }
  const missing = ([1, 2, 3, 4, 5] as const).filter(
    (d) => !datesOfWeekday.has(d),
  );
  if (missing.length > 0) {
    fileWarnings.push(
      `${missing.map((d) => "월화수목금"[d - 1]).join("·")}요일 수업이 없습니다. 휴일이 없는 주의 전체시간표를 받거나, 그 요일 칸을 직접 넣어 주세요.`,
    );
  }
  const weeks = Math.max(...[...datesOfWeekday.values()].map((s) => s.size));

  const classes: ParsedClassTimetable[] = [...byClass.values()]
    .map((c) => {
      const cells: ParsedCell[] = [];
      let varies = 0;
      for (const [sk, entries] of c.slots) {
        const [weekday, period] = sk.split("|").map(Number) as [
          Weekday,
          number,
        ];
        const pick = pickCell(
          entries,
          (date) => c.daySubjects.get(date)?.size ?? 0,
        );
        // 그 요일 날짜가 여러 개인데 칸이 서로 다르거나 어떤 주엔 없으면 '주마다 다름'
        const dayCount = datesOfWeekday.get(weekday)?.size ?? 1;
        const normal = entries.filter((e) => !e.substituted);
        const differs =
          new Set(normal.map((e) => `${e.subject}|${e.teacherName}`)).size >
            1 ||
          (dayCount > 1 && entries.length < dayCount);
        if (differs) varies++;
        if (!pick.teacherName)
          c.warnings.push(
            `${"월화수목금"[weekday - 1]} ${period}교시 '${pick.subject}': 교사 이름이 없습니다.`,
          );
        cells.push({
          weekday,
          period,
          subject: pick.subject,
          teacherName: pick.teacherName,
          overlap: pick.overlap,
          // 모든 주에서 보결이었던 칸 → 원래 선생님은 fixSubstitutes가 찾는다
          ...(pick.substituted
            ? {
                subFix: {
                  from: pick.teacherName,
                  to: null,
                  reason: "",
                  applied: false,
                },
              }
            : {}),
          ...(differs ? { varies: true, alts: otherWeeks(entries, pick, datesOfWeekday.get(weekday)) } : {}),
        });
      }
      if (varies > 0)
        c.warnings.push(
          `주마다 다른 칸 ${varies}개 (점선 칸, 많이 나온 쪽으로 넣음)`,
        );
      return {
        schoolYear,
        semester,
        grade: c.grade,
        className: c.className,
        cells: cells.sort(
          (a, b) => a.weekday - b.weekday || a.period - b.period,
        ),
        warnings:
          cells.length === 0 ? ["읽은 수업이 하나도 없습니다."] : c.warnings,
      };
    })
    .sort(
      (a, b) =>
        a.grade - b.grade ||
        a.className.localeCompare(b.className, "ko", { numeric: true }),
    );
  return { classes, warnings: fileWarnings, weeks };
}

interface RawCell {
  date: string;
  subject: string;
  teacherName: string | null;
  overlap: boolean;
  substituted: boolean;
}

/**
 * 여러 주에서 읽은 같은 요일·교시 칸 중 '평소 수업'을 고른다.
 * 1) 보결('(보)')이 아닌 칸을 먼저
 * 2) 가장 많이 나온 것 (과목+교사)
 * 3) 같으면 그날 과목 종류가 많은 날 (행사 날은 하루 내내 같은 과목이라 뒤로)
 * 4) 그래도 같으면 앞 날짜
 */
export function pickCell(
  entries: RawCell[],
  diversity: (date: string) => number,
): RawCell {
  const pool = entries.some((e) => !e.substituted)
    ? entries.filter((e) => !e.substituted)
    : entries;
  const key = (e: RawCell) => `${e.subject}|${e.teacherName}`;
  const count = new Map<string, number>();
  for (const e of pool) count.set(key(e), (count.get(key(e)) ?? 0) + 1);
  return [...pool].sort(
    (a, b) =>
      count.get(key(b))! - count.get(key(a))! ||
      diversity(b.date) - diversity(a.date) ||
      a.date.localeCompare(b.date),
  )[0];
}

/** 고르지 않은 다른 주의 수업 (같은 것은 한 번만, 칸이 없던 주는 빈 칸) */
function otherWeeks(
  entries: RawCell[],
  pick: RawCell,
  dates: Set<string> | undefined,
): { date: string; subject: string; teacherName: string }[] {
  const seen = new Set([`${pick.subject}|${pick.teacherName}`]);
  const out: { date: string; subject: string; teacherName: string }[] = [];
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = `${e.subject}|${e.teacherName}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ date: e.date, subject: e.subject, teacherName: e.teacherName ?? "" });
  }
  for (const d of [...(dates ?? [])].sort())
    if (!entries.some((e) => e.date === d) && !seen.has("|")) {
      seen.add("|");
      out.push({ date: d, subject: "", teacherName: "" });
    }
  return out;
}