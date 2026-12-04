"use client";

// 학교를 연 뒤의 화면 (CLAUDE.md §2)
// 12/3: B안 '오늘 요약 홈형' — 교감·열람은 [🏠 홈]부터, 학년부장은 자기 학년부터.
// 위쪽 메뉴 막대(학년은 [🏫 학년별 ▾] 펼침 메뉴), 화면마다 '이 화면에서 하는 일', [❓ 사용법]은 지금 화면을 설명
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { CalendarTab } from "@/app/_components/CalendarTab";
import { GradeTab } from "@/app/_components/GradeTab";
import { OPEN_TOUR_EVENT } from "@/app/_components/HeaderTools";
import { HomeTab } from "@/app/_components/HomeTab";
import { SettingsTab } from "@/app/_components/SettingsTab";
import { SubstituteTab } from "@/app/_components/SubstituteTab";
import { shouldAutoShowTour, Tour, type TourStep } from "@/app/_components/Tour";
import type { Role } from "@/lib/storage";

type TabId = "home" | "sub" | `grade-${number}` | "calendar" | "settings";
type TabKind = "home" | "sub" | "grade" | "calendar" | "settings";
const GRADES = [1, 2, 3, 4, 5, 6];
const TAB_KEY = "timetable-helper:tab";

const kindOf = (tab: TabId): TabKind => (tab.startsWith("grade-") ? "grade" : (tab as TabKind));

/** 메뉴 막대에 바로 보이는 항목 (학년은 따로 펼침 메뉴) */
function mainItems(role: Role | null): { id: TabId; label: string }[] {
  if (role?.kind === "grade") {
    return [
      { id: `grade-${role.grade}`, label: `⭐ ${role.grade}학년 (우리 학년)` },
      { id: "calendar", label: "📆 전체 일정" },
      { id: "sub", label: "🙋 보결 현황" },
    ];
  }
  return [
    { id: "home", label: "🏠 홈" },
    { id: "sub", label: "🙋 보결" },
    { id: "calendar", label: "📆 전체 일정" },
  ];
}

/** 화면마다 맨 위에 보이는 '이 화면에서 하는 일' (홈은 화면 자체가 안내라 없음) */
const HELP: Record<Exclude<TabKind, "home">, string[]> = {
  sub: ["날짜를 고르고", "결근한 선생님을 넣으면", "보결이 필요한 수업이 나옵니다", "⭐추천 선생님 이름을 누르면 끝!"],
  grade: ["외부강사 프로그램을 넣고", "⚡ 자동 배정을 누르면", "추천 안 중 하나를 골라", "[이 안으로 확정]"],
  calendar: ["달력에서 날짜를 누르면", "그날 외부강사·행사를 자세히 봅니다"],
  settings: ["나이스 기초시간표 PDF를 올리고", "학사일정(쉬는 날)을 확인하고", "보결 규칙과 교사 명단을 정합니다"],
};
/** 보기만 하는 역할에게 보이는 안내 (12/3: 학년부장의 [보결 현황]에 '결근 넣기'가 나오던 것 고침) */
const HELP_READONLY: Partial<Record<Exclude<TabKind, "home">, string[]>> = {
  sub: ["날짜를 고르면", "그날 결근과 보결 배정을 볼 수 있습니다 (입력은 교감 선생님)"],
  grade: ["이 학년의 주간 시간표와", "외부강사·행사 일정을 볼 수 있습니다 (입력은 그 학년 부장님)"],
};

function HelpBar({ kind, readOnly }: { kind: Exclude<TabKind, "home">; readOnly: boolean }) {
  const steps = (readOnly && HELP_READONLY[kind]) || HELP[kind];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-50 px-4 py-3 text-base print:hidden" data-tour="helpbar">
      <b className="text-blue-900">이 화면에서 하는 일:</b>
      {steps.map((s, i) => (
        <span key={i} className="flex items-center gap-2">
          <span className="rounded-full bg-blue-600 px-2 py-0.5 text-sm font-bold text-white">{i + 1}</span>
          <span className="text-blue-900">{s}</span>
          {i < steps.length - 1 && <span className="text-blue-400">→</span>}
        </span>
      ))}
    </div>
  );
}

