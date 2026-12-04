"use client";

// [보결] 탭 아래 '보결 기록 정리': 월별 집계(수당 정산용 엑셀)와 나이스 입력용 목록 (12/4 사용자)
import { useState } from "react";
import * as XLSX from "xlsx";
import { monthlyTally, neisEntryRows, setNeisDone, tallySheets } from "@/lib/substitute/report";
import type { SchoolData, SubRules, SubstituteData } from "@/lib/types";

const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 그 날짜가 든 주의 월요일~금요일 */
function weekOf(date: string): [string, string] {
  const d = new Date(`${date}T00:00:00`);
  const mon = new Date(d);
  mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const fri = new Date(mon);
  fri.setDate(mon.getDate() + 4);
  const s = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return [s(mon), s(fri)];
}

function download(sheets: { name: string; rows: (string | number)[][] }[], fileName: string) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name);
  XLSX.writeFile(wb, fileName);
}

export function SubRecords(props: {
  data: SchoolData;
  sub: SubstituteData;
  rules: SubRules;
  date: string;
  canEdit: boolean;
  busy: boolean;
  onSave: (next: SubstituteData) => void;
}) {
  const [tab, setTab] = useState<"neis" | "month">("neis");
  return (
    <details open className="rounded-xl border border-gray-200 p-5 print:hidden">
      <summary className="cursor-pointer font-semibold">
        📊 보결 기록 정리 <span className="text-sm font-normal text-gray-600">— 나이스 입력용 목록 · 월별 집계(수당 정산 엑셀)</span>
      </summary>
      <p className="mt-2 text-sm text-gray-600">
        나이스는 보결을 <b>기록</b>하는 곳이고, 이 프로그램은 <b>누가 들어갈지 정하는</b> 곳입니다. 정한 결과를 나이스에 옮겨 적기 쉽게, 따로 만들던
        보결 대장은 만들 필요 없게 정리해 드립니다.
      </p>
      <div className="mt-3 flex gap-2">
        {(
          [
            ["neis", "📝 나이스 입력용"],
            ["month", "📊 월별 집계"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium ${tab === k ? "bg-blue-600 text-white" : "border border-gray-300 hover:bg-gray-50"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3">{tab === "neis" ? <NeisList {...props} /> : <MonthTally {...props} />}</div>
    </details>
  );
}

function NeisList({ data, sub, date, canEdit, busy, onSave }: Parameters<typeof SubRecords>[0]) {
  const [[from, to], setRange] = useState<[string, string]>(() => weekOf(date));
  const [onlyTodo, setOnlyTodo] = useState(false);
  const all = neisEntryRows(data, sub, from, to);
  const rows = onlyTodo ? all.filter((r) => !r.assignment.neisDone) : all;
  const todo = all.filter((r) => !r.assignment.neisDone);
  const month = date.slice(0, 7);

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <input type="date" value={from} onChange={(e) => e.target.value && setRange([e.target.value, to < e.target.value ? e.target.value : to])} className="rounded border border-gray-300 px-2 py-1" />
        ~
        <input type="date" value={to} min={from} onChange={(e) => e.target.value && setRange([from, e.target.value])} className="rounded border border-gray-300 px-2 py-1" />
        <button className="rounded border border-gray-300 px-2 py-1 hover:bg-gray-50" onClick={() => setRange(weekOf(date))}>
          이번 주
        </button>
        <button className="rounded border border-gray-300 px-2 py-1 hover:bg-gray-50" onClick={() => setRange([`${month}-01`, `${month}-31`])}>
          이번 달
        </button>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={onlyTodo} onChange={(e) => setOnlyTodo(e.target.checked)} />
          아직 안 옮긴 것만
        </label>
        <span className="flex-1" />
        <span className={todo.length ? "font-medium text-amber-700" : "text-green-700"}>
          {all.length === 0 ? "" : todo.length ? `나이스에 옮길 것 ${todo.length}건 / ${all.length}건` : `✓ ${all.length}건 모두 옮김`}
        </span>
      </div>
      {all.length === 0 ? (
        <p className="rounded-lg bg-gray-50 p-3 text-gray-600">이 기간에 배정한 보결이 없습니다.</p>
      ) : (
        <>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-white text-xs text-gray-500">
                <tr>
                  <th className="py-1 pr-2">나이스 입력함</th>
                  <th className="py-1 pr-2">날짜</th>
                  <th className="py-1 pr-2">반</th>
                  <th className="py-1 pr-2">교시</th>
                  <th className="py-1 pr-2">과목</th>
                  <th className="py-1 pr-2">결근 → 보결</th>
                  <th className="py-1">사유</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const newDay = i === 0 || rows[i - 1].date !== r.date;
                  return (
                    <tr key={r.assignment.id} className={`${newDay ? "border-t-2 border-gray-300" : "border-t"} ${r.assignment.neisDone ? "text-gray-400" : ""}`}>
                      <td className="py-1 pr-2">
                        <input
                          type="checkbox"
                          className="h-5 w-5"
                          disabled={!canEdit || busy}
                          checked={!!r.assignment.neisDone}
                          onChange={(e) => onSave(setNeisDone(sub, [r.assignment.id], e.target.checked))}
                        />
                      </td>
                      <td className="py-1 pr-2">{newDay ? `${short(r.date)}(${r.weekday})` : ""}</td>
                      <td className="py-1 pr-2 font-medium">{r.classId}</td>
                      <td className="py-1 pr-2">{r.period}교시</td>
                      <td className="py-1 pr-2">{r.subject}</td>
                      <td className="py-1 pr-2">
                        {r.absentName} → <b>{r.subName}</b>
                      </td>
                      <td className="py-1 text-gray-600">{r.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && todo.length > 0 && (
              <button
                disabled={busy}
                className="rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
                onClick={() => {
                  if (confirm(`이 기간 ${todo.length}건을 모두 '나이스 입력함'으로 표시할까요?`)) onSave(setNeisDone(sub, todo.map((r) => r.assignment.id), true));
                }}
              >
                보이는 것 모두 입력함으로
              </button>
            )}
            <button
              className="rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
              onClick={() =>
                download(
                  [
                    {
                      name: "나이스 입력용",
                      rows: [
                        ["날짜", "요일", "반", "교시", "과목", "결근 선생님", "보결 선생님", "사유", "나이스 입력함"],
                        ...all.map((r) => [r.date, r.weekday, r.classId, r.period, r.subject, r.absentName, r.subName, r.reason, r.assignment.neisDone ? "✓" : ""]),
                      ],
                    },
                  ],
                  `보결_나이스입력용_${from}_${to}.xlsx`,
                )
              }
            >
              ⬇ 엑셀로 받기
            </button>
            <span className="text-xs text-gray-500">날짜 → 반 → 교시 순입니다. 나이스 시간표에 반별로 옮겨 적은 뒤 체크하세요.</span>
          </div>
        </>
      )}
    </div>
  );
}

function MonthTally({ data, sub, rules, date }: Parameters<typeof SubRecords>[0]) {
  const [month, setMonth] = useState(date.slice(0, 7));
  const tally = monthlyTally(data, sub, rules, month);
  const total = tally.reduce((s, t) => s + t.month, 0);
  const [y, m] = month.split("-");
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rounded border border-gray-300 px-2 py-1" />
        <span>
          {y}년 {Number(m)}월 보결 <b>{total}교시</b> · 선생님 {tally.length}명
        </span>
        <span className="flex-1" />
        {tally.length > 0 && (
          <button
            className="rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700"
            onClick={() => download(tallySheets(tally, month, rules.countFrom), `보결집계_${month}.xlsx`)}
          >
            ⬇ 엑셀로 받기 (수당 정산용)
          </button>
        )}
      </div>
      {tally.length === 0 ? (
        <p className="rounded-lg bg-gray-50 p-3 text-gray-600">이 달에 배정한 보결이 없습니다.</p>
      ) : (
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-white text-xs text-gray-500">
              <tr>
                <th className="py-1 pr-2">선생님</th>
                <th className="py-1 pr-2">{Number(m)}월</th>
                <th className="py-1 pr-2">누적({short(rules.countFrom)}부터)</th>
                <th className="py-1">날짜·교시</th>
              </tr>
            </thead>
            <tbody>
              {tally.map((t) => (
                <tr key={t.teacherId} className="border-t align-top">
                  <td className="py-1 pr-2 font-medium">{t.name}</td>
                  <td className="py-1 pr-2">
                    <b>{t.month}</b>교시
                  </td>
                  <td className="py-1 pr-2 text-gray-600">{t.total}교시</td>
                  <td className="py-1 text-xs text-gray-600">{t.rows.map((r) => `${short(r.date)}(${r.weekday}) ${r.period}교시 ${r.classId}`).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500">
        보결 횟수는 교시 단위입니다. 엑셀에는 &lsquo;선생님별&rsquo;과 &lsquo;보결 기록&rsquo;(날짜·교시·반·결근·사유·보결) 두 장이 들어 있습니다.
      </p>
    </div>
  );
}
