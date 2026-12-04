"use client";

// 앱 전체가 함께 쓰는 상태: 어디에 저장하는지(store), 누구인지(role), 읽어 온 학교 데이터
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { generateDemoPrograms } from "@/fixtures/demoPrograms";
import { generateDemoSchool, generateDemoSubstitute } from "@/fixtures/demoSchool";
import { nextSchoolDay, todayString } from "@/lib/substitute/rules";
import {
  createDemoStore,
  createSchool as createSchoolFile,
  DownloadStore,
  getRememberedFolder,
  loadSchool,
  pickFolder,
  reopenRememberedFolder,
  saveSchool as saveSchoolFile,
  saveSubstitute as saveSubstituteFile,
  saveGrade as saveGradeFile,
  type DataStore,
  type LoadedSchool,
  type Role,
} from "@/lib/storage";
import type { GradeData, OffDay, School, SchoolData, SubstituteData } from "@/lib/types";

interface Session {
  store: DataStore;
  role: Role | null;
  loaded: LoadedSchool | null;
  loadedAt: Date;
}

interface AppState {
  session: Session | null;
  busy: boolean;
  error: string | null;
  /** 지난번에 연 폴더 이름 (다시 열기 버튼용) */
  rememberedFolder: string | null;
  openDemo(): Promise<void>;
  openFolder(): Promise<void>;
  reopenFolder(): Promise<void>;
  /** allowEmpty: 빈 폴더를 고른 경우도 허용 (새 학교 만들기) */
  openFiles(files: FileList, opts?: { allowEmpty?: boolean }): Promise<void>;
  /** null이면 역할 선택 화면으로 돌아간다 */
  chooseRole(role: Role | null): void;
  createSchool(school: School, calendar?: OffDay[]): Promise<void>;
  /** 학교설정·기초시간표 저장 후 다시 읽는다. 성공하면 true */
  saveSchool(data: SchoolData): Promise<boolean>;
  /** 보결.json 저장 후 다시 읽는다. 성공하면 true */
  saveSub(sub: SubstituteData): Promise<boolean>;
  /** n학년.json 저장 후 다시 읽는다. 성공하면 true */
  saveGrade(grade: number, data: GradeData): Promise<boolean>;
  reload(): Promise<void>;
  close(): void;
  clearError(): void;
}

const AppContext = createContext<AppState | null>(null);

const ROLE_KEY = "timetable-helper:role";

function loadSavedRole(): Role | null {
  try {
    const raw = localStorage.getItem(ROLE_KEY);
    return raw ? (JSON.parse(raw) as Role) : null;
  } catch {
    return null;
  }
}

function saveRole(role: Role | null) {
  try {
    if (role) localStorage.setItem(ROLE_KEY, JSON.stringify(role));
    else localStorage.removeItem(ROLE_KEY);
  } catch {
    // 역할을 기억하지 못해도 다음에 다시 고르면 된다
  }
}

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "알 수 없는 오류가 났습니다.";
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rememberedFolder, setRememberedFolder] = useState<string | null>(null);

  useEffect(() => {
    getRememberedFolder().then((dir) => setRememberedFolder(dir?.name ?? null));
  }, []);

  /** 오류를 화면에 보여주고 busy 표시를 관리한다 */
  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      // 개발자 도구(F12) 콘솔에서 원인을 볼 수 있게 남긴다.
      // error 대신 warn: 오류는 화면 빨간 안내로 이미 보여 주므로, 개발 중 큰 'Console Error' 창이 뜨지 않게 한다
      console.warn("[시간표 도우미]", e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(async (store: DataStore, role: Role | null) => {
    const loaded = await loadSchool(store);
    setSession({ store, role, loaded, loadedAt: new Date() });
  }, []);

  const value = useMemo<AppState>(
    () => ({
      session,
      busy,
      error,
      rememberedFolder,
      openDemo: () =>
        run(async () =>
          // 결근 예시는 오늘(주말이면 다음 월요일) 날짜로 넣는다
          {
            const school = generateDemoSchool();
            const day = nextSchoolDay(todayString());
            return start(await createDemoStore(school, generateDemoSubstitute(day), generateDemoPrograms(school, day)), null);
          },
        ),
      openFolder: () =>
        run(async () => {
          const store = await pickFolder();
          setRememberedFolder(store.label);
          await start(store, loadSavedRole());
        }),
      reopenFolder: () =>
        run(async () => {
          const store = await reopenRememberedFolder();
          if (!store) throw new Error("폴더 사용 권한을 받지 못했습니다. '학교 데이터 폴더 열기'로 다시 골라 주세요.");
          await start(store, loadSavedRole());
        }),
      openFiles: (files, opts) =>
        run(async () => {
          const store = await DownloadStore.fromFiles(Array.from(files));
          if (store.fileNames.length === 0 && !opts?.allowEmpty) throw new Error("JSON 데이터 파일을 골라 주세요.");
          await start(store, loadSavedRole());
        }),
      chooseRole: (role) => {
        setSession((s) => {
          if (s && s.store.kind !== "memory") saveRole(role);
          return s ? { ...s, role } : s;
        });
      },
      createSchool: (school, calendar) =>
        run(async () => {
          if (!session?.role) return;
          await createSchoolFile(session.store, session.role, school, calendar);
          await start(session.store, session.role);
        }),
      saveSchool: async (data) => {
        let ok = false;
        await run(async () => {
          if (!session?.role) return;
          await saveSchoolFile(session.store, session.role, data);
          await start(session.store, session.role);
          ok = true;
        });
        return ok;
      },
      saveSub: async (sub) => {
        let ok = false;
        await run(async () => {
          if (!session?.role) return;
          await saveSubstituteFile(session.store, session.role, sub);
          await start(session.store, session.role);
          ok = true;
        });
        return ok;
      },
      saveGrade: async (grade, gradeData) => {
        let ok = false;
        await run(async () => {
          if (!session?.role) return;
          await saveGradeFile(session.store, session.role, grade, gradeData);
          await start(session.store, session.role);
          ok = true;
        });
        return ok;
      },
      reload: () =>
        run(async () => {
          if (session) await start(session.store, session.role);
        }),
      close: () => {
        setSession(null);
        setError(null);
      },
      clearError: () => setError(null),
    }),
    [session, busy, error, rememberedFolder, run, start],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("AppProvider 안에서만 쓸 수 있습니다");
  return ctx;
}
