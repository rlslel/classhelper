"use client";

// [🏠 홈] 탭 (12/3 사용자가 고른 B안 '오늘 요약 홈형'):
// 인사 → 오늘 숫자 카드 4개 → 큰 단추 3개 → 오늘 보결 현황 표 → 이번 주 일정
import { useMemo, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { buildMessage, formatDate, periodLabel, setSubDate } from "@/app/_components/SubstituteTab";
import { addDays, mondayOf } from "@/lib/scheduler/dates";
import { withEscorts } from "@/lib/scheduler/events";
import { neededSlots, offDayOf } from "@/lib/substitute/availability";
import { rankSlots } from "@/lib/substitute/ranking";
import { nextSchoolDay, resolveSubRules, todayString, weekdayOf } from "@/lib/substitute/rules";

type Go = (tab: "sub" | "calendar") => void;

interface WeekItem {
  date: string;
  kind: "external" | "event" | "off";
  text: string;
}

const chip = "inline-flex items-center rounded-full px-3 py-0.5 text-sm font-semibold";

export function HomeTab({ onGo }: { onGo: Go }) {
  const { session } = useApp();
  const loaded = session?.loaded;
  const isAdmin = session?.role?.kind === "admin";
  const offDates = useMemo(() => (loaded?.data.calendar ?? []).map((d) => d.date), [loaded]);
  const [date, setDate] = useState(() => nextSchoolDay(todayString(), offDates));
  const [copied, setCopied] = useState(false);

  const data = loaded?.data;
  const sub = useMemo(() => (loaded ? withEscorts(loaded.sub, loaded.events ?? [], loaded.data) : undefined), [loaded]);
  const rules = useMemo(() => (data ? resolveSubRules(data) : null), [data]);
  const changes = useMemo(() => loaded?.changes ?? [], [loaded]);
  const slots = useMemo(() => (data && sub ? neededSlots(data, sub, date, changes) : []), [data, sub, date, changes]);
  const rankings = useMemo(() => (data && sub && rules ? rankSlots(data, sub, rules, slots, changes) : []), [data, sub, rules, slots, changes]);

  // 이번 주(월~금) 외부강사·행사·쉬는 날
  const week = useMemo(() => {
    if (!loaded || !data) return { items: [] as WeekItem[], externalCount: 0, eventCount: 0, externalText: "", eventText: "" };
    const mon = mondayOf(date);
    const days = [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
    const inWeek = (d: string) => days.includes(d);
    const items: WeekItem[] = [];
    const byProgram = new Map<string, number>();
    for (const g of Object.values(loaded.grades)) {
      for (const p of g.programs) {
        // 같은 날 같은 프로그램은 한 줄로 (반 목록)
        const perDay = new Map<string, string[]>();
        for (const s of p.sessions.filter((x) => inWeek(x.date))) {
          perDay.set(s.date, [...(perDay.get(s.date) ?? []), s.classId]);
          byProgram.set(`${p.grade}학년 ${p.name}`, (byProgram.get(`${p.grade}학년 ${p.name}`) ?? 0) + 1);
        }
        for (const [d, classes] of perDay)
          items.push({ date: d, kind: "external", text: `${p.grade}학년 ${p.name} · ${[...new Set(classes)].join(", ")}` });
      }
    }
    const events = (loaded.events ?? []).filter((e) => e.dates.some(inWeek));
    for (const e of events)
      for (const d of e.dates.filter(inWeek))
        items.push({
          date: d,
          kind: "event",
          text: `${e.grade}학년 ${e.name} (${e.periods.length ? `${e.periods[0]}~${e.periods[e.periods.length - 1]}교시` : "하루 전체"})`,
        });
    for (const o of data.calendar ?? []) if (inWeek(o.date)) items.push({ date: o.date, kind: "off", text: o.name });
    items.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
    const externalCount = [...byProgram.values()].reduce((a, b) => a + b, 0);
    return {
      items,
      externalCount,
      eventCount: events.length,
      externalText: [...byProgram.entries()].map(([k, n]) => `${k} ${n}`).join(" · "),
      eventText: events[0] ? `${formatDate(events[0].dates.find(inWeek)!)} ${events[0].grade}학년 ${events[0].name}` : "",
    };
  }, [loaded, data, date]);

  if (!data || !sub || !rules) return null;
  const nameOf = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? "(알 수 없음)";
  const absences = sub.absences.filter((a) => a.date === date);
  const absentNames = [...new Set(absences.map((a) => nameOf(a.teacherId)))];
  const assigned = slots.filter((s) => s.assignment).length;
  const left = slots.length - assigned;
  const off = offDayOf(data, date);
  const weekend = weekdayOf(date) === null;
  const isToday = date === todayString();
  // 고른 날이 이번 주가 아니면 "12월 7일(월) 주"
  const weekLabel = mondayOf(date) === mondayOf(todayString()) ? "이번 주" : `${formatDate(mondayOf(date))} 주`;
  const dayText = `${formatDate(date).replace("(", " ").replace(")", "요일")}`;

  const goSub = () => {
    setSubDate(date);
    onGo("sub");
  };
  const moveDay = (dir: 1 | -1) => {
    let d = addDays(date, dir);
    for (let i = 0; i < 10 && (weekdayOf(d) === null || offDates.includes(d)); i++) d = addDays(d, dir);
    setDate(d);
  };

  return (
    <div className="space-y-6">
      {/* 인사와 날짜 */}
      <div className="flex flex-wrap items-end justify-between gap-3" data-tour="home-hello">
        <div>
          <h2 className="text-3xl font-bold">안녕하세요{isAdmin ? ", 교감 선생님" : ""} 👋</h2>
          <p className="mt-1 text-xl text-gray-600">
            {isToday ? "오늘은" : "고른 날은"} <b className="text-gray-900">{dayText}</b>입니다.{" "}
            {off || weekend ? (
              <span>{off ? `${off.name}(쉬는 날)` : "주말"}이라 수업이 없습니다.</span>
            ) : slots.length === 0 ? (
              <span className="text-green-700">보결이 필요한 수업이 없습니다.</span>
            ) : left > 0 ? (
              <span>
                처리할 보결이 <b className="text-red-600">{left}칸</b> 남았습니다.
              </span>
            ) : (
              <span className="text-green-700">보결을 모두 배정했습니다. ✓</span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => moveDay(-1)} className="rounded-xl border-2 border-gray-300 bg-white px-4 py-2 font-semibold hover:bg-gray-50">
            ◀ 이전 날
          </button>
          {!isToday && (
            <button
              onClick={() => setDate(nextSchoolDay(todayString(), offDates))}
              className="rounded-xl border-2 border-gray-300 bg-white px-4 py-2 font-semibold hover:bg-gray-50"
            >
              오늘
            </button>
          )}
          <button onClick={() => moveDay(1)} className="rounded-xl border-2 border-gray-300 bg-white px-4 py-2 font-semibold hover:bg-gray-50">
            다음 날 ▶
          </button>
        </div>
      </div>

      {/* 숫자 카드 4개 */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-tour="home-stats">
        <StatCard label="결근·출장" value={absentNames.length} unit="명" sub={absentNames.join(", ") || "없음"} onClick={goSub} />
        <StatCard
          label="보결 남음"
          value={left}
          unit="칸"
          sub={slots.length ? `${slots.length}칸 중 ${assigned}칸 배정` : "보결 필요 없음"}
          tone={left > 0 ? "red" : "green"}
          onClick={goSub}
        />
        <StatCard label={`${weekLabel} 외부강사`} value={week.externalCount} unit="회" sub={week.externalText || "없음"} onClick={() => onGo("calendar")} />
        <StatCard label={`${weekLabel} 행사`} value={week.eventCount} unit="건" sub={week.eventText || "없음"} onClick={() => onGo("calendar")} />
      </div>

      {/* 큰 단추 3개 */}
      <div className="grid gap-4 md:grid-cols-3" data-tour="home-actions">
        <BigButton
          primary
          title={isAdmin ? "🙋 결근 넣고 보결 배정하기" : "🙋 보결 현황 보기"}
          sub={isAdmin ? (left > 0 ? `남은 ${left}칸을 순번대로 추천합니다` : "결근을 넣으면 비어 있는 선생님을 찾아 줍니다") : "날짜별 보결 배정을 봅니다"}
          onClick={goSub}
        />
        <BigButton
          title={copied ? "📋 복사했습니다 ✓" : "📋 보결 안내 문구 복사"}
          sub={slots.length ? "메신저에 붙여 보내세요" : "이 날은 보낼 보결이 없습니다"}
          onClick={async () => {
            if (!slots.length) return;
            try {
              await navigator.clipboard.writeText(buildMessage(date, slots, nameOf));
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              alert("복사하지 못했습니다. 브라우저에서 클립보드 사용을 허용해 주세요.");
            }
          }}
        />
        <BigButton title="📆 이번 달 일정 보기" sub="전 학년 외부강사·행사 달력" onClick={() => onGo("calendar")} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        {/* 오늘 보결 현황 */}
        <section className="rounded-2xl border-2 border-gray-200 bg-white p-5" data-tour="home-table">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xl font-bold">{isToday ? "오늘" : formatDate(date)} 보결 현황</h3>
            <button onClick={goSub} className="text-base font-semibold text-blue-700 hover:underline">
              보결 화면으로 ▶
            </button>
          </div>
          {slots.length === 0 ? (
            <p className="rounded-xl bg-gray-50 p-4 text-base text-gray-600">
              {absences.length ? "결근한 선생님의 수업이 없습니다." : "이 날 입력된 결근이 없습니다."}
              {isAdmin && (
                <>
                  <br />
                  결근이 생기면 위의 <b>[🙋 결근 넣고 보결 배정하기]</b>를 누르세요.
                </>
              )}
            </p>
          ) : (
            <table className="w-full text-base">
              <thead>
                <tr className="text-left text-sm text-gray-500">
                  <th className="py-1.5 pr-2">교시</th>
                  <th className="pr-2">반 · 교과</th>
                  <th className="pr-2">결근</th>
                  <th>보결</th>
                </tr>
              </thead>
              <tbody>
                {slots.map((s, si) => {
                  const rec = s.assignment ? null : rankings[si]?.find((c) => c.recommended);
                  return (
                    <tr key={`${s.period}-${s.classId}`} className="border-t border-gray-200">
                      <td className="py-2.5 pr-2">{periodLabel(s)}</td>
                      <td className="pr-2">
                        {s.classId} {s.subject}
                      </td>
                      <td className="pr-2">{nameOf(s.absentTeacherId)}</td>
                      <td>
                        {s.assignment ? (
                          <span className={`${chip} bg-green-50 text-green-800`}>✓ {nameOf(s.assignment.subTeacherId)}</span>
                        ) : (
                          <span className={`${chip} bg-red-50 text-red-700`}>아직{rec ? ` · 추천 ${rec.teacher.displayName}` : " · 빈 선생님 없음"}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {/* 이번 주 일정 */}
        <section className="rounded-2xl border-2 border-gray-200 bg-white p-5" data-tour="home-week">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xl font-bold">{weekLabel} 일정</h3>
            <button onClick={() => onGo("calendar")} className="text-base font-semibold text-blue-700 hover:underline">
              달력으로 ▶
            </button>
          </div>
          {week.items.length === 0 ? (
            <p className="rounded-xl bg-gray-50 p-4 text-base text-gray-600">{weekLabel}에는 외부강사·행사·쉬는 날이 없습니다.</p>
          ) : (
            <ul className="space-y-2.5">
              {week.items.map((it, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 text-base">
                  <span className={`${chip} min-w-[88px] justify-center bg-gray-100 text-gray-700`}>{formatDate(it.date)}</span>
                  <span
                    className={`${chip} ${
                      it.kind === "external" ? "bg-red-50 text-red-700" : it.kind === "event" ? "bg-violet-50 text-violet-700" : "bg-gray-100 text-gray-700"
                    }`}
                  >
                    {it.kind === "external" ? "외부강사" : it.kind === "event" ? "행사" : "쉬는 날"}
                  </span>
                  <span>{it.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function StatCard(props: { label: string; value: number; unit: string; sub: string; tone?: "red" | "green"; onClick: () => void }) {
  const tone =
    props.tone === "red" && props.value > 0
      ? "border-red-300 bg-red-50 text-red-700"
      : props.tone === "green"
        ? "border-green-300 bg-green-50 text-green-800"
        : "border-gray-200 bg-white";
  return (
    <button onClick={props.onClick} className={`rounded-2xl border-2 p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md ${tone}`}>
      <div className={props.tone ? "" : "text-gray-600"}>{props.label}</div>
      <div className="text-4xl font-extrabold">
        {props.value}
        <span className="ml-0.5 text-xl font-bold">{props.unit}</span>
      </div>
      <div className={`mt-1 truncate text-sm ${props.tone ? "" : "text-gray-600"}`} title={props.sub}>
        {props.sub}
      </div>
    </button>
  );
}

function BigButton(props: { title: string; sub: string; primary?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      className={`rounded-2xl border-2 px-6 py-5 text-left transition hover:-translate-y-0.5 hover:shadow-md ${
        props.primary ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700" : "border-gray-300 bg-white hover:bg-gray-50"
      }`}
    >
      <div className="text-xl font-bold">{props.title}</div>
      <div className={`mt-0.5 text-base ${props.primary ? "text-blue-50" : "text-gray-600"}`}>{props.sub}</div>
    </button>
  );
}
