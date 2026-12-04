"use client";

// 처음 들어오면 보이는 '이 프로그램 소개' 쪽들 (12/3 사용자 요청)
// 교감 처음 설정(SetupWizard) 첫 쪽에도, 학년부장·열람·체험 모드의 소개에도 쓴다
import { useState } from "react";
import type { Role } from "@/lib/storage";

export const bigBtn = "rounded-xl border-2 border-gray-300 bg-white px-5 py-3 text-lg font-semibold hover:bg-gray-50 disabled:opacity-40";
export const bigPrimary = "rounded-xl bg-blue-600 px-6 py-3 text-lg font-bold text-white hover:bg-blue-700 disabled:opacity-40";

function Card({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-gray-200 bg-white p-5">
      <div className="text-3xl">{icon}</div>
      <div className="mt-2 text-xl font-bold">{title}</div>
      <div className="mt-2 text-base leading-relaxed text-gray-700">{children}</div>
    </div>
  );
}

/** 1쪽: 이 프로그램은? */
export function WhatIsThis() {
  return (
    <div className="space-y-5">
      <p className="text-lg leading-relaxed">
        <b>나이스 기초시간표</b>만 올리면,
        <br />
        선생님마다 <b>언제 수업이 있고 언제 비어 있는지</b>를 저절로 계산합니다.
        <br />
        그래서 아래 세 가지 일을 손으로 하나하나 확인하지 않아도 됩니다.
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        {/* 좁은 칸이라 억지 줄바꿈(<br>) 없이 어절 단위로 자연스럽게 넘어가게 둔다 (12/4) */}
        <Card icon="🙋" title="보결 배정">
          결근한 선생님을 넣으면 그 시간에 <b>비어 있는 선생님을 순번대로</b> 보여 줍니다. ⭐추천 선생님을 누르면 끝.
        </Card>
        <Card icon="👩‍🏫" title="외부강사 시간표">
          강사가 올 수 있는 요일·교시만 넣으면 반마다 들어갈 <b>날짜·교시를 자동으로</b> 찾습니다. 추천 안 3~5개를 비교해 고릅니다.
        </Card>
        <Card icon="🚌" title="행사·전담 결손">
          현장체험학습·축제를 넣으면 빠지는 <b>전담 수업이 저절로 모여</b> 전담 선생님께 보낼 문구가 만들어집니다.
        </Card>
      </div>
    </div>
  );
}

/** 2쪽: 데이터는 어디에? */
export function WhereIsData() {
  return (
    <div className="space-y-4 text-lg leading-relaxed">
      <div className="rounded-2xl bg-green-50 p-5">
        <div className="text-xl font-bold text-green-900">🔒 우리 학교 폴더에만 저장됩니다</div>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-base text-green-900">
          <li>학교 공유드라이브 폴더 안에 파일로 저장합니다.</li>
          <li>
            <b>회원가입·로그인·서버가 없고</b>, 어떤 데이터도 밖으로 보내지 않습니다.
          </li>
          <li>공유드라이브에 들어올 수 있는 선생님만 볼 수 있습니다.</li>
        </ul>
      </div>
      <div className="rounded-2xl bg-blue-50 p-5">
        <div className="text-xl font-bold text-blue-900">👥 역할마다 고치는 파일이 다릅니다</div>
        <ul className="mt-2 list-disc space-y-1 pl-6 text-base text-blue-900">
          <li>
            <b>교감</b>: 학교 설정, 기초시간표, 보결
          </li>
          <li>
            <b>학년부장</b>: 우리 학년 외부강사·행사
          </li>
          <li>
            <b>열람</b>: 보기만
          </li>
        </ul>
        <p className="mt-2 text-base text-blue-900">
          그래서 여러 선생님이 같은 폴더를 써도 서로 덮어쓰지 않습니다.
          <br />
          다른 선생님이 저장한 내용은 위쪽 <b>[🔄 다시 읽기]</b>를 누르면 보입니다.
        </p>
      </div>
    </div>
  );
}

