// 읽어 들인 학급 시간표들을 학교 데이터(교사 명단·학급·기초시간표)로 합친다.
// 교사별 시간표는 따로 받지 않는다. 칸 속 교사 이름으로 교사 명단을 만들면
// 교사별 시간표는 기초시간표에서 바로 뽑을 수 있다 (CLAUDE.md §4).

import type { SchoolClass, SchoolData, Teacher, TimetableCell } from "@/lib/types";
import { homeroomOf } from "./fixSubstitutes";
import type { ParsedClassTimetable } from "./neisPdf";

export const classKey = (p: Pick<ParsedClassTimetable, "grade" | "className">) => `${p.grade}-${p.className}`;

/** 그 반에서 가장 많이 나오는 교사 = 담임 후보 (CLAUDE.md §5-1의 4). 그 주 보결 칸은 빼고 센다 */
export const guessHomeroom = (p: ParsedClassTimetable): string | null => homeroomOf(p);


export interface ImportOptions {
  /** 반(classKey) → 사용자가 확인한 담임 이름 */
  homeroomByClass: Record<string, string | null>;
  /** 교사 이름을 '6-바다 담임', '체육전담A' 같은 별칭으로 바꿔 저장 */
  useAlias: boolean;
  /** 이 컴퓨터가 전에 만든 실명 → 별칭 표 (브라우저에만 보관) */
  rememberedAliases?: Record<string, string>;
}

