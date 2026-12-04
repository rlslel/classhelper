// 학교 데이터 폴더 안의 파일 이름, 역할, 저장 권한 규칙 (CLAUDE.md §2)

export const FILES = {
  settings: "학교설정.json",
  baseTimetable: "기초시간표.json",
  substitute: "보결.json",
  grade: (grade: number) => `${grade}학년.json`,
} as const;

export const GRADES = [1, 2, 3, 4, 5, 6] as const;

/** 모든 데이터 파일 이름 (다시 읽기에 쓴다) */
export const ALL_FILE_NAMES: string[] = [
  FILES.settings,
  FILES.baseTimetable,
  FILES.substitute,
  ...GRADES.map((g) => FILES.grade(g)),
];

/** 프로그램을 쓰는 사람의 역할. 역할마다 저장할 수 있는 파일이 다르다. */
export type Role =
  | { kind: "admin" }
  | { kind: "grade"; grade: number }
  | { kind: "viewer" };

export function roleLabel(role: Role): string {
  switch (role.kind) {
    case "admin":
      return "교감";
    case "grade":
      return `${role.grade}학년 부장`;
    case "viewer":
      return "열람";
  }
}

/** 이 역할이 저장할 수 있는 파일 목록 */
export function writableFiles(role: Role): string[] {
  switch (role.kind) {
    case "admin":
      return [FILES.settings, FILES.baseTimetable, FILES.substitute];
    case "grade":
      return [FILES.grade(role.grade)];
    case "viewer":
      return [];
  }
}

export function canWrite(role: Role, fileName: string): boolean {
  return writableFiles(role).includes(fileName);
}

// ---- 파일 겉봉투 ----
// 모든 파일은 아래 모양으로 저장한다. 다른 프로그램의 JSON을 잘못 읽는 일을 막고,
// 누가 언제 저장했는지 남긴다.

export const APP_ID = "timetable-helper";
export const FORMAT_VERSION = 1;

export interface FileEnvelope<T> {
  app: typeof APP_ID;
  version: number;
  file: string;
  savedAt: string;
  savedBy: string;
  data: T;
}

export function wrapEnvelope<T>(fileName: string, role: Role, data: T, now = new Date()): FileEnvelope<T> {
  return {
    app: APP_ID,
    version: FORMAT_VERSION,
    file: fileName,
    savedAt: now.toISOString(),
    savedBy: roleLabel(role),
    data,
  };
}

/** 읽은 JSON이 이 프로그램의 파일인지 확인하고 겉봉투를 벗긴다. */
export function unwrapEnvelope<T>(raw: unknown, fileName: string): FileEnvelope<T> {
  if (!raw || typeof raw !== "object") {
    throw new Error(`${fileName}: 이 프로그램의 데이터 파일이 아닙니다.`);
  }
  const env = raw as Partial<FileEnvelope<T>>;
  if (env.app !== APP_ID || !("data" in env)) {
    throw new Error(`${fileName}: 이 프로그램의 데이터 파일이 아닙니다.`);
  }
  if (typeof env.version !== "number" || env.version > FORMAT_VERSION) {
    throw new Error(`${fileName}: 더 새로운 버전의 프로그램에서 저장한 파일입니다. 프로그램을 새로고침해 주세요.`);
  }
  return env as FileEnvelope<T>;
}
