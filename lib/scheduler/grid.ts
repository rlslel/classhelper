// 날짜별 실제 시간표 = 기초시간표 + 날짜별 변경(CellChange)
// 외부강사 배정과 보결 계산이 함께 쓴다.

import { weekdayOf } from "@/lib/substitute/rules";
import type { CellChange, LessonCell, SchoolData, TimetableCell } from "@/lib/types";

const cellKey = (date: string, classId: string, period: number) => `${date}|${classId}|${period}`;
const baseKey = (classId: string, weekday: number, period: number) => `${classId}|${weekday}|${period}`;
const teacherKey = (a: string | number, period: number, teacherId: string) => `${a}|${period}|${teacherId}`;

export const toLessonCell = (c: TimetableCell): LessonCell => ({ subject: c.subject, teacherId: c.teacherId });

export class TimetableGrid {
  private base = new Map<string, TimetableCell>();
  /** 요일|교시|교사 → 그 시간 기초시간표에서 그 교사가 들어가는 반들 */
  private baseTeacher = new Map<string, string[]>();
  private over = new Map<string, LessonCell>();
  /** 날짜|교시|교사 → 변경으로 그 교사가 들어가게 된 반들 */
  private overTeacher = new Map<string, Set<string>>();

  constructor(
    readonly data: SchoolData,
    changes: CellChange[] = [],
  ) {
    for (const c of data.baseTimetable) {
      this.base.set(baseKey(c.classId, c.weekday, c.period), c);
      if (c.teacherId) {
        const k = teacherKey(c.weekday, c.period, c.teacherId);
        this.baseTeacher.set(k, [...(this.baseTeacher.get(k) ?? []), c.classId]);
      }
    }
    this.applyAll(changes);
  }

  /** 그 날짜·반·교시의 실제 수업 (수업이 없으면 null) */
  cell(date: string, classId: string, period: number): LessonCell | null {
    const o = this.over.get(cellKey(date, classId, period));
    if (o) return o;
    const wd = weekdayOf(date);
    if (!wd) return null;
    const b = this.base.get(baseKey(classId, wd, period));
    return b ? toLessonCell(b) : null;
  }

  /** 그 칸이 이미 날짜별 변경으로 바뀌었는지 */
  isChanged(date: string, classId: string, period: number): boolean {
    return this.over.has(cellKey(date, classId, period));
  }

  /** 그 날짜·교시에 교사가 들어가는 반 (없으면 null) */
  teacherClass(date: string, teacherId: string, period: number): string | null {
    const moved = this.overTeacher.get(teacherKey(date, period, teacherId));
    if (moved && moved.size) return [...moved][0];
    const wd = weekdayOf(date);
    if (!wd) return null;
    for (const classId of this.baseTeacher.get(teacherKey(wd, period, teacherId)) ?? []) {
      // 기초시간표 수업이 변경으로 사라지지 않았을 때만
      if (!this.over.has(cellKey(date, classId, period))) return classId;
    }
    return null;
  }

  apply(change: CellChange) {
    // 예전 방식으로 저장된 외부강사 칸(담당 교사 없음)은 그 반 담임이 함께 있는 것으로 채운다
    const ch =
      change.after.external && !change.after.teacherId
        ? { ...change, after: { ...change.after, teacherId: this.homeroomOf(change.classId) } }
        : change;
    const k = cellKey(ch.date, ch.classId, ch.period);
    const prev = this.over.get(k);
    if (prev?.teacherId) this.overTeacher.get(teacherKey(ch.date, ch.period, prev.teacherId))?.delete(ch.classId);
    this.over.set(k, ch.after);
    if (ch.after.teacherId) {
      const tk = teacherKey(ch.date, ch.period, ch.after.teacherId);
      if (!this.overTeacher.has(tk)) this.overTeacher.set(tk, new Set());
      this.overTeacher.get(tk)!.add(ch.classId);
    }
  }

  private homeroomOf(classId: string): string | null {
    return this.data.classes.find((c) => c.id === classId)?.homeroomTeacherId ?? null;
  }

  applyAll(changes: CellChange[]) {
    for (const ch of changes) this.apply(ch);
  }
}
