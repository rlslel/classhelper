"use client";

// [전체 일정] 탭: 전 학년 외부강사 회차·행사·쉬는 날을 월간 달력으로 (CLAUDE.md §2 공용 보기)
import { useMemo, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { formatDate } from "@/app/_components/SubstituteTab";
import { addDays, mondayOf } from "@/lib/scheduler/dates";
import { todayString } from "@/lib/substitute/rules";

const GRADE_COLORS: Record<number, string> = {
  1: "bg-red-100 text-red-800",
  2: "bg-orange-100 text-orange-800",
  3: "bg-amber-100 text-amber-800",
  4: "bg-emerald-100 text-emerald-800",
  5: "bg-sky-100 text-sky-800",
  6: "bg-indigo-100 text-indigo-800",
};

interface DayItem {
  kind: "program" | "event" | "off";
  grade?: number;
  label: string;
  /** 자세히 보기 줄들 */
  details: string[];
}

export function CalendarTab() {
  const { session } = useApp();
  const loaded = session?.loaded;
  const [month, setMonth] = useState(() => todayString().slice(0, 7)); // "2026-12"
  const [selected, setSelected] = useState<string | null>(null);

  const byDate = useMemo(() => {
    const map = new Map<string, DayItem[]>();
    if (!loaded) return map;
    const push = (date: string, item: DayItem) => map.set(date, [...(map.get(date) ?? []), item]);
    for (const d of loaded.data.calendar ?? []) push(d.date, { kind: "off", label: d.name, details: [] });
    for (const g of Object.values(loaded.grades)) {
      for (const ev of g.events ?? []) {
        for (const date of ev.dates) {
          const escorts = ev.escortTeacherIds.map((id) => loaded.data.teachers.find((t) => t.id === id)?.displayName ?? id);
          push(date, {
            kind: "event",
            grade: ev.grade,
            label: `${ev.grade}학년 ${ev.name}`,
            details: [
              `${ev.classIds.join(", ")} · ${ev.periods.length ? `${ev.periods.join("·")}교시` : "하루 전체"}`,
              ...(escorts.length ? [`인솔 지원: ${escorts.join(", ")}`] : []),
            ],
          });
        }
      }
      for (const p of g.programs) {
        const perDate = new Map<string, string[]>();
        for (const s of p.sessions) perDate.set(s.date, [...(perDate.get(s.date) ?? []), `${s.classId} ${s.periods.join("·")}교시`]);
        for (const [date, rows] of perDate) {
          push(date, {
            kind: "program",
            grade: p.grade,
            label: `${p.grade}학년 ${p.name} ${rows.length}반`,
            details: [`${p.instructor} · ${rows.sort().join(", ")}`],
          });
        }
      }
    }
    return map;
  }, [loaded]);

  if (!loaded) return null;

  // 달력: 그달 1일이 든 주 월요일부터, 월~금만
  const first = `${month}-01`;
  const weeks: string[][] = [];
  for (let mon = mondayOf(first); mon.slice(0, 7) <= month || weeks.length === 0; mon = addDays(mon, 7)) {
    const days = [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
    if (days.every((d) => d.slice(0, 7) > month)) break;
    weeks.push(days);
    if (weeks.length > 6) break;
  }
  const shiftMonth = (n: number) => {
    const [y, m] = month.split("-").map(Number);
    const dt = new Date(y, m - 1 + n, 1);
    setMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`);
    setSelected(null);
  };
  const today = todayString();
  const chip = (it: DayItem) =>
    it.kind === "off"
      ? "bg-gray-200 text-gray-600"
      : it.kind === "event"
        ? "bg-violet-600 text-white"
        : GRADE_COLORS[it.grade ?? 0] ?? "bg-gray-100";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => shiftMonth(-1)}>
          ◀ 이전 달
        </button>
        <h2 className="text-lg font-semibold">
          {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월 전체 일정
        </h2>
        <button className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => shiftMonth(1)}>
          다음 달 ▶
        </button>
        <span className="flex flex-wrap gap-1 text-xs">
          <span className="rounded bg-indigo-100 px-1.5 text-indigo-800">외부강사 (학년별 색)</span>
          <span className="rounded bg-violet-600 px-1.5 text-white">행사</span>
          <span className="rounded bg-gray-200 px-1.5">쉬는 날</span>
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed border-collapse text-xs">
          <thead>
            <tr>
              {"월화수목금".split("").map((d) => (
                <th key={d} className="border bg-gray-50 p-1">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((days) => (
              <tr key={days[0]}>
                {days.map((d) => {
                  const items = byDate.get(d) ?? [];
                  const inMonth = d.slice(0, 7) === month;
                  return (
                    <td
                      key={d}
                      onClick={() => setSelected(d)}
                      className={`h-24 cursor-pointer border p-1 align-top hover:bg-blue-50 ${inMonth ? "" : "bg-gray-50 text-gray-400"} ${selected === d ? "ring-2 ring-blue-500" : ""}`}
                    >
                      <div className={`mb-1 font-semibold ${d === today ? "text-blue-600" : ""}`}>{Number(d.slice(8))}</div>
                      <div className="space-y-0.5">
                        {items.slice(0, 4).map((it, i) => (
                          <div key={i} className={`truncate rounded px-1 ${chip(it)}`} title={it.label}>
                            {it.label}
                          </div>
                        ))}
                        {items.length > 4 && <div className="text-gray-500">+{items.length - 4}</div>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <section className="rounded-xl border border-gray-200 p-4 text-sm">
          <h3 className="font-semibold">{formatDate(selected)}</h3>
          {(byDate.get(selected) ?? []).length === 0 ? (
            <p className="text-gray-500">이 날은 외부강사 수업·행사가 없습니다.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {(byDate.get(selected) ?? []).map((it, i) => (
                <li key={i}>
                  <span className={`rounded px-1.5 ${chip(it)}`}>{it.kind === "off" ? `쉬는 날: ${it.label}` : it.label}</span>
                  {it.details.map((line, k) => (
                    <div key={k} className="ml-2 text-gray-600">
                      {line}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
