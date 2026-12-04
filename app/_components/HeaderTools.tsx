"use client";

// 머리말 오른쪽의 [❓ 사용법] [가 글자 크게] 단추
import { useEffect, useState } from "react";

const BIG_KEY = "timetable-helper:big-text";

/** 사용법(튜토리얼) 다시 열기 신호 — MainTabs 가 듣는다 */
export const OPEN_TOUR_EVENT = "timetable-helper:open-tour";

/** 처음 설정 화면(교감)·소개 쪽 다시 열기 신호 — page.tsx 의 Workspace 가 듣는다 */
export const OPEN_SETUP_EVENT = "timetable-helper:open-setup";

export function FontSizeButton() {
  const [big, setBig] = useState(false);
  useEffect(() => {
    let saved = false;
    try {
      saved = localStorage.getItem(BIG_KEY) === "1";
    } catch {
      // 기억하지 못해도 괜찮다
    }
    document.documentElement.classList.toggle("text-big", saved);
    setBig(saved); // 저장된 값을 처음 한 번 읽어 온다
  }, []);
  const toggle = () => {
    const next = !big;
    setBig(next);
    document.documentElement.classList.toggle("text-big", next);
    try {
      localStorage.setItem(BIG_KEY, next ? "1" : "0");
    } catch {
      // 무시
    }
  };
  return (
    <button
      data-tour="font"
      onClick={toggle}
      className="rounded-full border-2 border-gray-300 bg-white px-3 py-1.5 font-bold hover:bg-gray-50"
      title="화면 글자를 크게 / 보통으로"
    >
      {big ? "가 글자 보통" : "가⁺ 글자 크게"}
    </button>
  );
}

export function HelpButton() {
  return (
    <button
      data-tour="help"
      onClick={() => window.dispatchEvent(new Event(OPEN_TOUR_EVENT))}
      className="rounded-full border-2 border-blue-300 bg-blue-50 px-3 py-1.5 font-bold text-blue-800 hover:bg-blue-100"
      title="이 화면 사용법을 다시 봅니다"
    >
      ❓ 사용법
    </button>
  );
}
