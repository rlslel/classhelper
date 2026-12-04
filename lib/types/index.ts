// 공통 데이터 타입 (CLAUDE.md §4 참고)

/** 요일: 1=월 … 5=금 */
export type Weekday = 1 | 2 | 3 | 4 | 5;

export const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5];
export const WEEKDAY_LABELS: Record<Weekday, string> = {
  1: "월",
  2: "화",
  3: "수",
  4: "목",
  5: "금",
};

/** 학교 정보 (학교설정.json) */
export interface School {
  name: string;
  /** 예: 2026 */
  schoolYear: number;
  /** 1 또는 2 */
  semester: 1 | 2;
  /** 하루 최대 교시 (시간표 표의 행 수) */
  maxPeriods: number;
  /** 나이스 학교 코드 (학교 검색으로 고르면 채워진다. 학사일정 불러오기에 쓴다) */
  neis?: { officeCode: string; schoolCode: string };
  /** 우리 학교 나이스 인증키 (프로그램에 넣어 둔 키가 안 될 때만) */
  neisKey?: string;
}

/** 학교 전체가 수업하지 않는 날 (학사일정) */
export interface OffDay {
  /** "2026-12-25" */
  date: string;
  /** 예: "성탄절", "겨울방학", "개교기념일" */
  name: string;
  /** neis = 나이스에서 불러옴 / manual = 직접 넣음 */
  source: "neis" | "manual";
}

/**
 * 교사 유형
 * - homeroom: 담임
 * - specialist: 교과전담
 * - native: 원어민
 * - nonHomeroom: 비교과(보건·사서·상담 등). 보건 수업처럼 수업이 있으면 그 시간은 전담 시간(담임 없어도 됨)
 * - admin: 교감 (12/4 전에는 교장·교감을 함께 뜻했다)
 * - principal: 교장 (12/4 사용자: 교감은 보결에 들어가도 교장은 안 하는 학교가 있어 나눔)
 */
export type TeacherType = "homeroom" | "specialist" | "native" | "nonHomeroom" | "admin" | "principal";

export interface Teacher {
  id: string;
  /** 화면에 보이는 이름 또는 별칭 (예: "6-3 담임", "체육전담A") */
  displayName: string;
  type: TeacherType;
  /** 담임이면 맡은 학년 */
  grade?: number;
  /** 담임이면 맡은 반 id */
  classId?: string;
  /** 보결 대상에서 뺄지 */
  excludeFromSub: boolean;
  /** 교감이 넣은 실제 주당 시수 (시수 확인용, 12/4) */
  expectedHours?: number;
}

export interface SchoolClass {
  /** 예: "6-3", "6-바다" */
  id: string;
  grade: number;
  /** 반 이름. 숫자가 아닐 수 있다 (예: "바다") */
  name: string;
  homeroomTeacherId: string | null;
}

/** 기본 시간표의 한 칸 */
export interface TimetableCell {
  classId: string;
  weekday: Weekday;
  period: number;
  subject: string;
  teacherId: string | null;
  /** 나이스 PDF에서 과목명 앞에 '*'가 붙은 칸 (다른 반과 교사 겹침) */
  overlap?: boolean;
  /** 날짜별 시간표에서 행사로 바뀐 칸 */
  event?: { eventId: string; name: string };
  /** 2주 이상 비교했을 때 다른 주에 있던 수업 (주마다 달랐던 칸, 12/4). subject "" = 그 주엔 빈 칸 */
  alts?: { date: string; subject: string; teacherId: string | null; teacherName: string }[];
}

/** 학교 데이터 묶음 (체험 모드와 파일 저장의 기본 단위) */
export interface SchoolData {
  school: School;
  teachers: Teacher[];
  classes: SchoolClass[];
  baseTimetable: TimetableCell[];
  /** 보결 규칙 (없으면 기본값) */
  subRules?: SubRules;
  /** 학사일정: 학교 전체가 쉬는 날 (외부강사 배정·보결에서 뺀다) */
  calendar?: OffDay[];
  /** 기간제 선생님: 긴 병가·휴직 동안 원래 선생님의 수업을 통째로 맡는다 (12/4) */
  covers?: LongCover[];
}

/**
 * 기간제(대체) 선생님 등록 (12/4 사용자)
 * 기간 동안 원래 선생님의 시간표 칸이 모두 기간제 선생님으로 바뀌고(보결 필요 없음),
 * 원래 선생님은 그 기간 보결 후보에서 빠진다 (가상 결근 "기간제 대체")
 */
