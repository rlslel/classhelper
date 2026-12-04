// 날짜 계산 도우미 ("YYYY-MM-DD" 문자열, 이 컴퓨터 시간 기준)
import { todayString, weekdayOf } from "@/lib/substitute/rules";

const parse = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export function addDays(date: string, days: number): string {
  const dt = parse(date);
  dt.setDate(dt.getDate() + days);
  return todayString(dt);
}

/** 그 주 월요일 */
export function mondayOf(date: string): string {
  const day = parse(date).getDay(); // 0=일
  return addDays(date, day === 0 ? -6 : 1 - day);
}

/** 시작일~종료일 사이의 평일 (빼는 날짜 제외) */
export function schoolDays(start: string, end: string, exclude: string[] = []): string[] {
  const out: string[] = [];
  if (!start || !end || start > end) return out;
  const skip = new Set(exclude);
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (weekdayOf(d) && !skip.has(d)) out.push(d);
    if (out.length > 400) break; // 잘못된 기간 방어
  }
  return out;
}

/** 그 주의 월~금 */
export function weekDates(date: string): string[] {
  const mon = mondayOf(date);
  return [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
}