function Steps({ items }: { items: [string, string][] }) {
  return (
    <ol className="space-y-3">
      {items.map(([title, body], i) => (
        <li key={title} className="flex gap-3 rounded-2xl border-2 border-gray-200 p-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-lg font-bold text-white">{i + 1}</span>
          <span>
            <span className="block text-lg font-bold">{title}</span>
            <span className="block whitespace-pre-line text-base text-gray-700">{body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** 3쪽: 이 역할이 하는 일 */
export function RoleJobs({ role }: { role: Role }) {
  if (role.kind === "admin") {
    return (
      <div className="space-y-4">
        <p className="text-lg">교감 선생님은 이렇게 쓰시면 됩니다.</p>
        <Steps
          items={[
            ["처음 한 번: 학교 준비", "학교 찾기 → 나이스 기초시간표 PDF 올리기 → 보결 규칙 정하기\n(이 순서대로 한 쪽씩 안내합니다)"],
            ["결근이 생기면: [🙋 보결] 탭", "날짜를 고르고, 결근한 선생님과 교시를 넣습니다."],
            ["⭐추천 선생님 누르기", "보결이 필요한 수업마다 비어 있는 선생님이 순번대로 나옵니다.\n⭐추천 이름을 누르면 배정되고, 횟수가 저절로 쌓입니다."],
            ["메신저 문구 복사", "[메신저 문구 복사]를 눌러 선생님들께 보내거나 [인쇄]합니다."],
          ]}
        />
      </div>
    );
  }
  if (role.kind === "grade") {
    return (
      <div className="space-y-4">
        <p className="text-lg">{role.grade}학년 부장님은 [⭐ {role.grade}학년] 탭에서 이렇게 쓰시면 됩니다.</p>
        <Steps
          items={[
            ["외부강사 프로그램 넣기", "강사 이름(별칭), 대상 반, 반마다 몇 차시,\n강사가 올 수 있는 요일·교시를 넣습니다."],
            ["⚡ 자동 배정 → 안 고르기", "반마다 들어갈 날짜·교시를 찾아 추천 안을 보여 줍니다.\n마음에 드는 안을 고르고, 바꾸고 싶은 회차만 옮깁니다."],
            ["확정", "[이 안으로 확정]을 누르면 전체 일정과 보결 계산에 반영됩니다.\n전담 수업을 옮겨야 하면 '전담 선생님께 보낼 요청 문구'가 나옵니다."],
            ["행사 넣기 → 전담 결손 목록", "현장체험학습·축제 날짜와 교시를 넣으면\n빠지는 전담 수업이 모여 전달 문구가 만들어집니다."],
          ]}
        />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-lg">열람 역할은 보기만 합니다.</p>
      <Steps
        items={[
          ["[🙋 보결] 탭", "날짜를 고르면 그날 보결 배정을 볼 수 있습니다."],
          ["[📆 전체 일정] 탭", "달력에서 전 학년 외부강사·행사를 봅니다."],
          ["[n학년] 탭", "학년별 주간 시간표를 봅니다."],
        ]}
      />
    </div>
  );
}

const INTRO_KEY = (role: string) => `timetable-helper:intro-seen:${role}`;
/** 체험 모드는 새로고침마다 처음부터 (시연용) */
const demoSeen = new Set<string>();

export function introSeen(roleKey: string, demo: boolean): boolean {
  if (demo) return demoSeen.has(roleKey);
  try {
    return localStorage.getItem(INTRO_KEY(roleKey)) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(roleKey: string, demo: boolean) {
  if (demo) demoSeen.add(roleKey);
  else
    try {
      localStorage.setItem(INTRO_KEY(roleKey), "1");
    } catch {
      // 무시
    }
}

/** 한 쪽씩 넘기는 틀: 위에 단계 표시, 아래 [이전] [다음] */
export function PageFrame(props: {
  steps: string[];
  index: number;
  title: string;
  children: React.ReactNode;
  onPrev?: () => void;
  onNext?: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  nextHint?: string;
  aside?: React.ReactNode;
}) {
  return (
    <section className="space-y-6 rounded-3xl border-2 border-gray-200 bg-white p-5 shadow-sm sm:p-8">
      <ol className="flex flex-wrap gap-x-2 gap-y-2 text-sm">
        {props.steps.map((s, i) => (
          <li
            key={s}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${
              i === props.index ? "bg-blue-600 text-white" : i < props.index ? "bg-blue-100 text-blue-800" : "bg-gray-100 text-gray-500"
            }`}
          >
            {i < props.index ? "✓" : `${i + 1}.`} {s}
          </li>
        ))}
      </ol>
      <h2 className="text-2xl font-bold sm:text-3xl">{props.title}</h2>
      <div>{props.children}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <div>
          {props.onPrev && (
            <button className={bigBtn} onClick={props.onPrev}>
              ◀ 이전
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {props.aside}
          {props.nextHint && <span className="text-base text-amber-700">{props.nextHint}</span>}
          {props.onNext && (
            <button className={bigPrimary} disabled={props.nextDisabled} onClick={props.onNext}>
              {props.nextLabel ?? "다음 ▶"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** 학년부장·열람·체험 모드: 소개 3쪽 */
export function IntroPages({ role, onDone }: { role: Role; onDone: () => void }) {
  const [i, setI] = useState(0);
  const pages: [string, string, React.ReactNode][] = [
    ["소개", "📅 이 프로그램은요", <WhatIsThis key="a" />],
    ["데이터", "🔒 데이터는 어디에 저장되나요?", <WhereIsData key="b" />],
    ["하실 일", "✅ 이렇게 쓰시면 됩니다", <RoleJobs key="c" role={role} />],
  ];
  const last = i === pages.length - 1;
  return (
    <PageFrame
      steps={pages.map((p) => p[0])}
      index={i}
      title={pages[i][1]}
      onPrev={i > 0 ? () => setI(i - 1) : undefined}
      onNext={() => (last ? onDone() : setI(i + 1))}
      nextLabel={last ? "시작하기 ✓" : "다음 ▶"}
      aside={
        !last && (
          <button onClick={onDone} className="text-base text-gray-600 underline">
            건너뛰기
          </button>
        )
      }
    >
      {pages[i][2]}
    </PageFrame>
  );
}