// ---- 사용법 안내(튜토리얼) 단계: 화면별로 묶고, 화면에 없는 단계는 Tour 가 건너뜀 ----
// 줄바꿈 \n, 점 목록 "• ", 예시 "예:"

const COMMON: TourStep[] = [
  {
    target: "reload",
    title: "다른 선생님이 저장한 내용 보기",
    body: "다른 선생님이 저장하면 내 화면에는 바로 보이지 않습니다.\n• [🔄 다시 읽기]를 눌러 최신 내용을 가져오세요.\n• 괄호 안 시각은 마지막으로 읽은 때입니다.",
  },
  {
    target: "role",
    title: "역할 바꾸기",
    body: "다른 역할로 보려면 여기를 누르세요.\n• 역할마다 저장할 수 있는 내용이 다릅니다.",
  },
  {
    target: "help",
    title: "사용법 다시 보기",
    body: "이 안내는 언제든 다시 볼 수 있습니다.\n• [❓ 사용법]을 누르면 지금 보고 있는 화면을 설명합니다.\n• 보결·학년·설정 화면에서 눌러 보세요.",
  },
  {
    target: "font",
    title: "글자가 작으면",
    body: "[가⁺ 글자 크게]를 누르면 화면 전체 글자가 커집니다.\n• 다시 누르면 보통 크기로 돌아옵니다.\n• 이 컴퓨터에 기억되어 다음에도 그대로입니다.",
  },
];

const HOME_STEPS: TourStep[] = [
  {
    target: "tabs",
    title: "위쪽 메뉴로 화면을 고릅니다",
    body: "• [🏠 홈] 오늘 할 일 한눈에 (지금 화면)\n• [🙋 보결] 결근 넣기와 보결 배정\n• [📆 전체 일정] 전 학년 외부강사·행사 달력\n• [🏫 학년별 ▾] 1~6학년 외부강사·행사\n• [⚙️ 설정] 시간표·보결 규칙·교사 명단",
  },
  {
    target: "home-stats",
    title: "오늘 숫자부터 보세요",
    body: "• 결근·출장한 선생님 수\n• 아직 보결을 못 정한 칸 수 (남아 있으면 빨강)\n• 이번 주 외부강사 회차와 행사\n카드를 누르면 그 화면으로 갑니다.",
  },
  {
    target: "home-actions",
    title: "할 일은 큰 단추로",
    body: "• [🙋 결근 넣고 보결 배정하기] → 보결 화면이 그 날짜로 열립니다.\n• [📋 보결 안내 문구 복사] → 메신저에 붙여 보내세요.\n• [📆 이번 달 일정 보기] → 달력",
  },
  {
    target: "home-table",
    title: "오늘 보결 현황",
    body: "교시마다 누가 보결을 맡았는지 보여 줍니다.\n• 초록 ✓ = 배정 끝\n• 빨강 '아직' = 아직 안 정함 (추천 선생님 이름도 함께)\n예: 3교시 6-1 수학 · 아직 · 추천 과학전담C",
  },
  {
    target: "home-week",
    title: "이번 주 일정",
    body: "이번 주 외부강사 수업, 행사, 쉬는 날을 날짜순으로 보여 줍니다.\n• 외부강사·행사가 있는 날은 보결할 수 있는 선생님이 달라집니다.",
  },
];

