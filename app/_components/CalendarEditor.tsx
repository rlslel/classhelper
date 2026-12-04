"use client";

// [설정] 학사일정(쉬는 날): 나이스에서 불러오기 + 직접 추가·삭제 (교감)
import { useState } from "react";
import { useApp } from "@/app/AppProvider";
import { SchoolSearch } from "@/app/_components/SchoolSearch";
import { formatDate } from "@/app/_components/SubstituteTab";
import { schoolDays } from "@/lib/scheduler/dates";
import {
  BUILTIN_NEIS_KEY,
  fetchOffDays,
  mergeOffDays,
  schoolYearRange,
  type SchoolHit,
} from "@/lib/neis";
import type { OffDay, School, SchoolData } from "@/lib/types";

const btn =
  "rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50";

export function CalendarEditor({
  data,
  canEdit,
}: {
  data: SchoolData;
  canEdit: boolean;
}) {
  const { saveSchool, busy } = useApp();
  const saved = data.calendar ?? [];
  const [days, setDays] = useState<OffDay[]>(saved);
  const [school, setSchool] = useState<School>(data.school);
  // 저장하거나 다시 읽어서 파일이 바뀌면 편집 값도 새로 맞춘다
  const savedJson = JSON.stringify([saved, data.school]);
  const [baseJson, setBaseJson] = useState(savedJson);
  if (baseJson !== savedJson) {
    setBaseJson(savedJson);
    setDays(saved);
    setSchool(data.school);
  }
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [label, setLabel] = useState("");
  const [connecting, setConnecting] = useState(false);
  const dirty = JSON.stringify([days, school]) !== savedJson;
  const key = school.neisKey || BUILTIN_NEIS_KEY;

  async function loadFromNeis() {
    if (!school.neis) return;
    setLoading(true);
    setNotice(null);
    try {
      const { from, to } = schoolYearRange(school.schoolYear);
      const fetched = await fetchOffDays(
        school.neis.officeCode,
        school.neis.schoolCode,
        from,
        to,
        key,
      );
      setDays((cur) => mergeOffDays(cur, fetched));
      setNotice(
        fetched.length
          ? `나이스에서 쉬는 날 ${fetched.length}일을 불러왔습니다 (${school.schoolYear}학년도). 확인 후 [학사일정 저장]을 눌러 주세요.`
          : "나이스에 등록된 쉬는 날이 없습니다. 학교에서 나이스에 학사일정을 입력했는지 확인해 주세요.",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  function addManual() {
    if (!from || !label.trim()) return;
    const dates = schoolDays(from, to && to >= from ? to : from);
    const existing = new Set(days.map((d) => d.date));
    const added = dates
      .filter((d) => !existing.has(d))
      .map((date) => ({ date, name: label.trim(), source: "manual" as const }));
    setDays((cur) =>
      [...cur, ...added].sort((a, b) => a.date.localeCompare(b.date)),
    );
    setNotice(
      added.length
        ? `${added.length}일을 추가했습니다 (주말 제외).`
        : "추가할 평일이 없습니다.",
    );
    setFrom("");
    setTo("");
    setLabel("");
  }

  // 달마다 묶기
  const byMonth = new Map<string, OffDay[]>();
  for (const d of days)
    byMonth.set(d.date.slice(0, 7), [
      ...(byMonth.get(d.date.slice(0, 7)) ?? []),
      d,
    ]);

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            학사일정 (쉬는 날 {days.length}일)
          </h2>
          <p className="text-sm text-gray-600">
            학교 전체가 수업하지 않는 날입니다. 외부강사 자동 배정은 이 날을
            피하고, [보결] 탭은 이 날을 &lsquo;수업 없는 날&rsquo;로 보여
            줍니다. (학년별 행사는 학년 탭에서)
          </p>
        </div>
        {canEdit && (
          <button
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={!dirty || busy}
            onClick={async () => {
              if (await saveSchool({ ...data, school, calendar: days }))
                setNotice("학사일정을 저장했습니다.");
            }}
          >
            학사일정 저장
          </button>
        )}
      </div>
      {notice && (
        <p className="rounded-lg bg-blue-50 p-2 text-sm text-blue-800">
          {notice}
        </p>
      )}
      {canEdit && (
        <div className="space-y-3 rounded-lg bg-gray-50 p-3 text-sm">
          <div className="font-medium">나이스에서 불러오기</div>
          {school.neis && !connecting ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-gray-700">
                ✅ 나이스 학교 연결됨{" "}
                <span className="text-xs text-gray-500">
                  (학교 코드 {school.neis.schoolCode})
                </span>
              </span>
              <button className={btn} disabled={loading} onClick={loadFromNeis}>
                {loading
                  ? "불러오는 중…"
                  : `${school.schoolYear}학년도 학사일정 불러오기`}
              </button>
              <button
                className="text-xs text-gray-500 underline"
                onClick={() => setConnecting(true)}
              >
                다른 학교로 바꾸기
              </button>
            </div>
          ) : (
            <div>
              <p className="mb-1 text-gray-600">
                우리 학교를 찾아 연결하면 학사일정을 불러올 수 있습니다.
              </p>
              <SchoolSearch
                selected={null}
                apiKey={key}
                onSelect={(hit: SchoolHit | null) => {
                  if (!hit) return;
                  setSchool((s) => ({
                    ...s,
                    neis: {
                      officeCode: hit.officeCode,
                      schoolCode: hit.schoolCode,
                    },
                  }));
                  setConnecting(false);
                  setNotice(
                    `${hit.name}과(와) 연결했습니다. [학사일정 불러오기] → [학사일정 저장]을 눌러 주세요.`,
                  );
                }}
              />
            </div>
          )}
          {!key && (
            <p className="text-amber-700">
              이 프로그램에는 나이스 인증키가 없습니다. 아래에 우리 학교
              인증키를 넣거나 쉬는 날을 직접 추가해 주세요.
            </p>
          )}
          <details>
            <summary className="cursor-pointer text-xs text-gray-500">
              우리 학교 나이스 인증키 넣기 (불러오기가 안 될 때만)
            </summary>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={school.neisKey ?? ""}
                onChange={(e) =>
                  setSchool((s) => ({
                    ...s,
                    neisKey: e.target.value.trim() || undefined,
                  }))
                }
                placeholder="open.neis.go.kr 에서 받은 인증키"
                className="w-72 rounded border border-gray-300 px-2 py-1"
                autoComplete="off"
              />
              <span className="text-xs text-gray-500">
                학교 폴더의 학교설정.json 에만 저장됩니다.
              </span>
            </div>
          </details>
        </div>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-gray-50 p-3 text-sm">
          <span className="w-full font-medium">
            직접 추가 (개교기념일·재량휴업일·방학 등)
          </span>
          <label>
            <span className="block text-xs text-gray-500">시작일</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded border border-gray-300 px-2 py-1"
            />
          </label>
          <label>
            <span className="block text-xs text-gray-500">
              종료일 (하루면 비움)
            </span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded border border-gray-300 px-2 py-1"
            />
          </label>
          <label>
            <span className="block text-xs text-gray-500">이름</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="예: 개교기념일"
              className="w-40 rounded border border-gray-300 px-2 py-1"
            />
          </label>
          <button
            className={btn}
            disabled={!from || !label.trim()}
            onClick={addManual}
          >
            추가
          </button>
        </div>
      )}
      <OffDayCalendar
        days={days}
        schoolYear={school.schoolYear}
        canEdit={canEdit}
        onRemove={(date) =>
          setDays((cur) => cur.filter((x) => x.date !== date))
        }
        onAdd={(date, name) =>
          setDays((cur) =>
            [
              ...cur.filter((x) => x.date !== date),
              { date, name, source: "manual" as const },
            ].sort((a, b) => a.date.localeCompare(b.date)),
          )
        }
      />
      {days.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-600">
            목록으로 보기 ({days.length}일)
          </summary>
          <div className="mt-2 grid max-h-96 gap-3 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {[...byMonth.entries()].map(([month, list]) => (
              <div
                key={month}
                className="rounded-lg border border-gray-200 p-2"
              >
                <div className="mb-1 text-sm font-semibold">
                  {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월{" "}
                  <span className="font-normal text-gray-500">
                    ({list.length}일)
                  </span>
                </div>
                <ul className="space-y-0.5 text-sm">
                  {list.map((d) => (
                    <li key={d.date} className="flex items-center gap-2">
                      <span className="w-24 shrink-0 text-gray-600">
                        {formatDate(d.date).replace(/^\d+월 /, "")}
                      </span>
                      <span className="flex-1 truncate" title={d.name}>
                        {d.name}
                      </span>
                      <span
                        className={`rounded px-1 text-[10px] ${d.source === "neis" ? "bg-gray-100 text-gray-500" : "bg-blue-100 text-blue-700"}`}
                      >
                        {d.source === "neis" ? "나이스" : "직접"}
                      </span>
                      {canEdit && (
                        <button
                          onClick={() =>
                            setDays((cur) =>
                              cur.filter((x) => x.date !== d.date),
                            )
                          }
                          className="text-gray-400 hover:text-red-600"
                          title="지우기"
                        >
                          ✕
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      )}{" "}
    </section>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

/** 학사일정 달력: 한 달씩 넘겨 보며 쉬는 날을 칸에 표시. 날짜를 눌러 쉬는 날을 넣고 뺀다 (12/4 사용자) */
function OffDayCalendar({
  days,
  schoolYear,
  canEdit,
  onAdd,
  onRemove,
}: {
  days: OffDay[];
  schoolYear: number;
  canEdit: boolean;
  onAdd: (date: string, name: string) => void;
  onRemove: (date: string) => void;
}) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  // 학년도 = 3월 ~ 다음 해 2월
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = ((i + 2) % 12) + 1;
    return `${m >= 3 ? schoolYear : schoolYear + 1}-${pad(m)}`;
  });
  const today = new Date();
  const thisMonth = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
  const [month, setMonth] = useState(() =>
    months.includes(thisMonth) ? thisMonth : months[0],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState("");

  const [y, m] = month.split("-").map(Number);
  const firstDow = new Date(y, m - 1, 1).getDay();
  const lastDay = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: lastDay }, (_, i) => `${month}-${pad(i + 1)}`),
  ];
  while (cells.length % 7) cells.push(null);
  const move = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    setPicked(null);
  };
  const pickedOff = picked ? byDate.get(picked) : undefined;
  const countIn = (mm: string) =>
    days.filter((d) => d.date.startsWith(mm)).length;

  return (
    <div className="space-y-3">
      {/* 달 고르기 (학년도 3월 ~ 2월) */}
      <div className="flex flex-wrap gap-1">
        {months.map((mm) => (
          <button
            key={mm}
            onClick={() => {
              setMonth(mm);
              setPicked(null);
            }}
            className={`rounded-lg border px-2 py-1 text-sm ${
              mm === month
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-gray-200 hover:bg-gray-50"
            }`}
          >
            {Number(mm.slice(5))}월
            {countIn(mm) > 0 && (
              <span
                className={`ml-1 text-xs ${mm === month ? "text-blue-100" : "text-red-600"}`}
              >
                {countIn(mm)}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-gray-200">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <button className={btn} onClick={() => move(-1)} aria-label="이전 달">
            ◀
          </button>
          <div className="text-lg font-semibold">
            {y}년 {m}월{" "}
            <span className="text-sm font-normal text-gray-500">
              쉬는 날 {countIn(month)}일
            </span>
          </div>
          <button className={btn} onClick={() => move(1)} aria-label="다음 달">
            ▶
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-sm">
          {DOW.map((d, i) => (
            <div
              key={d}
              className={`border-b py-1 font-medium ${i === 0 ? "text-red-600" : i === 6 ? "text-blue-600" : "text-gray-600"}`}
            >
              {d}
            </div>
          ))}
          {cells.map((date, i) => {
            if (!date)
              return (
                <div
                  key={`e${i}`}
                  className="min-h-16 border-b border-r border-gray-100 bg-gray-50/50 last:border-r-0"
                />
              );
            const dow = i % 7;
            const weekend = dow === 0 || dow === 6;
            const off = byDate.get(date);
            return (
              <button
                key={date}
                disabled={weekend}
                onClick={() => {
                  setPicked(date === picked ? null : date);
                  setName("");
                }}
                className={`flex min-h-16 flex-col items-stretch border-b border-r border-gray-100 p-1 text-left ${dow === 6 ? "border-r-0" : ""} ${
                  weekend
                    ? "cursor-default bg-gray-50"
                    : off
                      ? off.source === "neis"
                        ? "bg-red-50 hover:bg-red-100"
                        : "bg-blue-50 hover:bg-blue-100"
                      : "hover:bg-gray-50"
                } ${picked === date ? "ring-2 ring-inset ring-blue-500" : ""}`}
              >
                <span
                  className={`text-sm ${dow === 0 || off ? "font-semibold text-red-600" : dow === 6 ? "text-blue-600" : "text-gray-700"}`}
                >
                  {Number(date.slice(8))}
                </span>
                {off && (
                  <span
                    className={`mt-0.5 line-clamp-2 text-xs leading-tight ${off.source === "neis" ? "text-red-700" : "text-blue-700"}`}
                  >
                    {off.name}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-gray-500">
        <span className="mr-1 inline-block h-3 w-3 rounded-sm bg-red-100 align-middle" />{" "}
        나이스에서 불러온 쉬는 날 ·{" "}
        <span className="mr-1 inline-block h-3 w-3 rounded-sm bg-blue-100 align-middle" />{" "}
        직접 넣은 쉬는 날
        {canEdit && " · 날짜를 누르면 쉬는 날을 넣거나 뺄 수 있습니다"}
      </p>

      {picked && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-3 text-sm">
          <b>{formatDate(picked)}</b>
          {pickedOff ? (
            <>
              <span>
                {pickedOff.name}{" "}
                <span className="text-xs text-gray-500">
                  ({pickedOff.source === "neis" ? "나이스" : "직접"})
                </span>
              </span>
              {canEdit && (
                <button
                  className={btn}
                  onClick={() => {
                    onRemove(picked);
                    setPicked(null);
                  }}
                >
                  쉬는 날에서 빼기
                </button>
              )}
            </>
          ) : canEdit ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                onAdd(picked, name.trim());
                setPicked(null);
              }}
            >
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 재량휴업일"
                className="w-40 rounded border border-gray-300 px-2 py-1"
              />
              <button type="submit" className={btn} disabled={!name.trim()}>
                쉬는 날로 넣기
              </button>
            </form>
          ) : (
            <span className="text-gray-500">수업하는 날</span>
          )}
        </div>
      )}
      {canEdit && (
        <p className="text-xs text-gray-500">
          넣고 뺀 뒤에는 위의 [학사일정 저장]을 눌러야 학교 폴더에 저장됩니다.
        </p>
      )}
    </div>
  );
}