export interface LongCover {
  id: string;
  /** 쉬는(원래) 선생님 */
  teacherId: string;
  /** 대신 맡는 기간제 선생님 (교사 명단에 있는 교사) */
  coverTeacherId: string;
  /** "2026-12-01" ~ "2027-02-28" (둘 다 포함) */
  from: string;
  to: string;
  memo?: string;
}

// ---- 보결 (CLAUDE.md §6) ----

export const ABSENCE_REASONS = ["병가", "연가", "출장", "연수", "공가", "기타"] as const;
/**
 * "행사 인솔" 은 학년 행사의 인솔 지원 교사로부터, "기간제 대체" 는 기간제 선생님 등록(SchoolData.covers)으로부터
 * 자동으로 만들어진다 (직접 입력하지 않음, 보결.json 에 저장하지 않음)
 */
export type AbsenceReason = (typeof ABSENCE_REASONS)[number] | "행사 인솔" | "기간제 대체";

/** 결근·출장 등 */
export interface Absence {
  id: string;
  teacherId: string;
  /** "2026-11-27" */
  date: string;
  /** 빠지는 교시. 비어 있으면 하루 전체 */
  periods: number[];
  reason: AbsenceReason;
  memo?: string;
  /** 기간으로 넣은 결근(예: 일주일 휴가)은 날마다 한 줄씩 생기고 같은 groupId 로 묶인다 (12/4) */
  groupId?: string;
}

/** 확정된 보결 배정 */
export interface SubAssignment {
  id: string;
  date: string;
  period: number;
  classId: string;
  subject: string;
  absentTeacherId: string;
  subTeacherId: string;
  /** 나이스 학급시간표에 옮겨 적었는지 (교감 체크, 12/4) */
  neisDone?: boolean;
}

/** 배정할 때 순번이 앞섰지만 수업이 있어 건너뛴 교사 (건너뛴 사람 우선 배정에 쓴다) */
export interface SubSkip {
  date: string;
  period: number;
  teacherId: string;
  assignmentId: string;
}

/** 보결.json 의 내용 */
export interface SubstituteData {
  absences: Absence[];
  assignments: SubAssignment[];
  skips: SubSkip[];
}

/**
 * 보결 순번 정렬 기준
 * - fewestSubs: 누적 보결 횟수가 적은 순
 * - fixedOrder: 학교가 정한 고정 순번
 * - fewestWeeklyHours: 주당 수업 시수가 적은 순
 * - sameGradeFirst: 결근 교사와 같은 학년 우선
 */
export type SortCriterion = "fewestSubs" | "fixedOrder" | "fewestWeeklyHours" | "sameGradeFirst";

export const SORT_CRITERION_LABELS: Record<SortCriterion, string> = {
  fewestSubs: "누적 보결 횟수가 적은 순",
  fixedOrder: "고정 순번",
  fewestWeeklyHours: "주당 수업 시수가 적은 순",
  sameGradeFirst: "같은 학년 우선",
};

/** 보결 규칙. 학교마다 다르므로 모두 설정값이다 (실제 규정은 §9 미정) */
export interface SubRules {
  /** 위에서부터 우선 적용 */
  order: SortCriterion[];
  /** 수업이 있어 건너뛴 교사: priority = 다음 보결 때 우선 / pass = 그냥 다음 순번 */
  skipHandling: "priority" | "pass";
  /** 이 유형의 교사는 순번에서 뺀다 */
  excludeTypes: TeacherType[];
  /** 이 유형의 교사는 맨 뒤로 보내고, 다른 교사가 모두 안 될 때만 추천한다 (예: 보건·사서·상담) */
  lastResortTypes: TeacherType[];
  /** 하루에 이 횟수 이상 맡은 교사는 그날 더 배정하지 않는다. 0이면 제한 없음 */
  maxPerDay: number;
  /**
   * 하루 최대를 넘을 때 (12/4 사용자: "어쩔 수 없는 경우를 제외하면 최대 2차시")
   * soft = 맨 뒤로 보내고 다른 교사가 모두 안 될 때만 추천 (처음 값, 없으면 soft)
   * hard = 아예 추천하지 않음 (예전 방식)
   */
  dayLimitMode?: "soft" | "hard";
  /**
   * 한 달(같은 연·월)에 이 횟수 이상 맡은 교사는 그달 더 배정하지 않는다. 0이면 제한 없음.
   * 보결수업수당 월 한도에 맞추는 용도. 한도는 교육청·학교 규정마다 달라 학교가 정한다 (§9 미정)
   */
  maxPerMonth: number;
  /** 누적 횟수를 이 날짜부터 센다 ("2026-08-17" 같은 학기·학년도 시작일) */
  countFrom: string;
  /** 고정 순번 (교사 id 순서) */
  fixedOrder: string[];
}