const SUB_STEPS: TourStep[] = [
  {
    target: "sub-setup",
    title: "처음 한 번: 보결 규칙",
    body: "아직 보결 규칙을 정하지 않았습니다.\n• [눌러서 정하기]로 펼쳐 우리 학교 규정에 맞게 고르고 [이 규칙으로 시작]을 누르세요.\n• 교감·교장·비교과 선생님이 보결에 들어가는지 꼭 확인하세요.",
  },
  {
    target: "sub-date",
    title: "① 날짜를 고릅니다",
    body: "보결을 처리할 날짜입니다.\n• ◀ ▶로 수업일을 하루씩 넘깁니다 (주말·쉬는 날은 건너뜀).\n• [오늘]을 누르면 오늘로 돌아옵니다. 달력 칸에서 날짜를 바로 골라도 됩니다.\n예: 내일 출장이 미리 잡혔다면 ▶로 내일로 가서 넣어 두세요.",
  },
  {
    target: "sub-absence",
    title: "② 결근한 선생님을 넣습니다",
    body: "결근이 없으면 입력 칸이 바로 보이고, 있으면 [+ 결근 넣기]를 눌러 엽니다.\n• 선생님 → 교시 → 사유를 고르고 [결근 추가]. 교시를 고르지 않으면 '하루 전체'.\n• 여러 날이면 '마지막 날'도 고릅니다.\n• 잘못 넣었으면 이름 옆 ✕로 지웁니다.",
  },
  {
    target: "sub-slots",
    title: "③ 교시 줄에서 ⭐를 누릅니다",
    body: "하루가 교시마다 한 줄입니다. 보결이 필요한 수업이 그 교시 줄에 나옵니다.\n• 파란 ⭐ 이름 단추를 누르면 배정 끝! 초록 ✓로 바뀌고 보결 횟수가 저절로 쌓입니다.\n• 다른 선생님으로 하려면 왼쪽 'n교시 순번 ▾'를 눌러 순번 전체에서 고릅니다 (회색 = 그 시간 수업 있음).\n• 노란 줄 = 아직 못 정한 칸이 있는 교시.",
  },
  {
    target: "sub-grid",
    title: "누가 언제 비어 있나 (자세히)",
    body: "맨 아래 단추 줄에서 [🗓 선생님별 빈 시간]을 누르면 그날 선생님×교시 표가 펼쳐집니다.\n• 교시 제목을 누르면 그 시간에 비어 있는 선생님만 남습니다.\n• [🧑‍🏫 기간제 선생님]은 긴 병가·휴직 때 씁니다.",
  },
  {
    target: "sub-records",
    title: "나이스 입력·수당 정산",
    body: "[📊 나이스 입력 · 월별 집계]를 누르면 정한 보결을 정리해 둔 곳이 열립니다.\n• [📝 나이스 입력용] 날짜 → 반 → 교시 순 목록. 나이스에 옮겨 적은 뒤 체크하면 빠진 것이 없는지 알 수 있습니다.\n• [📊 월별 집계] 선생님별 보결 횟수를 엑셀로 받아 수당 정산에 씁니다. 따로 보결 대장을 만들 필요가 없습니다.",
  },
];

const GRADE_STEPS: TourStep[] = [
  {
    target: "grade-week",
    title: "우리 학년 이번 주 시간표",
    body: "외부강사·행사·쉬는 날이 모두 반영된 실제 시간표입니다.\n• 빨강 = 외부강사, 보라 = 행사, 회색 = 쉬는 날\n• [◀ 이전 주] [다음 주 ▶]로 넘겨 봅니다.\n• 제목을 누르면 접고 펼 수 있습니다.",
  },
  {
    target: "grade-add-program",
    title: "① 외부강사 프로그램 넣기",
    body: "[+ 외부강사 프로그램 추가]를 누르고 아래를 넣습니다.\n• 강사 이름(별칭)과 프로그램 이름\n• 대상 반, 반마다 몇 차시\n• 강사가 올 수 있는 요일·교시 (표에서 끌어서 칠하기)\n• 기간과 진행 방식 (주 1회, 하루 몇 반씩 등)\n예: 코딩 교실 · 6학년 8개 반 · 반마다 4차시 · 화·목 1~4교시",
  },
  {
    target: "grade-auto",
    title: "② ⚡ 자동 배정 → 안 고르기",
    body: "누르면 반마다 들어갈 날짜·교시를 찾아 추천 안 3~5개를 보여 줍니다.\n• 담임 수업 시간에 먼저 넣고, 안 되면 전담 수업을 바꿉니다.\n• 비교표에서 마음에 드는 안을 고릅니다.\n• 바꾸고 싶은 회차만 눌러 [옮기기] → [이 안으로 확정]",
  },
  {
    target: "grade-events",
    title: "③ 행사 넣기",
    body: "현장체험학습·축제 등은 [+ 행사 추가]를 누릅니다.\n• 날짜, 교시, 대상 반을 고릅니다.\n• 함께 가는 전담 선생님은 '인솔 지원'에 체크합니다.\n• 다른 행사나 외부강사와 겹치면 저장되지 않고 이유를 알려 줍니다.",
  },
  {
    target: "grade-makeup",
    title: "④ 전담 결손 목록",
    body: "행사 때문에 빠지는 전담 수업이 저절로 모입니다.\n• 전담 선생님별로 묶여 있습니다.\n• [전달 문구 복사]로 메신저에 붙여 보내세요.\n• 보충을 마치면 '보충 완료'에 체크하고 메모를 남깁니다.",
  },
];

