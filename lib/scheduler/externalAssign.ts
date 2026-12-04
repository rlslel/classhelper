// 외부강사 자동 배정 (CLAUDE.md §7-2, 11/30 사용자가 설명한 현장 로직)
//
// 1. 담임 수업 칸에 놓는 것이 기본 (그 담임 수업은 그냥 빠진다, 시수 맞바꾸기 없음)
// 2. 담임 칸이 없으면 전담·원어민 수업을 다른 반과 맞바꾸거나(같은 주) 비어 있는 시간으로 옮겨 자리를 만든다
//    → "○○전담 선생님께 수업 변경 요청"
// 3. 그래도 안 되면 '배정 못 함 + 이유'
// 경우의 수가 많으므로 여러 방식으로 배치해 서로 다른 추천 안을 만들고 비교표로 보여 준다.

import { newId, weekdayOf } from "@/lib/substitute/rules";
import type {
  CellChange,
  ExternalProgram,
  ExternalSession,
  LessonCell,
  SchoolData,
  SpecialistRequest,
  Teacher,
} from "@/lib/types";
import { mondayOf, schoolDays, weekDates } from "./dates";
import { TimetableGrid } from "./grid";

/** 한 회차를 놓을 수 있는 자리 하나 */
export interface SlotCandidate {
  classId: string;
  date: string;
  periods: number[];
  /** 전담 변경 요청 수 (0이면 담임 칸만 씀) */
  cost: number;
  changes: CellChange[];
  requests: SpecialistRequest[];
}

export interface PlanSummary {
  sessions: ExternalSession[];
  requests: SpecialistRequest[];
  /** 반별로 못 놓은 회차 수와 이유 */
  unplaced: { classId: string; missing: number; reason: string }[];
  /** 반별로 빠지는 담임 수업 (교과 → 시간) — 나이스 입력 참고용 */
  dropped: Record<string, Record<string, number>>;
  placedHours: number;
  neededHours: number;
  endDate: string | null;
}

export interface Plan extends PlanSummary {
  id: string;
  /** 어떤 방식으로 만든 안인지 */
  label: string;
}

interface Ctx {
  data: SchoolData;
  program: ExternalProgram;
  teacherById: Map<string, Teacher>;
  grid: TimetableGrid;
  /** 날짜|교시 → 이 강사가 이미 수업 중 */
  instructorBusy: Set<string>;
  exclude: Set<string>;
}

const busyKey = (date: string, period: number) => `${date}|${period}`;

/** 이 프로그램이 피하는 날 = 프로그램만의 빼는 날짜 + 학사일정 쉬는 날 */
export function excludedDates(data: SchoolData | undefined, program: ExternalProgram): string[] {
  return [...program.excludeDates, ...(data?.calendar ?? []).map((d) => d.date)];
}

/** 담임 수업 칸인지 (교사 없는 칸도 담임 칸처럼 다룬다) */
function isHomeroomCell(ctx: Ctx, cell: LessonCell): boolean {
  if (cell.external) return false;
  if (!cell.teacherId) return true;
  return ctx.teacherById.get(cell.teacherId)?.type === "homeroom";
}

const gradeOf = (classId: string) => Number(classId.split("-")[0]);

/**
 * 전담·원어민 수업(teacher P가 반 X에 date1·period S)을 옮겨 자리를 만든다.
 * - 같은 주, 같은 학년 반과 맞바꾸기 → 비어 있는 시간으로 옮기기 → 다른 학년 반과 맞바꾸기 순으로 찾는다
 * reserved: 이번 회차에서 이미 쓴 칸(날짜|반|교시)과 교사 시간(날짜|교시|교사)
 */