// ---- 외부강사 (CLAUDE.md §7) ----

/** 시간표 한 칸의 내용 (날짜별 변경 후 모습) */
export interface LessonCell {
  subject: string;
  /** 외부강사 수업이면 null */
  teacherId: string | null;
  /** 외부강사 수업이면 프로그램 정보 */
  external?: { programId: string; instructor: string };
  /** 행사(현장체험학습 등)로 바뀐 칸 */
  event?: { eventId: string; name: string };
}

/** 날짜별 시간표 변경 한 칸 (before → after) */
export interface CellChange {
  date: string;
  classId: string;
  period: number;
  before: LessonCell | null;
  after: LessonCell;
}

/** 전담·원어민 수업을 옮겨 자리를 만든 경우 → 그 선생님께 보낼 변경 요청 */
export interface SpecialistRequest {
  teacherId: string;
  subject: string;
  /** swapWithClass: 다른 반 수업과 시간 맞바꿈 / moveToFree: 비어 있는 시간으로 옮김 */
  kind: "swapWithClass" | "moveToFree";
  /** 원래 수업 (외부강사가 들어갈 자리) */
  from: { classId: string; date: string; period: number };
  /** 옮겨 갈 자리 */
  to: { date: string; period: number };
  /** swapWithClass 일 때 맞바꾸는 상대 반 */
  otherClassId?: string;
}

/** 배정된 외부강사 회차 */
export interface ExternalSession {
  id: string;
  programId: string;
  classId: string;
  date: string;
  /** 블록 수업이면 [3, 4] 처럼 여러 교시 */
  periods: number[];
  /** 이 회차 때문에 바뀌는 칸 (외부강사 칸 + 전담 옮김 칸) */
  changes: CellChange[];
  requests: SpecialistRequest[];
}

/**
 * 진행 패턴
 * - weekly: 정기형 (반마다 주 1회)
 * - asap: 단발형 (가능한 빨리)
 * - rotation: 분할 순환형 (반마다 주 1회 + 하루 최대 k반)
 */
export type ProgramPattern = "weekly" | "asap" | "rotation";

export const PATTERN_LABELS: Record<ProgramPattern, string> = {
  weekly: "정기형 (반마다 주 1회)",
  asap: "단발형 (가능한 빨리)",
  rotation: "분할 순환형 (하루 최대 k반, 반마다 주 1회)",
};

export interface ExternalProgram {
  id: string;
  grade: number;
  name: string;
  /** 강사 별칭 (같은 별칭이면 같은 사람으로 보고 시간이 겹치지 않게 한다) */
  instructor: string;
  classIds: string[];
  /** 반마다 차시 수 */
  hoursPerClass: number;
  /** 1 = 1차시씩, 2 = 2차시 연속 */
  blockSize: 1 | 2;
  /** 강사가 올 수 있는 요일·교시 */
  slots: { weekday: Weekday; period: number }[];
  startDate: string;
  endDate: string;
  /** 방학·공휴일·행사일 등 빼는 날짜 */
  excludeDates: string[];
  pattern: ProgramPattern;
  /** rotation 일 때 하루 최대 반 수 */
  perDay: number;
  /** 확정된 회차 (비어 있으면 아직 배정 전) */
  sessions: ExternalSession[];
}

/** 학년 행사 (현장체험학습·축제 등) */
export interface SchoolEvent {
  id: string;
  grade: number;
  name: string;
  /** 행사 날짜 (여러 날이면 여러 개) */
  dates: string[];
  /** 빠지는 교시. 비어 있으면 하루 전체 */
  periods: number[];
  classIds: string[];
  /** 인솔 지원 교사 (전담 등). 행사 시간 동안 보결 불가, 원래 수업은 보결 필요 */
  escortTeacherIds: string[];
}

/** 전담 결손 한 칸의 처리 상태 (학년부장이 적음) */
export interface MakeupNote {
  done: boolean;
  memo: string;
}

/** n학년.json 의 내용 */
export interface GradeData {
  programs: ExternalProgram[];
  events?: SchoolEvent[];
  /** 전담 결손 처리 상태. 키 = "날짜|반|교시" */
  makeup?: Record<string, MakeupNote>;
}