const OTHER_STEPS: Record<"calendar" | "settings", TourStep[]> = {
  calendar: [
    {
      target: "helpbar",
      title: "전체 일정 달력",
      body: "전 학년의 외부강사 수업과 행사, 쉬는 날을 한 달 달력으로 봅니다.\n• 학년마다 색이 다릅니다. 보라 = 행사, 회색 = 쉬는 날\n• 날짜를 누르면 그날 자세한 내용이 아래에 나옵니다.",
    },
  ],
  settings: [
    {
      target: "helpbar",
      title: "설정",
      body: "학교 준비에 필요한 것을 모아 두었습니다.\n• [🧭 처음 설정 화면 다시 보기]로 한 쪽씩 다시 할 수 있습니다.\n• 학사일정·보결 규칙·교사 명단은 [펼치기 ▾]를 눌러 엽니다.",
    },
  ],
};

function welcome(role: Role): TourStep {
  const who = role.kind === "admin" ? "교감 선생님" : role.kind === "grade" ? `${role.grade}학년 부장님` : "선생님";
  return {
    title: `${who}, 환영합니다! 👋`,
    body: "이 화면의 단추들을 차례로 안내해 드립니다.\n\n• [다음 ▶]을 누르거나 키보드 → 키로 넘깁니다.\n• 그만 보려면 [닫기] 또는 Esc 키.\n• 아래 칸에 체크하면 다음부터 저절로 뜨지 않습니다.",
  };
}

/** 지금 화면의 안내 단계. first = 처음 들어와 저절로 뜰 때 (환영 + 공통 단추까지) */
function tourSteps(role: Role, kind: TabKind, first: boolean): TourStep[] {
  const gradeTabs: TourStep = {
    target: "tabs",
    title: "우리 학년이 맨 앞입니다",
    body: `[⭐ ${role.kind === "grade" ? role.grade : ""}학년]이 부장님이 고치는 화면입니다.\n• [📆 전체 일정] 전 학년 외부강사·행사 달력\n• [🙋 보결 현황]과 [🏫 다른 학년 ▾]은 보기만 됩니다.`,
  };
  const body =
    kind === "home"
      ? HOME_STEPS
      : kind === "sub"
        ? SUB_STEPS
        : kind === "grade"
          ? [...(first && role.kind === "grade" ? [gradeTabs] : []), ...GRADE_STEPS]
          : OTHER_STEPS[kind];
  return first ? [welcome(role), ...body, ...COMMON] : body.length ? body : COMMON;
}