function findSpecialistFix(
  ctx: Ctx,
  classId: string,
  date: string,
  period: number,
  cell: LessonCell,
  reserved: Set<string>,
): { changes: CellChange[]; request: SpecialistRequest } | null {
  const teacherId = cell.teacherId!;
  const { grid } = ctx;
  const max = ctx.data.school.maxPeriods;
  const free = (d: string, c: string, p: number) => !grid.isChanged(d, c, p) && !reserved.has(`${d}|${c}|${p}`);
  const options: { rank: number; dist: number; changes: CellChange[]; request: SpecialistRequest }[] = [];

  for (const d2 of weekDates(date)) {
    if (ctx.exclude.has(d2)) continue;
    for (let p2 = 1; p2 <= max; p2++) {
      if (d2 === date && p2 === period) continue;
      if (!free(d2, classId, p2)) continue;
      const xCell = grid.cell(d2, classId, p2);
      if (!xCell || !isHomeroomCell(ctx, xCell)) continue; // 우리 반 그 시간이 담임 수업이어야 전담이 들어올 수 있다
      if (reserved.has(`${d2}|${p2}|${teacherId}`)) continue;
      const dist = Math.abs(weekdayOf(d2)! - weekdayOf(date)!) * 10 + Math.abs(p2 - period);
      const movedLesson: LessonCell = { subject: cell.subject, teacherId };
      const other = grid.teacherClass(d2, teacherId, p2);

      if (other === null) {
        // 그 시간 전담 선생님이 비어 있다 → 우리 반 수업을 그 시간으로 옮긴다
        options.push({
          rank: 1,
          dist,
          changes: [{ date: d2, classId, period: p2, before: xCell, after: movedLesson }],
          request: { teacherId, subject: cell.subject, kind: "moveToFree", from: { classId, date, period }, to: { date: d2, period: p2 } },
        });
      } else if (other !== classId && free(d2, other, p2) && free(date, other, period)) {
        // 그 시간 전담 선생님은 다른 반(Y)에 들어간다 → Y와 시간을 맞바꾼다
        const yAtS = grid.cell(date, other, period);
        const yAtT = grid.cell(d2, other, p2);
        if (!yAtS || !yAtT || !isHomeroomCell(ctx, yAtS)) continue; // Y의 원래 시간이 담임 수업이어야 전담이 들어갈 수 있다
        options.push({
          rank: gradeOf(other) === gradeOf(classId) ? 0 : 2,
          dist,
          changes: [
            { date: d2, classId, period: p2, before: xCell, after: movedLesson },
            { date, classId: other, period, before: yAtS, after: { subject: yAtT.subject, teacherId } },
            { date: d2, classId: other, period: p2, before: yAtT, after: yAtS },
          ],
          request: {
            teacherId,
            subject: cell.subject,
            kind: "swapWithClass",
            from: { classId, date, period },
            to: { date: d2, period: p2 },
            otherClassId: other,
          },
        });
      }
    }
  }
  options.sort((a, b) => a.rank - b.rank || a.dist - b.dist);
  return options[0] ?? null;
}

/** 반 X의 date·startPeriod 에 한 회차를 놓을 수 있으면 그 자리를 돌려준다 */
export function evaluateSlot(ctx: Ctx, classId: string, date: string, startPeriod: number): SlotCandidate | null {
  const { program, grid } = ctx;
  const periods = Array.from({ length: program.blockSize }, (_, i) => startPeriod + i);
  // 외부강사 수업 시간에도 담임은 교실에 함께 있어야 한다 (11/30 사용자) → 담당 교사 = 그 반 담임
  const homeroomId = ctx.data.classes.find((c) => c.id === classId)?.homeroomTeacherId ?? null;
  const external: LessonCell = {
    subject: program.name,
    teacherId: homeroomId,
    external: { programId: program.id, instructor: program.instructor },
  };
  const reserved = new Set<string>();
  const changes: CellChange[] = [];
  const requests: SpecialistRequest[] = [];

  for (const p of periods) {
    if (ctx.instructorBusy.has(busyKey(date, p))) return null; // 강사는 같은 시간에 한 반만
    if (grid.isChanged(date, classId, p)) return null; // 이미 다른 변경이 있는 칸은 건드리지 않는다
    if (!grid.cell(date, classId, p)) return null; // 그 반 수업이 없는 시간
    reserved.add(`${date}|${classId}|${p}`);
  }
  for (const p of periods) {
    const cell = grid.cell(date, classId, p)!;
    if (cell.external) return null;
    if (!isHomeroomCell(ctx, cell)) {
      const fix = findSpecialistFix(ctx, classId, date, p, cell, reserved);
      if (!fix) return null;
      for (const ch of fix.changes) {
        reserved.add(`${ch.date}|${ch.classId}|${ch.period}`);
        if (ch.after.teacherId) reserved.add(`${ch.date}|${ch.period}|${ch.after.teacherId}`);
      }
      changes.push(...fix.changes);
      requests.push(fix.request);
    }
    changes.push({ date, classId, period: p, before: cell, after: external });
  }
  return { classId, date, periods, cost: requests.length, changes, requests };
}

