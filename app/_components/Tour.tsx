"use client";

// 게임 튜토리얼처럼: 화면을 어둡게 하고 버튼 하나만 밝게 비추며 말풍선으로 설명한다 (12/3 사용자 요청)
// - [이전] [다음] [닫기], 마지막 단계에서 [시작하기]
// - ☐ 다시 보지 않기 / ☐ 오늘 하루 보지 않기 (역할마다 따로 기억)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { todayString } from "@/lib/substitute/rules";

export interface TourStep {
  /** 비출 요소: data-tour 값 (없으면 화면 가운데에 설명만) */
  target?: string;
  title: string;
  body: string;
}

const NEVER_KEY = (role: string) => `timetable-helper:tour-never:${role}`;
const TODAY_KEY = (role: string) => `timetable-helper:tour-today:${role}`;

/** 이 역할 튜토리얼을 지금 자동으로 보여 줘도 되는지 */
export function shouldAutoShowTour(role: string): boolean {
  try {
    if (localStorage.getItem(NEVER_KEY(role)) === "1") return false;
    if (localStorage.getItem(TODAY_KEY(role)) === todayString()) return false;
  } catch {
    // 기억 장소를 못 쓰면 매번 보여 준다
  }
  return true;
}

function remember(role: string, choice: "never" | "today" | null) {
  try {
    if (choice === "never") localStorage.setItem(NEVER_KEY(role), "1");
    if (choice === "today") localStorage.setItem(TODAY_KEY(role), todayString());
  } catch {
    // 무시
  }
}

const findTarget = (step?: TourStep) =>
  step?.target ? (document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null) : null;

