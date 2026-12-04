"use client";

// 교사 명단의 시수 확인: 위쪽 요약, 선생님을 누르면 펼쳐지는 한 주 시간표와 칸 고치기 (12/4 사용자)
import { useState } from "react";
import { useApp } from "@/app/AppProvider";
import { classHourChecks, fixBaseCell, slotLabel, type TeacherHourCheck } from "@/lib/timetable/hoursCheck";
import type { SchoolData, TimetableCell } from "@/lib/types";

const DAYS = ["월", "화", "수", "목", "금"];
const shortDate = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 명단 위 요약: 확인할 선생님 수, 주당 총 시간이 다른 반 */
export function HoursSummary({ data, warnCount }: { data: SchoolData; warnCount: number }) {
  const classes = classHourChecks(data);
  if (warnCount === 0 && classes.length === 0)
    return <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">✓ 시수에서 이상해 보이는 곳이 없습니다.</p>;
  return (
    <div className="space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {warnCount > 0 && (
        <p>
          ⚠ <b>시수를 확인할 선생님 {warnCount}명</b> — ⚠가 붙은 시수를 누르면 그 선생님 시간표가 펼쳐지고, 이상한 칸을 눌러 고칠 수
          있습니다.
        </p>
      )}
      {classes.map((c) => (
        <p key={c.classId}>
          ⚠ {c.classId}반은 주 <b>{c.hours}시간</b>입니다 (같은 학년 다른 반은 대부분 {c.usual}시간)
        </p>
      ))}
      <p className="text-xs text-amber-800">
        학교마다 시수가 달라 정답을 정해 두지 않았습니다. 아는 선생님은 &lsquo;실제 시수&rsquo;에 숫자를 넣으면 다를 때 알려 드립니다.
      </p>
    </div>
  );
}

/** 선생님 한 분의 한 주 시간표 + 칸 고치기 */
export function TeacherWeek({ data, teacherId, check, canEdit }: { data: SchoolData; teacherId: string; check: TeacherHourCheck; canEdit: boolean }) {
  const { saveSchool, busy } = useApp();
  const [picked, setPicked] = useState<TimetableCell | null>(null);
  const nameOf = (id: string | null) => (id ? (data.teachers.find((t) => t.id === id)?.displayName ?? "?") : "");
  const maxP = Math.max(data.school.maxPeriods || 6, ...check.cells.map((c) => c.period));
  const periods = Array.from({ length: maxP }, (_, i) => i + 1).filter((p) => p <= 6 || check.cells.some((c) => c.period === p));
  const clash = new Set(check.clashes);

  async function apply(change: { subject: string; teacherId: string | null } | null) {
    if (!picked) return;
    const ok = await saveSchool(fixBaseCell(data, picked, change));
    if (ok) setPicked(null);
  }

  const homeroom = picked ? data.classes.find((c) => c.id === picked.classId)?.homeroomTeacherId : null;
  return (
    <div className="space-y-2 rounded-lg bg-gray-50 p-3">
      {check.notes.length > 0 && (
        <ul className="space-y-0.5 text-sm text-amber-900">
          {check.notes.map((n) => (
            <li key={n}>⚠ {n}</li>
          ))}
        </ul>
      )}
      <table className="w-full table-fixed border-collapse bg-white text-center text-xs">
        <thead>
          <tr>
            <th className="w-10 border border-gray-200 py-1"></th>
            {DAYS.map((d) => (
              <th key={d} className="border border-gray-200 py-1">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => (
            <tr key={p}>
              <td className="border border-gray-200 py-1 text-gray-500">{p}</td>
              {DAYS.map((_, i) => {
                const list = check.cells.filter((c) => c.weekday === i + 1 && c.period === p);
                return (
                  <td key={i} className="border border-gray-200 p-0.5 align-top">
                    {list.map((c) => {
                      const warn = !!c.alts?.length || clash.has(`${c.weekday}|${c.period}`);
                      const on = picked && picked.classId === c.classId && picked.weekday === c.weekday && picked.period === c.period;
                      return (
                        <button
                          key={c.classId}
                          disabled={!canEdit}
                          onClick={() => setPicked(on ? null : c)}
                          title={canEdit ? "눌러서 고치기" : undefined}
                          className={`block w-full rounded px-0.5 py-1 leading-tight ${
                            on ? "ring-2 ring-blue-500" : ""
                          } ${warn ? "border-2 border-dashed border-amber-500 bg-amber-50" : "hover:bg-gray-100"}`}
                        >
                          <b>{c.classId}</b> {c.subject}
                        </button>
                      );
                    })}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-500">점선 칸 = 2주가 달랐던 칸 또는 같은 시간에 두 반. {canEdit && "칸을 누르면 고칠 수 있습니다."}</p>
      {picked && canEdit && (
        <div className="space-y-2 rounded-lg border border-blue-200 bg-white p-3 text-sm">
          <p>
            <b>
              {picked.classId} {slotLabel(picked)}교시 {picked.subject}
            </b>{" "}
            ({nameOf(picked.teacherId)}) 을(를) 어떻게 할까요?
          </p>
          <div className="flex flex-wrap gap-2">
            {(picked.alts ?? []).map((a) => (
              <button
                key={a.date + a.subject + a.teacherName}
                disabled={busy}
                onClick={() => apply(a.subject ? { subject: a.subject, teacherId: a.teacherId } : null)}
                className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 hover:bg-amber-100"
              >
                {shortDate(a.date)} 주 수업으로: {a.subject ? `${a.subject}${a.teacherName ? ` (${a.teacherName})` : ""}` : "빈 칸"}
              </button>
            ))}
            {homeroom && homeroom !== picked.teacherId && (
              <button
                disabled={busy}
                onClick={() => apply({ subject: picked.subject, teacherId: homeroom })}
                className="rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
              >
                이 반 담임 수업으로 ({nameOf(homeroom)})
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => {
                if (confirm(`${picked.classId} ${slotLabel(picked)}교시를 빈 칸으로 만들까요?`)) apply(null);
              }}
              className="rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
            >
              빈 칸으로
            </button>
            {!!picked.alts?.length && (
              <button
                disabled={busy}
                onClick={() => apply({ subject: picked.subject, teacherId: picked.teacherId })}
                className="rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
              >
                이대로 맞음 (점선 지우기)
              </button>
            )}
            <button className="px-2 py-1.5 text-gray-500 underline" onClick={() => setPicked(null)}>
              취소
            </button>
          </div>
          <p className="text-xs text-gray-500">고치면 기초시간표에 바로 저장됩니다. 다른 칸은 [⚙️ 설정] → 기초시간표에서 다시 올려 고칠 수도 있습니다.</p>
        </div>
      )}
    </div>
  );
}