function makeCtx(data: SchoolData, program: ExternalProgram, existing: CellChange[]): Ctx {
  const grid = new TimetableGrid(data, existing);
  const instructorBusy = new Set<string>();
  for (const ch of existing) {
    if (ch.after.external?.instructor === program.instructor) instructorBusy.add(busyKey(ch.date, ch.period));
  }
  return {
    data,
    program,
    teacherById: new Map(data.teachers.map((t) => [t.id, t])),
    grid,
    instructorBusy,
    exclude: new Set(excludedDates(data, program)),
  };
}

/** 그 날짜에 회차를 시작할 수 있는 교시 (블록이면 연속 교시가 모두 가능 시간이어야 한다) */
function startPeriodsOn(program: ExternalProgram, date: string): number[] {
  const wd = weekdayOf(date);
  if (!wd) return [];
  const set = new Set(program.slots.filter((s) => s.weekday === wd).map((s) => s.period));
  return [...set].filter((p) => Array.from({ length: program.blockSize }, (_, i) => set.has(p + i))).sort((a, b) => a - b);
}

function candidatesFor(ctx: Ctx, classId: string, dates: string[]): SlotCandidate[] {
  const out: SlotCandidate[] = [];
  for (const date of dates) {
    for (const p of startPeriodsOn(ctx.program, date)) {
      const c = evaluateSlot(ctx, classId, date, p);
      if (c) out.push(c);
    }
  }
  return out;
}

export const sessionsNeeded = (program: ExternalProgram) => Math.ceil(program.hoursPerClass / program.blockSize);

/** 회차 목록으로 비교표용 요약을 만든다 */
export function summarize(data: SchoolData, program: ExternalProgram, sessions: ExternalSession[], reasons: Record<string, string> = {}): PlanSummary {
  const teacherById = new Map(data.teachers.map((t) => [t.id, t]));
  const need = sessionsNeeded(program);
  const unplaced: PlanSummary["unplaced"] = [];
  for (const classId of program.classIds) {
    const placed = sessions.filter((s) => s.classId === classId).length;
    if (placed < need) {
      unplaced.push({ classId, missing: need - placed, reason: reasons[classId] ?? "기간 안에 놓을 자리가 부족합니다." });
    }
  }
  const dropped: PlanSummary["dropped"] = {};
  for (const s of sessions) {
    // 맞바꿈 상대 반(Y)의 담임 수업은 다른 시간으로 옮겨 갔을 뿐 빠지지 않았다 (12/3 수정).
    // 같은 회차 안에서 '옮겨 온' 담임 수업(after가 담임 수업인 칸)을 세어 두고 그만큼은 빼고 센다.
    const movedIn = new Map<string, number>();
    for (const ch of s.changes) {
      const a = ch.after;
      if (a.external || !a.teacherId || teacherById.get(a.teacherId)?.type !== "homeroom") continue;
      const k = `${ch.classId}|${a.subject}|${a.teacherId}`;
      movedIn.set(k, (movedIn.get(k) ?? 0) + 1);
    }
    for (const ch of s.changes) {
      // 담임 수업이 외부강사·전담 수업으로 바뀐 칸 = 빠지는 담임 수업
      const b = ch.before;
      if (!b || b.external || (b.teacherId && teacherById.get(b.teacherId)?.type !== "homeroom")) continue;
      // 담임 수업이 다른 시간으로 옮겨 간 칸은 빠진 게 아니다 (외부강사 칸은 담임이 함께 있어도 빠진 것으로 센다)
      if (!ch.after.external && ch.after.teacherId && teacherById.get(ch.after.teacherId)?.type === "homeroom") continue;
      const k = `${ch.classId}|${b.subject}|${b.teacherId}`;
      if (!ch.after.external && (movedIn.get(k) ?? 0) > 0) {
        movedIn.set(k, movedIn.get(k)! - 1);
        continue;
      }
      dropped[ch.classId] ??= {};
      dropped[ch.classId][b.subject] = (dropped[ch.classId][b.subject] ?? 0) + 1;
    }
  }
  const dates = sessions.map((s) => s.date).sort();
  return {
    sessions,
    requests: sessions.flatMap((s) => s.requests),
    unplaced,
    dropped,
    placedHours: sessions.reduce((n, s) => n + s.periods.length, 0),
    neededHours: need * program.blockSize * program.classIds.length,
    endDate: dates.at(-1) ?? null,
  };
}