function loadTab(allowed: TabId[], fallback: TabId): TabId {
  try {
    const saved = localStorage.getItem(TAB_KEY) as TabId | null;
    return saved && allowed.includes(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

/** [🏫 학년별 ▾] 펼침 메뉴 */
function GradeMenu(props: { role: Role | null; tab: TabId; onChoose: (id: TabId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const own = props.role?.kind === "grade" ? props.role.grade : null;
  const grades = GRADES.filter((g) => g !== own);
  const current = props.tab.startsWith("grade-") && Number(props.tab.split("-")[1]) !== own ? Number(props.tab.split("-")[1]) : null;
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`rounded-xl px-4 py-2.5 text-lg font-bold ${current ? "bg-blue-100 text-blue-800" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}
      >
        🏫 {current ? `${current}학년` : own ? "다른 학년" : "학년별"} ▾
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 grid w-56 grid-cols-2 gap-1 rounded-2xl border-2 border-gray-200 bg-white p-2 shadow-xl">
          {grades.map((g) => (
            <button
              key={g}
              onClick={() => {
                props.onChoose(`grade-${g}`);
                setOpen(false);
              }}
              className={`rounded-xl px-3 py-3 text-lg font-semibold ${current === g ? "bg-blue-600 text-white" : "hover:bg-blue-50"}`}
            >
              {g}학년
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MainTabs() {
  const { session } = useApp();
  const role = session?.role ?? null;
  const items = mainItems(role);
  const allowed: TabId[] = [...items.map((i) => i.id), ...GRADES.map((g) => `grade-${g}` as TabId), "settings"];
  const roleKey = role ? (role.kind === "grade" ? `grade${role.grade}` : role.kind) : "none";
  const noTimetable = (session?.loaded?.data.baseTimetable.length ?? 0) === 0;
  const homeTab: TabId = role?.kind === "grade" ? `grade-${role.grade}` : "home";
  // 새 학교는 [설정](시간표 올리기)부터, 학년부장은 자기 학년부터, 그 밖에는 지난번 화면
  const [tab, setTab] = useState<TabId>(() =>
    noTimetable && role?.kind === "admin" ? "settings" : role?.kind === "grade" ? homeTab : loadTab(allowed, homeTab),
  );
  // 튜토리얼: null = 닫힘, 아니면 처음 자동으로 뜬 것인지와 설명할 화면
  const [touring, setTouring] = useState<null | { first: boolean; kind: TabKind }>(null);

  const choose = (id: TabId) => {
    setTab(id);
    window.scrollTo({ top: 0 });
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      // 기억하지 못해도 괜찮다
    }
  };

  // 처음 들어오면 홈(학년부장은 우리 학년)에서 튜토리얼 (다시 보지 않기·오늘 하루 보지 않기를 고르지 않았을 때)
  useEffect(() => {
    if (!role || noTimetable) return;
    const t = setTimeout(() => {
      if (shouldAutoShowTour(roleKey)) {
        setTab(homeTab);
        setTouring({ first: true, kind: kindOf(homeTab) });
      }
    }, 700);
    return () => clearTimeout(t);
    // 역할이 바뀔 때만 다시 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleKey]);

  // [❓ 사용법] 단추: 지금 보고 있는 화면을 설명
  useEffect(() => {
    const open = () => setTouring({ first: false, kind: kindOf(tab) });
    window.addEventListener(OPEN_TOUR_EVENT, open);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, open);
  }, [tab]);

  const kind = kindOf(tab);
  const navBtn = (active: boolean) =>
    `shrink-0 rounded-xl px-4 py-2.5 text-lg font-bold ${active ? "bg-blue-100 text-blue-800" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`;

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap items-center gap-1 rounded-2xl border-2 border-gray-200 bg-white p-1.5 print:hidden" data-tour="tabs">
        {items.map((t) => (
          <button key={t.id} onClick={() => choose(t.id)} aria-current={tab === t.id ? "page" : undefined} className={navBtn(tab === t.id)}>
            {t.label}
          </button>
        ))}
        <GradeMenu role={role} tab={tab} onChoose={choose} />
        <button
          onClick={() => choose("settings")}
          aria-current={tab === "settings" ? "page" : undefined}
          className={`${navBtn(tab === "settings")} sm:ml-auto`}
        >
          ⚙️ 설정
        </button>
      </nav>

      {kind !== "home" && (
        <HelpBar
          kind={kind}
          readOnly={kind === "sub" ? role?.kind !== "admin" : kind === "grade" ? !(role?.kind === "grade" && tab === `grade-${role.grade}`) : false}
        />
      )}

      {tab === "home" && <HomeTab onGo={choose} />}
      {tab === "sub" && <SubstituteTab onGoSettings={() => choose("settings")} />}
      {tab === "settings" && <SettingsTab />}
      {tab.startsWith("grade-") && <GradeTab key={tab} grade={Number(tab.split("-")[1])} />}
      {tab === "calendar" && <CalendarTab />}

      {touring && role && (
        <Tour
          key={`${roleKey}-${touring.kind}-${touring.first}`}
          role={roleKey}
          steps={tourSteps(role, touring.kind, touring.first)}
          onClose={() => setTouring(null)}
        />
      )}
    </div>
  );
}