export interface ImportResult {
  data: SchoolData;
  addedClasses: string[];
  updatedClasses: string[];
  addedTeachers: string[];
  warnings: string[];
  /** 이번에 쓴 실명 → 별칭 표 (별칭을 쓸 때만). 브라우저에 기억해 두고 다음에 넘긴다 */
  aliases: Record<string, string>;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * 이름 → 별칭 표. 같은 사람이면 모든 반에서 같은 별칭이 된다.
 * - remembered: 이 컴퓨터가 전에 만든 별칭 (나눠 올려도 같은 사람은 같은 별칭)
 * - taken: 이미 명단에 있는 이름. 처음 보는 사람에게는 이 이름을 주지 않는다
 *   (다른 사람이 같은 별칭으로 합쳐지는 것을 막는다)
 */
export function buildAliases(
  parsed: ParsedClassTimetable[],
  homeroomByClass: Record<string, string | null>,
  opts: { remembered?: Record<string, string>; taken?: Iterable<string> } = {},
) {
  const alias = new Map<string, string>();
  const used = new Set(opts.taken ?? []);
  for (const p of parsed) {
    const hr = homeroomByClass[classKey(p)];
    if (hr && !alias.has(hr)) {
      alias.set(hr, `${classKey(p)} 담임`);
      used.add(`${classKey(p)} 담임`);
    }
  }
  // 담임이 아닌 교사: 가장 많이 가르치는 교과 + 전담 + A, B, …
  const subjectCount = new Map<string, Map<string, number>>();
  for (const p of parsed) {
    for (const c of p.cells) {
      if (!c.teacherName || alias.has(c.teacherName)) continue;
      const m = subjectCount.get(c.teacherName) ?? new Map<string, number>();
      m.set(c.subject, (m.get(c.subject) ?? 0) + 1);
      subjectCount.set(c.teacherName, m);
    }
  }
  const fresh: [string, Map<string, number>][] = [];
  for (const [name, subjects] of subjectCount) {
    const remembered = opts.remembered?.[name];
    if (remembered) {
      alias.set(name, remembered);
      used.add(remembered);
    } else {
      fresh.push([name, subjects]);
    }
  }
  for (const [name, subjects] of fresh) {
    const main = [...subjects.entries()].sort((a, b) => b[1] - a[1])[0][0];
    let n = 0;
    const make = (i: number) => `${main}전담${LETTERS[i] ?? i + 1}`;
    while (used.has(make(n))) n++;
    alias.set(name, make(n));
    used.add(make(n));
  }
  return alias;
}

export function importTimetables(
  existing: SchoolData,
  parsed: ParsedClassTimetable[],
  options: ImportOptions,
): ImportResult {
  const warnings: string[] = [];
  const aliases = options.useAlias
    ? buildAliases(parsed, options.homeroomByClass, {
        remembered: options.rememberedAliases,
        taken: existing.teachers.map((t) => t.displayName),
      })
    : null;
  const shown = (name: string) => aliases?.get(name) ?? name;

  // 같은 반 PDF를 두 번 올리면 뒤의 것을 쓴다
  const byClass = new Map<string, ParsedClassTimetable>();
  for (const p of parsed) {
    if (byClass.has(classKey(p))) warnings.push(`${classKey(p)}반 PDF가 두 번 있어 나중 것을 썼습니다.`);
    byClass.set(classKey(p), p);
  }

  const homeroomNames = new Set(
    [...byClass.keys()].map((k) => options.homeroomByClass[k]).filter((n): n is string => !!n),
  );

  // 교사 명단: 같은 이름(또는 별칭)이 이미 있으면 그 교사를 쓴다
  const teachers: Teacher[] = existing.teachers.map((t) => ({ ...t }));
  const byName = new Map(teachers.map((t) => [t.displayName, t]));
  let nextId = teachers.length + 1;
  const addedTeachers: string[] = [];
  const teacherIdOf = (realName: string): string => {
    const name = shown(realName);
    let t = byName.get(name);
    if (!t) {
      while (teachers.some((x) => x.id === `t${nextId}`)) nextId++;
      t = {
        id: `t${nextId++}`,
        displayName: name,
        type: homeroomNames.has(realName) ? "homeroom" : "specialist",
        excludeFromSub: false,
      };
      teachers.push(t);
      byName.set(name, t);
      addedTeachers.push(name);
    }
    return t.id;
  };

  const classes: SchoolClass[] = existing.classes.map((c) => ({ ...c }));
  const addedClasses: string[] = [];
  const updatedClasses: string[] = [];
  const newCells: TimetableCell[] = [];
  // 다른 주 수업(alts)은 모든 칸을 읽은 뒤 교사를 찾는다 (없는 이름으로 교사를 새로 만들지 않음)
  const pendingAlts: [TimetableCell, NonNullable<ParsedClassTimetable["cells"][number]["alts"]>][] = [];

  for (const [key, p] of byClass) {
    const hrName = options.homeroomByClass[key] ?? null;
    const hrId = hrName ? teacherIdOf(hrName) : null;
    if (hrId) {
      const hr = teachers.find((t) => t.id === hrId)!;
      if (hr.type === "homeroom" && hr.classId && hr.classId !== key) {
        warnings.push(`${hr.displayName}: ${hr.classId}반과 ${key}반 담임으로 함께 지정되었습니다.`);
      }
      Object.assign(hr, { type: "homeroom", grade: p.grade, classId: key });
    }
    const existingClass = classes.find((c) => c.id === key);
    if (existingClass) {
      existingClass.homeroomTeacherId = hrId;
      updatedClasses.push(key);
    } else {
      classes.push({ id: key, grade: p.grade, name: p.className, homeroomTeacherId: hrId });
      addedClasses.push(key);
    }
    for (const c of p.cells) {
      const cell: TimetableCell = {
        classId: key,
        weekday: c.weekday,
        period: c.period,
        subject: c.subject,
        teacherId: c.teacherName ? teacherIdOf(c.teacherName) : null,
        ...(c.overlap ? { overlap: true } : {}),
      };
      newCells.push(cell);
      if (c.alts?.length) pendingAlts.push([cell, c.alts]);
    }
  }
  for (const [cell, alts] of pendingAlts) {
    cell.alts = alts.map((a) => {
      // 별칭으로 바꾸기를 켰는데 별칭이 없는 이름은 실제 이름을 남기지 않는다
      const name = !a.teacherName ? "" : aliases ? (aliases.get(a.teacherName) ?? "") : a.teacherName;
      return { date: a.date, subject: a.subject, teacherId: name ? (byName.get(name)?.id ?? null) : null, teacherName: name };
    });
  }

  classes.sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name, "ko", { numeric: true }));
  const baseTimetable = [...existing.baseTimetable.filter((c) => !byClass.has(c.classId)), ...newCells];

  return {
    data: { ...existing, teachers, classes, baseTimetable },
    addedClasses,
    updatedClasses,
    addedTeachers,
    warnings,
    aliases: aliases ? Object.fromEntries(aliases) : {},
  };
}
