// 학교 데이터 읽기·저장 (파일 ↔ SchoolData)

import { EMPTY_SUBSTITUTE } from "@/lib/substitute/rules";
import { eventChanges } from "@/lib/scheduler/events";
import { changesOf } from "@/lib/scheduler/externalAssign";
import type { CellChange, GradeData, OffDay, School, SchoolEvent, SchoolClass, SchoolData, SubRules, SubstituteData, Teacher, TimetableCell } from "@/lib/types";
import { GRADES } from "./files";
import { canWrite, FILES, roleLabel, unwrapEnvelope, wrapEnvelope, type FileEnvelope, type Role } from "./files";
import { MemoryStore } from "./memoryStore";
import type { DataStore } from "./types";

/** 학교설정.json 의 data */
export interface SettingsFileData {
  school: School;
  teachers: Teacher[];
  classes: SchoolClass[];
  subRules?: SubRules;
  calendar?: OffDay[];
}

/** 기초시간표.json 의 data */
export interface BaseTimetableFileData {
  cells: TimetableCell[];
}

/** 겉봉투를 벗겨 읽는다. 파일이 없으면 null */
export async function readFile<T>(store: DataStore, fileName: string): Promise<FileEnvelope<T> | null> {
  const raw = await store.read(fileName);
  return raw === null ? null : unwrapEnvelope<T>(raw, fileName);
}

/** 역할에 맞는 파일인지 확인하고 겉봉투를 씌워 저장한다 */
export async function writeFile<T>(store: DataStore, role: Role, fileName: string, data: T): Promise<void> {
  if (!canWrite(role, fileName)) {
    throw new Error(`'${roleLabel(role)}' 역할은 ${fileName}을(를) 저장할 수 없습니다.`);
  }
  await store.write(fileName, wrapEnvelope(fileName, role, data));
}

export interface LoadedSchool {
  data: SchoolData;
  /** 파일별 마지막 저장 정보 (화면 표시용) */
  savedInfo: Record<string, { savedAt: string; savedBy: string }>;
  /** 보결.json (없으면 빈 값) */
  sub: SubstituteData;
  /** 1~6학년.json (없으면 빈 값) */
  grades: Record<number, GradeData>;
  /** 모든 학년의 확정된 외부강사 회차 + 행사가 만든 날짜별 시간표 변경 (행사가 나중 = 우선) */
  changes: CellChange[];
  /** 모든 학년 행사 */
  events: SchoolEvent[];
  /** 행사만의 변경 (외부강사 자동 배정이 피해야 하는 칸) */
  eventChanges: CellChange[];
}

/** 학교 데이터를 읽는다. 학교설정.json이 없으면(새 폴더) null */
export async function loadSchool(store: DataStore): Promise<LoadedSchool | null> {
  const settings = await readFile<SettingsFileData>(store, FILES.settings);
  if (!settings) return null;
  const timetable = await readFile<BaseTimetableFileData>(store, FILES.baseTimetable);
  const sub = await readFile<SubstituteData>(store, FILES.substitute);
  const grades: Record<number, GradeData> = {};
  const gradeEnvs = [];
  for (const g of GRADES) {
    const env = await readFile<GradeData>(store, FILES.grade(g));
    grades[g] = env?.data ?? { programs: [] };
    if (env) gradeEnvs.push(env);
  }

  const savedInfo: LoadedSchool["savedInfo"] = {};
  for (const env of [settings, timetable, sub, ...gradeEnvs]) {
    if (env) savedInfo[env.file] = { savedAt: env.savedAt, savedBy: env.savedBy };
  }
  const data: SchoolData = { ...settings.data, baseTimetable: timetable?.data.cells ?? [] };
  const events = Object.values(grades).flatMap((g) => g.events ?? []);
  const evChanges = eventChanges(data, events);
  return {
    data,
    savedInfo,
    sub: sub?.data ?? EMPTY_SUBSTITUTE,
    grades,
    changes: [...changesOf(Object.values(grades).flatMap((g) => g.programs)), ...evChanges],
    events,
    eventChanges: evChanges,
  };
}

/** 빈 폴더에 새 학교를 만든다 (교감만) */
export async function createSchool(store: DataStore, role: Role, school: School, calendar: OffDay[] = []): Promise<void> {
  await writeFile<SettingsFileData>(store, role, FILES.settings, { school, teachers: [], classes: [], calendar });
  await writeFile<BaseTimetableFileData>(store, role, FILES.baseTimetable, { cells: [] });
}

/** 체험 모드 저장소: 가상 학교 데이터를 미리 넣어 둔다 */
export async function createDemoStore(
  data: SchoolData,
  sub?: SubstituteData,
  grades: Record<number, GradeData> = {},
): Promise<MemoryStore> {
  const store = new MemoryStore();
  const admin: Role = { kind: "admin" };
  const { baseTimetable, ...settings } = data;
  await writeFile<SettingsFileData>(store, admin, FILES.settings, settings);
  await writeFile<BaseTimetableFileData>(store, admin, FILES.baseTimetable, { cells: baseTimetable });
  if (sub) await writeFile<SubstituteData>(store, admin, FILES.substitute, sub);
  for (const [g, gd] of Object.entries(grades)) {
    await writeFile<GradeData>(store, { kind: "grade", grade: Number(g) }, FILES.grade(Number(g)), gd);
  }
  return store;
}

/** 학교설정·기초시간표를 저장한다 (교감만) */
export async function saveSchool(store: DataStore, role: Role, data: SchoolData): Promise<void> {
  const { baseTimetable, ...settings } = data;
  await writeFile<SettingsFileData>(store, role, FILES.settings, settings);
  await writeFile<BaseTimetableFileData>(store, role, FILES.baseTimetable, { cells: baseTimetable });
}

/** 보결.json 을 저장한다 (교감만) */
export async function saveSubstitute(store: DataStore, role: Role, sub: SubstituteData): Promise<void> {
  await writeFile<SubstituteData>(store, role, FILES.substitute, sub);
}

/** n학년.json 을 저장한다 (그 학년 부장만) */
export async function saveGrade(store: DataStore, role: Role, grade: number, data: GradeData): Promise<void> {
  await writeFile<GradeData>(store, role, FILES.grade(grade), data);
}