interface Strategy {
  label: string;
  /** 자리 고르는 순서 (앞에 올수록 먼저) */
  compare: (a: SlotCandidate, b: SlotCandidate, classIndex: number) => number;
  /** 반 순서 */
  classOrder: (ids: string[], round: number) => string[];
}

const rotate = <T,>(xs: T[], n: number) => (xs.length ? [...xs.slice(n % xs.length), ...xs.slice(0, n % xs.length)] : xs);

/** 재현 가능한 난수 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const byDate = (a: SlotCandidate, b: SlotCandidate) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

function strategies(): Strategy[] {
  const list: Strategy[] = [
    {
      label: "가장 빠르게",
      compare: (a, b) => a.cost - b.cost || byDate(a, b) || a.periods[0] - b.periods[0],
      classOrder: (ids, round) => rotate(ids, round),
    },
    {
      label: "오전 교시 위주",
      compare: (a, b) => a.cost - b.cost || a.periods[0] - b.periods[0] || byDate(a, b),
      classOrder: (ids, round) => rotate(ids, round),
    },
    {
      label: "오후 교시 위주",
      compare: (a, b) => a.cost - b.cost || b.periods[0] - a.periods[0] || byDate(a, b),
      classOrder: (ids, round) => rotate(ids, round),
    },
    {
      label: "요일 고르게",
      compare: (a, b, i) =>
        a.cost - b.cost ||
        ((weekdayOf(a.date)! + i) % 5) - ((weekdayOf(b.date)! + i) % 5) ||
        byDate(a, b) ||
        a.periods[0] - b.periods[0],
      classOrder: (ids) => ids,
    },
  ];
  for (let seed = 1; seed <= 4; seed++) {
    const r = rng(seed * 7919);
    const noise = new Map<string, number>();
    const n = (c: SlotCandidate) => {
      const k = `${c.classId}|${c.date}|${c.periods[0]}`;
      if (!noise.has(k)) noise.set(k, r());
      return noise.get(k)!;
    };
    list.push({
      label: `섞어 보기 ${seed}`,
      compare: (a, b) => a.cost - b.cost || n(a) - n(b),
      classOrder: (ids, round) => rotate(ids, round + seed),
    });
  }
  return list;
}

/** 한 가지 방식으로 배치한다 */
function runStrategy(data: SchoolData, program: ExternalProgram, existing: CellChange[], strategy: Strategy): PlanSummary {
  const ctx = makeCtx(data, program, existing);
  const need = sessionsNeeded(program);
  const days = schoolDays(program.startDate, program.endDate, excludedDates(data, program)).filter(
    (d) => startPeriodsOn(program, d).length > 0,
  );
  const sessions: ExternalSession[] = [];
  const placed = new Map<string, number>();
  const usedClassDate = new Set<string>();
  const usedClassWeek = new Set<string>();
  const perDay = new Map<string, number>();
  const everHadCandidate = new Set<string>();
  const classIndex = new Map(program.classIds.map((id, i) => [id, i]));

  const place = (c: SlotCandidate) => {
    ctx.grid.applyAll(c.changes);
    for (const p of c.periods) ctx.instructorBusy.add(busyKey(c.date, p));
    placed.set(c.classId, (placed.get(c.classId) ?? 0) + 1);
    usedClassDate.add(`${c.classId}|${c.date}`);
    usedClassWeek.add(`${c.classId}|${mondayOf(c.date)}`);
    perDay.set(c.date, (perDay.get(c.date) ?? 0) + 1);
    sessions.push({
      id: newId("ses"),
      programId: program.id,
      classId: c.classId,
      date: c.date,
      periods: c.periods,
      changes: c.changes,
      requests: c.requests,
    });
  };

  const pick = (classId: string, dates: string[]) => {
    const cands = candidatesFor(
      ctx,
      classId,
      dates.filter(
        (d) =>
          !usedClassDate.has(`${classId}|${d}`) &&
          (program.pattern !== "rotation" || (perDay.get(d) ?? 0) < Math.max(1, program.perDay)),
      ),
    );
    if (cands.length) everHadCandidate.add(classId);
    cands.sort((a, b) => strategy.compare(a, b, classIndex.get(classId) ?? 0));
    return cands[0] ?? null;
  };

  if (program.pattern === "asap") {
    // 반마다 한 회차씩 돌아가며 가장 좋은 자리에 놓는다
    for (let round = 0; round < need; round++) {
      for (const classId of strategy.classOrder(program.classIds, round)) {
        if ((placed.get(classId) ?? 0) >= need) continue;
        const c = pick(classId, days);
        if (c) place(c);
      }
    }
  } else {
    // 정기형·분할 순환형: 주마다 반마다 최대 1회
    const weeks = [...new Set(days.map(mondayOf))];
    weeks.forEach((week, round) => {
      const weekDays = days.filter((d) => mondayOf(d) === week);
      for (const classId of strategy.classOrder(program.classIds, round)) {
        if ((placed.get(classId) ?? 0) >= need || usedClassWeek.has(`${classId}|${week}`)) continue;
        const c = pick(classId, weekDays);
        if (c) place(c);
      }
    });
  }

  const reasons: Record<string, string> = {};
  for (const id of program.classIds) {
    if (!everHadCandidate.has(id)) {
      reasons[id] = "강사 가능 요일·교시에 이 반이 놓을 수 있는 칸이 없습니다 (전담 수업을 옮길 자리도 없음).";
    }
  }
  return summarize(data, program, sessions, reasons);
}

