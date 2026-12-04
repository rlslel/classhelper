// 학년 행사 (현장체험학습·축제 등) — CLAUDE.md §7-3
// - 행사 시간 대상 반의 수업은 모두 '행사'로 바뀐다. 담임은 반과 함께 있다(수업 있음).
// - 그 시간 전담·원어민 수업은 빠진다 → 전담 결손 목록, 그 선생님은 학교에 남아 빈 시간(보결 후보)
// - 인솔 지원 교사는 행사 시간 동안 '행사 인솔'로 보결 불가, 원래 있던 다른 반 수업은 보결이 필요하다

import type { Absence, CellChange, ExternalProgram, SchoolData, SchoolEvent, SubstituteData, Teacher } from "@/lib/types";
import { COVER_PREFIX, coverAbsences } from "@/lib/substitute/longAbsence";
import { TimetableGrid } from "./grid";

const periodsOf = (data: SchoolData, ev: SchoolEvent) =>
  ev.periods.length ? ev.periods : Array.from({ length: data.school.maxPeriods }, (_, i) => i + 1);

/** 행사 → 날짜별 시간표 변경 칸 (수업이 있던 칸만). base = 기초시간표 + 쉬는 날 등 */
export function eventChanges(data: SchoolData, events: SchoolEvent[]): CellChange[] {
  const grid = new TimetableGrid(data);
  const out: CellChange[] = [];
  // 같은 칸에 행사가 여럿 겹치면 먼저 등록한 행사만 반영한다 (결손·보결이 두 번 세어지지 않게)
  const taken = new Set<string>();
  for (const ev of events) {
    for (const date of ev.dates) {
      for (const classId of ev.classIds) {
        const homeroom = data.classes.find((c) => c.id === classId)?.homeroomTeacherId ?? null;
        for (const period of periodsOf(data, ev)) {
          const before = grid.cell(date, classId, period);
          if (!before) continue; // 그 시간 원래 수업이 없으면 바꿀 것도 없다
          const key = makeupKey(date, classId, period);
          if (taken.has(key)) continue;
          taken.add(key);
          out.push({
            date,
            classId,
            period,
            before,
            after: { subject: ev.name, teacherId: homeroom, event: { eventId: ev.id, name: ev.name } },
          });
        }
      }
    }
  }
  return out;
}

/** 전담 결손 한 칸 */
export interface MakeupItem {
  key: string;
  eventId: string;
  eventName: string;
  teacherId: string;
  classId: string;
  subject: string;
  date: string;
  period: number;
}

export const makeupKey = (date: string, classId: string, period: number) => `${date}|${classId}|${period}`;

/** 행사 때문에 빠지는 전담·원어민 수업을 모은다 (선생님 → 칸 목록, 날짜·교시 순) */
export function makeupItems(data: SchoolData, events: SchoolEvent[]): Map<string, MakeupItem[]> {
  const typeOf = new Map<string, Teacher["type"]>(data.teachers.map((t) => [t.id, t.type]));
  const byTeacher = new Map<string, MakeupItem[]>();
  for (const ch of eventChanges(data, events)) {
    const tid = ch.before?.teacherId;
    if (!tid) continue;
    const type = typeOf.get(tid);
    if (type !== "specialist" && type !== "native") continue;
    const item: MakeupItem = {
      key: makeupKey(ch.date, ch.classId, ch.period),
      eventId: ch.after.event!.eventId,
      eventName: ch.after.event!.name,
      teacherId: tid,
      classId: ch.classId,
      subject: ch.before!.subject,
      date: ch.date,
      period: ch.period,
    };
    byTeacher.set(tid, [...(byTeacher.get(tid) ?? []), item]);
  }
  for (const list of byTeacher.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period || a.classId.localeCompare(b.classId));
  }
  return byTeacher;
}

export const ESCORT_PREFIX = "escort-";

/** 인솔 지원 교사 → 행사 시간 동안의 '행사 인솔' 결근 (보결 계산용으로만 쓰고 저장하지 않는다) */
export function escortAbsences(events: SchoolEvent[]): Absence[] {
  return events.flatMap((ev) =>
    ev.escortTeacherIds.flatMap((teacherId) =>
      ev.dates.map((date) => ({
        id: `${ESCORT_PREFIX}${ev.id}-${teacherId}-${date}`,
        teacherId,
        date,
        periods: ev.periods,
        reason: "행사 인솔" as const,
        memo: ev.name,
      })),
    ),
  );
}

/** 보결 계산에 행사 인솔을 더한다 */
export function withEscorts(sub: SubstituteData, events: SchoolEvent[], data?: SchoolData): SubstituteData {
  // 기간제 선생님이 맡는 동안 원래 선생님도 보결 후보에서 빠진다 (12/4)
  const virtual = [...escortAbsences(events), ...(data ? coverAbsences(data) : [])];
  return virtual.length ? { ...sub, absences: [...sub.absences, ...virtual] } : sub;
}

