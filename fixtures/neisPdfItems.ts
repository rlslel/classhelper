// 나이스 '기초시간표 조회' PDF의 텍스트 조각을 흉내 내는 가상 데이터
// 좌표 배치는 실제 PDF(A4, 595×842)와 같게 맞췄고, 이름과 내용은 모두 가상이다.

import type { PdfTextItem } from "@/lib/parsers/neisPdf";

const COL_X = [155.5, 243.8, 332.2, 420.5, 508.8]; // 월~금 열 중심
const ROW_Y = [642.5, 607.1, 578.6, 550.1, 514.7, 479.2, 450.7, 422.2]; // 1~8교시 행 중심
const LINE = 14; // 칸 안 줄 간격

/** 칸 내용: "국어(김가상)" 또는 줄바꿈을 "/"로 표시 "바른글씨글쓰기/6(활동)(김가상)" */
export type FakeGrid = (string | null)[][]; // [교시][요일]

const item = (str: string, cx: number, cy: number): PdfTextItem => {
  const width = str.length * 5;
  return { str, x: cx - width / 2, y: cy - 5, width, height: 10 };
};

export function fakeNeisItems(opts: { header: string; grid: FakeGrid; footer?: boolean }): PdfTextItem[] {
  const items: PdfTextItem[] = [
    item("기초시간표 조회", 298, 766),
    item(opts.header, 112, 730),
    item("2026.10.31.", 526, 730),
    item("※ 참고", 60, 710),
    item("*과목명 : 다른 반과 교사가 겹침", 170, 710),
    item("교시", 76, 678),
    ...["월요일", "화요일", "수요일", "목요일", "금요일"].map((d, i) => item(d, COL_X[i], 678)),
    ...ROW_Y.map((y, i) => item(`${i + 1}교시`, 76, y)),
  ];
  opts.grid.forEach((row, p) =>
    row.forEach((cell, d) => {
      if (!cell) return;
      const m = /^(.*)\((.*)\)$/.exec(cell)!;
      const lines = [...m[1].split("/"), `(${m[2]})`];
      const top = ROW_Y[p] + ((lines.length - 1) * LINE) / 2;
      lines.forEach((line, k) => items.push(item(line, COL_X[d], top - k * LINE)));
    }),
  );
  if (opts.footer !== false) {
    // 바닥글: 학교명·출력 시각·IP·출력자 → 파서가 읽으면 안 된다
    items.push(item("가상초등학교/2026.10.31 12:04/10.0.***.1/출력자가상", 480, 18));
    items.push(item("가상초등학교", 524, 52));
    items.push(item("1", 282, 52));
  }
  return items;
}