const signature = (s: PlanSummary) =>
  s.sessions
    .map((x) => `${x.classId}|${x.date}|${x.periods[0]}`)
    .sort()
    .join(",");

/** 비교 순서: 못 놓은 시간 적음 → 전담 변경 요청 적음 → 빨리 끝남 */
export function comparePlans(a: PlanSummary, b: PlanSummary): number {
  return (
    b.placedHours - a.placedHours ||
    a.requests.length - b.requests.length ||
    (a.endDate ?? "9999") .localeCompare(b.endDate ?? "9999")
  );
}

/**
 * 서로 다른 추천 안을 최대 maxPlans개 만든다.
 * existing: 이미 확정된 다른 외부강사 회차 등 (그 위에 얹는다)
 */
export function generatePlans(
  data: SchoolData,
  program: ExternalProgram,
  existing: CellChange[] = [],
  maxPlans = 4,
): { plans: Plan[]; tried: number; candidateSlots: number; capacityHours: number; neededHours: number; busyHours: number } {
  const results: { label: string; summary: PlanSummary }[] = [];
  const seen = new Set<string>();
  const list = strategies();
  for (const st of list) {
    const summary = runStrategy(data, program, existing, st);
    const sig = signature(summary);
    if (seen.has(sig)) continue;
    seen.add(sig);
    results.push({ label: st.label, summary });
  }
  results.sort((a, b) => comparePlans(a.summary, b.summary));

  // 반마다 처음에 고를 수 있던 자리 수 (경우의 수 안내용)
  const ctx = makeCtx(data, program, existing);
  const days = schoolDays(program.startDate, program.endDate, excludedDates(data, program));
  const candidateSlots = program.classIds.reduce((n, id) => n + candidatesFor(ctx, id, days).length, 0);

  return {
    plans: results.slice(0, maxPlans).map((r, i) => ({ id: `plan-${i + 1}`, label: r.label, ...r.summary })),
    tried: list.length,
    candidateSlots,
    ...capacity(program, data, ctx.instructorBusy),
  };
}

