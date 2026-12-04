"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { IntroPages, introSeen, markIntroSeen } from "@/app/_components/AppIntro";
import { SetupWizard } from "@/app/_components/SetupWizard";
import { CreateSchoolForm } from "@/app/_components/CreateSchoolForm";
import { RolePicker } from "@/app/_components/RolePicker";
import { MainTabs } from "@/app/_components/MainTabs";
import { StartScreen } from "@/app/_components/StartScreen";
import { FontSizeButton, HelpButton, OPEN_SETUP_EVENT } from "@/app/_components/HeaderTools";
import { roleLabel, type Role } from "@/lib/storage";

/** 화면 아래에 보이는 버전. 고친 코드가 브라우저에 들어갔는지 확인할 때 쓴다 */
const APP_VERSION = "12.04-k (하루 최대 보결: 어쩔 수 없을 때만 넘기기)";

const STORE_LABELS = { folder: "학교 폴더", download: "불러온 파일", memory: "체험 모드" } as const;

export default function Home() {
  const { session, error, clearError, reload, close, chooseRole, busy } = useApp();

  return (
    <main className={`mx-auto space-y-6 p-4 sm:p-8 ${session?.loaded && session.role ? "max-w-6xl" : "max-w-3xl"}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">📅 보결·외부강사 시간표 도우미</h1>
          <p className="mt-1 text-sm text-gray-600">
            모든 데이터는 학교 데이터 폴더에만 저장되며, 외부 서버로 보내지 않습니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {session?.loaded && session.role && <HelpButton />}
          <FontSizeButton />
          {session && (
            <>
              <span className="rounded-full bg-gray-100 px-3 py-1.5">
                {STORE_LABELS[session.store.kind]}
                {session.store.kind === "folder" && `: ${session.store.label}`}
              </span>
              {session.role && (
                <button
                  data-tour="role"
                  onClick={() => chooseRole(null)}
                  className="rounded-full bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700"
                  title="역할 바꾸기"
                >
                  👤 {roleLabel(session.role)} (바꾸기)
                </button>
              )}
              {session.store.kind !== "memory" && (
                <button
                  data-tour="reload"
                  onClick={reload}
                  disabled={busy}
                  className="rounded-full border-2 border-gray-300 bg-white px-3 py-1.5 font-medium hover:bg-gray-50 disabled:opacity-50"
                  title="다른 선생님이 저장한 내용을 다시 읽어 옵니다"
                >
                  🔄 다시 읽기 ({session.loadedAt.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })})
                </button>
              )}
              <button onClick={close} className="rounded-full border-2 border-gray-300 bg-white px-3 py-1.5 font-medium hover:bg-gray-50">
                닫기
              </button>
            </>
          )}
        </div>
      </header>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <span>{error}</span>
          <button onClick={clearError} className="shrink-0 underline">
            닫기
          </button>
        </div>
      )}

      {session?.store.kind === "download" && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          지금은 <b>파일 불러오기 방식</b>입니다. 저장하면 파일이 &lsquo;다운로드&rsquo; 폴더로 내려받아집니다. 내려받은
          파일을 학교 데이터 폴더로 옮겨 같은 이름의 파일을 덮어써 주세요.
        </p>
      )}

      {!session ? (
        <StartScreen />
      ) : !session.role ? (
        <RolePicker />
      ) : (
        <Workspace key={`${session.store.kind}-${session.store.label}-${roleKeyOf(session.role)}`} />
      )}

      <footer className="pt-4 text-right text-xs text-gray-400">버전 {APP_VERSION}</footer>
    </main>
  );
}

const roleKeyOf = (role: Role) => (role.kind === "grade" ? `grade${role.grade}` : role.kind);

/**
 * 역할을 고른 뒤 화면 (12/3): 처음이면 한 쪽씩 넘기는 화면부터
 * - 교감 + 아직 준비 안 된 학교 → 처음 설정(소개 → 학교 → 시간표 → 명단 → 보결 규칙 → 완료)
 * - 그 밖에 처음 들어온 역할 → 소개 3쪽 (체험 모드는 새로고침마다)
 */
function Workspace() {
  const { session } = useApp();
  const role = session!.role!;
  const loaded = session!.loaded;
  const demo = session!.store.kind === "memory";
  const key = roleKeyOf(role);
  const [mode, setMode] = useState<"setup" | "intro" | "main">(() => {
    const notReady = !loaded || loaded.data.baseTimetable.length === 0 || !loaded.data.subRules;
    if (role.kind === "admin" && !demo && notReady) return "setup";
    if (!loaded) return "main";
    return introSeen(key, demo) ? "main" : "intro";
  });
  const [manual, setManual] = useState(false);
  // [⚙️ 설정]의 '처음 설정 화면 다시 보기' (교감은 처음 설정, 다른 역할은 소개)
  useEffect(() => {
    const open = () => {
      setManual(true);
      setMode(role.kind === "admin" ? "setup" : "intro");
      window.scrollTo({ top: 0 });
    };
    window.addEventListener(OPEN_SETUP_EVENT, open);
    return () => window.removeEventListener(OPEN_SETUP_EVENT, open);
  }, [role.kind]);
  const finish = () => {
    markIntroSeen(key, demo);
    setMode("main");
    window.scrollTo({ top: 0 });
  };
  if (mode === "setup") return <SetupWizard onDone={finish} startAtBeginning={manual} />;
  if (mode === "intro") return <IntroPages role={role} onDone={finish} />;
  return loaded ? <MainTabs /> : <CreateSchoolForm />;
}