/** 자동으로 만든 결근(행사 인솔·기간제 대체)인지. 직접 지우거나 저장하지 않는다 */
export const isVirtualAbsence = (a: { id: string }) => a.id.startsWith(ESCORT_PREFIX) || a.id.startsWith(COVER_PREFIX);

/** 저장 전에 자동으로 만든 결근(행사 인솔·기간제 대체)을 뺀다 */
export function withoutEscorts(sub: SubstituteData): SubstituteData {
  return { ...sub, absences: sub.absences.filter((a) => !isVirtualAbsence(a)) };
}

/**
 * 행사끼리 겹치는 칸: 행사 id → 먼저 등록된 어느 행사와 몇 칸 겹치는지
 * (겹친 칸은 먼저 등록한 행사로 계산된다)
 */
export function eventOverlaps(data: SchoolData, events: SchoolEvent[]): Map<string, { otherName: string; cells: number }[]> {
  const owner = new Map<string, SchoolEvent>();
  const result = new Map<string, { otherName: string; cells: number }[]>();
  for (const ev of events) {
    const counts = new Map<string, number>();
    for (const date of ev.dates) {
      for (const classId of ev.classIds) {
        for (const period of periodsOf(data, ev)) {
          const key = makeupKey(date, classId, period);
          const first = owner.get(key);
          if (first) counts.set(first.id, (counts.get(first.id) ?? 0) + 1);
          else owner.set(key, ev);
        }
      }
    }
    if (counts.size) {
      result.set(
        ev.id,
        [...counts.entries()].map(([id, cells]) => ({ otherName: events.find((e) => e.id === id)?.name ?? "다른 행사", cells })),
      );
    }
  }
  return result;
}

/**
 * 저장하려는 행사가 다른 행사나 확정된 외부강사 회차와 겹치는지 (12/2 사용자: 겹치면 저장하지 않는다)
 * 겹치는 내용을 사람이 읽을 문장으로 돌려준다. 비어 있으면 저장해도 된다.
 * 수업이 실제로 있는 칸만 센다 (그날 6교시가 없는 반 등은 빼고).
 */
export function eventSaveConflicts(
  data: SchoolData,
  candidate: SchoolEvent,
  otherEvents: SchoolEvent[],
  programs: ExternalProgram[],
): string[] {
  const grid = new TimetableGrid(data);
  const cells: string[] = [];
  for (const date of candidate.dates) {
    for (const classId of candidate.classIds) {
      for (const period of periodsOf(data, candidate)) {
        if (grid.cell(date, classId, period)) cells.push(makeupKey(date, classId, period));
      }
    }
  }
  const mine = new Set(cells);
  const messages: string[] = [];

  for (const ev of otherEvents) {
    if (ev.id === candidate.id) continue;
    let n = 0;
    const days = new Set<string>();
    for (const date of ev.dates) {
      for (const classId of ev.classIds) {
        for (const period of periodsOf(data, ev)) {
          if (mine.has(makeupKey(date, classId, period))) {
            n++;
            days.add(date);
          }
        }
      }
    }
    if (n) messages.push(`행사 '${ev.name}'과(와) ${n}칸이 겹칩니다 (${[...days].sort().join(", ")}).`);
  }

  for (const p of programs) {
    const hits = p.sessions.flatMap((s) =>
      s.periods.filter((period) => mine.has(makeupKey(s.date, s.classId, period))).map((period) => `${s.date} ${s.classId} ${period}교시`),
    );
    if (hits.length) {
      messages.push(
        `외부강사 '${p.name}' 확정 회차와 ${hits.length}칸이 겹칩니다 (${hits.slice(0, 3).join(", ")}${hits.length > 3 ? " 외" : ""}). 날짜를 바꾸거나 그 회차를 먼저 옮겨 주세요.`,
      );
    }
  }
  return messages;
}

/** 확정된 외부강사 회차 중 행사와 겹치는 것 */
export function eventConflicts(
  data: SchoolData,
  events: SchoolEvent[],
  programs: ExternalProgram[],
): { program: ExternalProgram; classId: string; date: string; period: number; eventName: string }[] {
  const evCells = new Map(eventChanges(data, events).map((c) => [makeupKey(c.date, c.classId, c.period), c.after.event!.name]));
  const out: ReturnType<typeof eventConflicts> = [];
  for (const p of programs) {
    for (const s of p.sessions) {
      for (const period of s.periods) {
        const name = evCells.get(makeupKey(s.date, s.classId, period));
        if (name) out.push({ program: p, classId: s.classId, date: s.date, period, eventName: name });
      }
    }
  }
  return out;
}