/**
 * 회차 하나를 옮길 수 있는 다른 자리들 (다른 회차들은 그대로 둔 채).
 * 같은 반의 다른 회차와 같은 날은 빼고, 전담 변경 요청이 적은 순 → 날짜 순.
 */
export function alternativesFor(
  data: SchoolData,
  program: ExternalProgram,
  sessions: ExternalSession[],
  sessionId: string,
  existing: CellChange[] = [],
  limit = 40,
): SlotCandidate[] {
  const target = sessions.find((s) => s.id === sessionId);
  if (!target) return [];
  const others = sessions.filter((s) => s.id !== sessionId);
  const ctx = makeCtx(data, program, [...existing, ...others.flatMap((s) => s.changes)]);
  for (const s of others) for (const p of s.periods) ctx.instructorBusy.add(busyKey(s.date, p));
  const usedDates = new Set(others.filter((s) => s.classId === target.classId).map((s) => s.date));
  const days = schoolDays(program.startDate, program.endDate, excludedDates(data, program)).filter((d) => !usedDates.has(d));
  return candidatesFor(ctx, target.classId, days)
    .filter((c) => !(c.date === target.date && c.periods[0] === target.periods[0]))
    .sort((a, b) => a.cost - b.cost || byDate(a, b) || a.periods[0] - b.periods[0])
    .slice(0, limit);
}

/** 회차를 다른 자리로 옮긴 새 회차 목록 */
export function moveSession(sessions: ExternalSession[], sessionId: string, to: SlotCandidate): ExternalSession[] {
  return sessions.map((s) =>
    s.id === sessionId ? { ...s, date: to.date, periods: to.periods, changes: to.changes, requests: to.requests } : s,
  );
}

/** 확정된 모든 회차의 변경 칸 */
export const changesOf = (programs: ExternalProgram[]) => programs.flatMap((p) => p.sessions.flatMap((s) => s.changes));

/**
 * 강사가 기간 동안 들어올 수 있는 시간(차시)과 필요한 시간.
 * 강사는 한 번에 한 반만 가르치므로 capacity < needed 면 처음부터 다 놓을 수 없다.
 */
export function capacity(
  program: ExternalProgram,
  data?: SchoolData,
  /** 같은 강사가 다른 프로그램으로 이미 수업하는 시간 (busyKey) — 그 시간은 뺀다 (12/3) */
  busy: Set<string> = new Set(),
): { capacityHours: number; neededHours: number; busyHours: number } {
  const days = schoolDays(program.startDate, program.endDate, excludedDates(data, program));
  const capacityHours = days.reduce((n, d) => n + blocksOn(program, d, busy) * program.blockSize, 0);
  const allHours = days.reduce((n, d) => n + blocksOn(program, d) * program.blockSize, 0);
  return {
    capacityHours,
    neededHours: sessionsNeeded(program) * program.blockSize * program.classIds.length,
    busyHours: allHours - capacityHours,
  };
}

/** 그 날 겹치지 않게 놓을 수 있는 블록 수 */
function blocksOn(program: ExternalProgram, date: string, busy: Set<string> = new Set()): number {
  const wd = weekdayOf(date);
  if (!wd) return 0;
  const ps = [...new Set(program.slots.filter((s) => s.weekday === wd && !busy.has(busyKey(date, s.period))).map((s) => s.period))].sort(
    (a, b) => a - b,
  );
  let count = 0;
  for (let i = 0; i < ps.length; ) {
    if (Array.from({ length: program.blockSize }, (_, k) => ps.includes(ps[i] + k)).every(Boolean)) {
      count++;
      i += program.blockSize;
    } else i++;
  }
  return count;
}