export function Tour({ role, steps, onClose }: { role: string; steps: TourStep[]; onClose: () => void }) {
  // 지금 화면에 실제로 있는 단계만 (예: 결근이 없으면 '보결 카드' 단계는 건너뜀)
  // 화면이 다 그려진 뒤에 고른다 (탭을 막 바꾼 직후에는 아직 버튼이 없을 수 있음)
  const [shown, setShown] = useState<TourStep[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setShown(steps.filter((s) => !s.target || findTarget(s))), 150);
    return () => clearTimeout(t);
    // 처음 열 때 한 번만 고른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [choice, setChoice] = useState<"never" | "today" | null>(null);
  // 말풍선 실제 높이 (글자 크게·긴 설명이면 400px 넘음 → 화면 밖으로 잘리지 않게, 12/4)
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(360);
  const step = shown[i];

  const measure = useCallback(() => {
    const el = findTarget(step);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    const el = findTarget(step);
    if (el) {
      // 화면보다 큰 곳은 윗부분이 보이게, 작은 곳은 가운데로
      const tall = el.offsetHeight > window.innerHeight * 0.55;
      el.scrollIntoView({ block: tall ? "start" : "center", behavior: "instant" as ScrollBehavior });
      if (tall) window.scrollBy(0, -16);
    }
    measure();
  }, [step, measure]);

  useLayoutEffect(() => {
    const h = boxRef.current?.offsetHeight;
    if (h && Math.abs(h - boxH) > 2) setBoxH(h);
  });

  // 사용법이 열려 있는 동안 페이지 아래에 빈 공간을 둔다 → 맨 아래 단추도 위로 올려 말풍선 자리를 만들 수 있다
  useLayoutEffect(() => {
    document.body.style.paddingBottom = "100vh";
    return () => {
      // 다른 곳에서 body 여백을 쓰지 않으므로 늘 비운다 (사용법을 연달아 열고 닫아도 남지 않게)
      document.body.style.paddingBottom = "";
    };
  }, []);

  // 비춘 곳 위아래 어디에도 말풍선이 안 들어가면 화면을 올려 아래쪽에 자리를 만든다 (작은 화면)
  useLayoutEffect(() => {
    const el = findTarget(step);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const need = r.bottom + 20 + boxH - (vh - 12);
    if (need > 0 && r.top - 20 - boxH < 12) {
      const shift = Math.min(need, r.top - 16);
      if (shift > 0) {
        window.scrollBy(0, shift);
        measure();
      }
    }
  }, [step, boxH, measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  const close = useCallback(() => {
    remember(role, choice);
    onClose();
  }, [role, choice, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setI((x) => Math.min(x + 1, shown.length - 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(x - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, shown.length]);

  if (!step) return null;
  const pad = 8;
  const last = i === shown.length - 1;

  // 말풍선 위치: 실제 높이(boxH)로 비춘 곳 아래에 들어가면 아래, 아니면 위, 둘 다 안 되면 화면 안에 맞춘다
  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const boxW = Math.min(480, vw - 24);
  const h = Math.min(boxH, vh - 24);
  const fit = (top: number) => Math.min(Math.max(12, top), vh - h - 12);
  let style: React.CSSProperties = { left: (vw - boxW) / 2, top: fit((vh - h) / 2), width: boxW };
  if (rect) {
    const below = rect.bottom + pad + 12;
    const above = rect.top - pad - 12 - h;
    const left = Math.min(Math.max(12, rect.left), vw - boxW - 12);
    if (below + h <= vh - 12) style = { left, top: below, width: boxW };
    else if (above >= 12) style = { left, top: above, width: boxW };
    // 위아래 모두 자리가 없으면(큰 영역·큰 글자) 오른쪽에, 비춘 곳 가운데가 아래쪽이면 위로·위쪽이면 아래로 붙여 덜 가리게
    else style = { left: vw - boxW - 16, top: (rect.top + rect.bottom) / 2 > vh / 2 ? 12 : fit(vh - h - 12), width: boxW };
  }
  style = { ...style, maxHeight: vh - 24, overflowY: "auto" };

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="사용법 안내">
      {/* 어두운 배경 + 비추는 구멍 */}
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-xl ring-4 ring-yellow-300 transition-all"
          style={{
            left: rect.left - pad,
            top: rect.top - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.6)",
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-black/60" />
      )}
      {/* 배경을 눌러도 아래 화면이 눌리지 않게 막는 판 */}
      <div className="fixed inset-0" onClick={() => undefined} />

      <div ref={boxRef} className="fixed rounded-2xl bg-white p-5 shadow-2xl" style={style}>
        <div className="text-sm font-semibold text-blue-700">
          사용법 {i + 1} / {shown.length}
        </div>
        <h3 className="mt-1 text-xl font-bold">{step.title}</h3>
        <TourBody text={step.body} />

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="h-5 w-5" checked={choice === "never"} onChange={(e) => setChoice(e.target.checked ? "never" : null)} />
            다시 보지 않기
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="h-5 w-5" checked={choice === "today"} onChange={(e) => setChoice(e.target.checked ? "today" : null)} />
            오늘 하루 보지 않기
          </label>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button onClick={close} className="rounded-lg px-3 py-2 text-base text-gray-600 underline">
            닫기
          </button>
          <div className="flex gap-2">
            {i > 0 && (
              <button onClick={() => setI(i - 1)} className="rounded-lg border-2 border-gray-300 px-4 py-2 text-base font-medium hover:bg-gray-50">
                ◀ 이전
              </button>
            )}
            <button
              autoFocus
              onClick={() => (last ? close() : setI(i + 1))}
              className="rounded-lg bg-blue-600 px-5 py-2 text-base font-bold text-white hover:bg-blue-700"
            >
              {last ? "시작하기 ✓" : "다음 ▶"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * 설명 글: 줄마다 나눠 보여 준다
 * - "• " 로 시작 → 점 목록
 * - "예:" 로 시작 → 회색 예시 상자
 * - 빈 줄 → 문단 간격
 */
function TourBody({ text }: { text: string }) {
  return (
    <div className="mt-3 space-y-1.5 text-base leading-relaxed text-gray-800">
      {text.split("\n").map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        if (line.startsWith("• "))
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-blue-600">●</span>
              <span>{line.slice(2)}</span>
            </div>
          );
        if (line.startsWith("예:"))
          return (
            <div key={i} className="rounded-lg bg-gray-100 px-3 py-2 text-[0.95em] text-gray-700">
              💡 {line}
            </div>
          );
        return <p key={i}>{line}</p>;
      })}
    </div>
  );
}
