"use client";

// [n학년] 탭 아래쪽: 행사(현장체험학습·축제 등) 입력 + 인솔 지원 교사 + 외부강사 겹침 경고 + 전담 결손 목록 (CLAUDE.md §7-3)
import { useMemo, useState } from "react";
import { formatDate } from "@/app/_components/SubstituteTab";
import { sortTeachers, teacherLabel, TYPE_LABELS, TYPE_ORDER } from "@/app/_components/teacherUtils";
import { schoolDays } from "@/lib/scheduler/dates";
import { eventConflicts, eventOverlaps, eventSaveConflicts, makeupItems, type MakeupItem } from "@/lib/scheduler/events";
import { newId, todayString } from "@/lib/substitute/rules";
import type { GradeData, MakeupNote, SchoolData, SchoolEvent } from "@/lib/types";

const btn = "rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";

export function EventsSection(props: {
  grade: number;
  data: SchoolData;
  gradeData: GradeData;
  canEdit: boolean;
  busy: boolean;
  save: (next: GradeData) => Promise<boolean>;
  onReplan: (programId: string) => void;
}) {
  const { grade, data, gradeData, canEdit } = props;
  const events = useMemo(() => gradeData.events ?? [], [gradeData.events]);
  const [editing, setEditing] = useState<SchoolEvent | null>(null);
  const nameOf = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? id;
  const conflicts = useMemo(() => eventConflicts(data, events, gradeData.programs), [data, events, gradeData.programs]);
  // 행사끼리 겹치는 칸 (먼저 등록한 행사로 계산됨)
  const overlaps = useMemo(() => eventOverlaps(data, events), [data, events]);
  const classIds = data.classes.filter((c) => c.grade === grade).map((c) => c.id);

  const saveEvents = async (next: SchoolEvent[]) => props.save({ ...gradeData, events: next });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-5" data-tour="grade-events">
        <div>
          <h2 className="text-lg font-semibold">{grade}학년 행사</h2>
          <p className="text-sm text-gray-600">
            현장체험학습·축제 등. 그 시간 수업은 모두 빠지고(담임은 반과 함께), 빠지는 전담 수업은 아래 &lsquo;전담 결손 목록&rsquo;에 모입니다.
          </p>
        </div>
        {canEdit && !editing && (
          <button className={btnPrimary} onClick={() => setEditing(emptyEvent(grade, classIds))}>
            + 행사 추가
          </button>
        )}
      </div>

      {editing && (
        <EventForm
          key={editing.id}
          initial={editing}
          data={data}
          classIds={classIds}
          otherEvents={events}
          programs={gradeData.programs}
          busy={props.busy}
          onCancel={() => setEditing(null)}
          onSave={async (ev) => {
            const exists = events.some((x) => x.id === ev.id);
            const ok = await saveEvents(exists ? events.map((x) => (x.id === ev.id ? ev : x)) : [...events, ev]);
            if (ok) setEditing(null);
          }}
        />
      )}

      {conflicts.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <b>⚠ 확정된 외부강사 회차가 행사와 겹칩니다 ({conflicts.length}칸)</b>
          <ul className="list-disc pl-5">
            {conflicts.slice(0, 8).map((c, i) => (
              <li key={i}>
                {c.program.name} · {c.classId} · {formatDate(c.date)} {c.period}교시 ↔ {c.eventName}
              </li>
            ))}
            {conflicts.length > 8 && <li>… 외 {conflicts.length - 8}칸</li>}
          </ul>
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-1">
              {[...new Map(conflicts.map((c) => [c.program.id, c.program])).values()].map((p) => (
                <button key={p.id} className={btn} onClick={() => props.onReplan(p.id)}>
                  &lsquo;{p.name}&rsquo; 다시 배정
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {events.length === 0 && !editing && <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">등록된 행사가 없습니다.</p>}

      {events.map((ev) => (
        <article key={ev.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
          <div className="text-sm">
            <div className="font-semibold text-violet-800">🟪 {ev.name}</div>
            <div className="text-gray-700">
              {ev.dates.length === 1 ? formatDate(ev.dates[0]) : `${formatDate(ev.dates[0])} ~ ${formatDate(ev.dates.at(-1)!)} (${ev.dates.length}일)`} ·{" "}
              {ev.periods.length ? `${ev.periods.join("·")}교시` : "하루 전체"} · {ev.classIds.length === classIds.length ? "전체 반" : ev.classIds.join(", ")}
            </div>
            <div className="text-xs text-gray-600">
              인솔 지원: {ev.escortTeacherIds.length ? ev.escortTeacherIds.map(nameOf).join(", ") : "없음"}
            </div>
            {overlaps.get(ev.id)?.map((o) => (
              <div key={o.otherName} className="mt-1 text-xs font-medium text-amber-700">
                ⚠ &lsquo;{o.otherName}&rsquo;과(와) {o.cells}칸이 겹칩니다. 겹친 시간은 먼저 등록한 &lsquo;{o.otherName}&rsquo;으로 계산합니다.
              </div>
            ))}
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <button className={btn} onClick={() => setEditing(ev)}>
                고치기
              </button>
              <button
                className={btn}
                disabled={props.busy}
                onClick={() => confirm(`'${ev.name}' 행사를 지울까요?`) && saveEvents(events.filter((x) => x.id !== ev.id))}
              >
                지우기
              </button>
            </div>
          )}
        </article>
      ))}

      {events.length > 0 && <MakeupList data={data} gradeData={gradeData} events={events} canEdit={canEdit} busy={props.busy} save={props.save} />}
    </section>
  );
}

function emptyEvent(grade: number, classIds: string[]): SchoolEvent {
  return { id: newId("ev"), grade, name: "", dates: [], periods: [], classIds, escortTeacherIds: [] };
}

function EventForm(props: {
  initial: SchoolEvent;
  data: SchoolData;
  classIds: string[];
  /** 이미 있는 행사 (겹치면 저장하지 않는다) */
  otherEvents: SchoolEvent[];
  /** 이 학년 외부강사 프로그램 (확정 회차와 겹치면 저장하지 않는다) */
  programs: GradeData["programs"];
  busy: boolean;
  onCancel: () => void;
  onSave: (ev: SchoolEvent) => void;
}) {
  const { data, classIds } = props;
  const [ev, setEv] = useState(props.initial);
  const [from, setFrom] = useState(props.initial.dates[0] ?? todayString());
  const [to, setTo] = useState(props.initial.dates.length > 1 ? props.initial.dates.at(-1)! : "");
  const set = (patch: Partial<SchoolEvent>) => setEv((x) => ({ ...x, ...patch }));
  const dates = schoolDays(from, to && to >= from ? to : from);
  const max = data.school.maxPeriods;
  // 인솔 지원 후보: 대상 반 담임은 이미 반과 함께 가므로 뺀다
  const ownHomerooms = new Set(data.classes.filter((c) => ev.classIds.includes(c.id)).map((c) => c.homeroomTeacherId));
  const candidates = sortTeachers(data.teachers).filter((t) => !ownHomerooms.has(t.id));
  const problems = [
    !ev.name.trim() && "행사 이름을 넣어 주세요",
    dates.length === 0 && "평일 날짜를 골라 주세요",
    ev.classIds.length === 0 && "대상 반을 골라 주세요",
  ].filter(Boolean) as string[];
  // 12/2 사용자: 다른 행사나 확정된 외부강사 회차와 겹치면 저장하지 않는다
  const clashes = eventSaveConflicts(data, { ...ev, dates }, props.otherEvents, props.programs);

  return (
    <div className="space-y-3 rounded-xl border-2 border-violet-300 bg-violet-50/40 p-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="block font-medium">행사 이름</span>
          <input value={ev.name} onChange={(e) => set({ name: e.target.value })} placeholder="예: 현장체험학습" className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" />
        </label>
        <label>
          <span className="block font-medium">날짜</span>
          <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="mt-1 rounded border border-gray-300 px-2 py-1" />
        </label>
        <label>
          <span className="block font-medium">끝나는 날 (하루면 비움)</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 rounded border border-gray-300 px-2 py-1" />
        </label>
      </div>

      <div>
        <span className="font-medium">교시</span>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={ev.periods.length === 0} onChange={(e) => set({ periods: e.target.checked ? [] : [1] })} />
            하루 전체
          </label>
          {ev.periods.length > 0 &&
            Array.from({ length: max }, (_, i) => i + 1).map((p) => (
              <label key={p} className="flex items-center gap-0.5">
                <input
                  type="checkbox"
                  checked={ev.periods.includes(p)}
                  onChange={(e) =>
                    set({ periods: (e.target.checked ? [...ev.periods, p] : ev.periods.filter((x) => x !== p)).sort((a, b) => a - b) })
                  }
                />
                {p}
              </label>
            ))}
        </div>
      </div>

      <div>
        <span className="font-medium">대상 반</span>
        <div className="mt-1 flex flex-wrap gap-3">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={ev.classIds.length === classIds.length} onChange={(e) => set({ classIds: e.target.checked ? classIds : [] })} />
            전체
          </label>
          {classIds.map((id) => (
            <label key={id} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={ev.classIds.includes(id)}
                onChange={(e) => set({ classIds: e.target.checked ? [...ev.classIds, id] : ev.classIds.filter((x) => x !== id) })}
              />
              {id}
            </label>
          ))}
        </div>
      </div>

      <details open={ev.escortTeacherIds.length > 0}>
        <summary className="cursor-pointer font-medium">
          인솔 지원 교사 ({ev.escortTeacherIds.length}명){" "}
          <span className="text-xs font-normal text-gray-500">— 학생 안전을 위해 함께 가는 전담 등. 그 시간 보결을 못 하고, 원래 수업은 보결이 필요해집니다.</span>
        </summary>
        <div className="mt-2 max-h-56 space-y-2 overflow-auto">
          {TYPE_ORDER.map((type) => {
            const group = candidates.filter((t) => t.type === type);
            if (!group.length) return null;
            return (
              <div key={type}>
                <div className="text-xs text-gray-500">{TYPE_LABELS[type]}</div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {group.map((t) => (
                    <label key={t.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={ev.escortTeacherIds.includes(t.id)}
                        onChange={(e) =>
                          set({ escortTeacherIds: e.target.checked ? [...ev.escortTeacherIds, t.id] : ev.escortTeacherIds.filter((x) => x !== t.id) })
                        }
                      />
                      {teacherLabel(t)}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {problems.length > 0 && <p className="text-red-600">{problems.join(" · ")}</p>}
      {clashes.length > 0 && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-red-700">
          <b>겹쳐서 저장할 수 없습니다.</b>
          <ul className="list-disc pl-5">
            {clashes.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex gap-2">
        <button className={btnPrimary} disabled={props.busy || problems.length > 0 || clashes.length > 0} onClick={() => props.onSave({ ...ev, name: ev.name.trim(), dates })}>
          저장
        </button>
        <button className={btn} onClick={props.onCancel}>
          취소
        </button>
        {dates.length > 1 && <span className="self-center text-xs text-gray-500">평일 {dates.length}일</span>}
      </div>
    </div>
  );
}

// ---------------- 전담 결손 목록 ----------------

function MakeupList(props: {
  data: SchoolData;
  gradeData: GradeData;
  events: SchoolEvent[];
  canEdit: boolean;
  busy: boolean;
  save: (next: GradeData) => Promise<boolean>;
}) {
  const { data, gradeData } = props;
  const byTeacher = useMemo(() => makeupItems(data, props.events), [data, props.events]);
  const notes = gradeData.makeup ?? {};
  const [copied, setCopied] = useState<string | null>(null);
  const nameOf = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? id;
  const total = [...byTeacher.values()].reduce((n, l) => n + l.length, 0);
  const doneCount = [...byTeacher.values()].flat().filter((i) => notes[i.key]?.done).length;

  const setNote = (key: string, patch: Partial<MakeupNote>) =>
    props.save({ ...gradeData, makeup: { ...notes, [key]: { ...(notes[key] ?? { done: false, memo: "" }), ...patch } } });

  const message = (tid: string, items: MakeupItem[]) =>
    [
      `[${nameOf(tid)} 선생님께] 행사로 아래 수업이 빠집니다. 보충은 선생님 방식대로 정해 주세요.`,
      ...items.map((i) => `- ${formatDate(i.date)} ${i.period}교시 ${i.classId} ${i.subject} (${i.eventName})`),
    ].join("\n");

  function printAll() {
    const rows = [...byTeacher.entries()]
      .flatMap(([tid, items]) =>
        items.map(
          (i) =>
            `<tr><td>${nameOf(tid)}</td><td>${formatDate(i.date)}</td><td>${i.period}</td><td>${i.classId}</td><td>${i.subject}</td><td>${i.eventName}</td><td>${notes[i.key]?.done ? "✔" : ""}</td><td>${(notes[i.key]?.memo ?? "").replace(/</g, "&lt;")}</td></tr>`,
        ),
      )
      .join("");
    const w = window.open("", "_blank");
    if (!w) return alert("팝업이 막혀 인쇄 창을 열지 못했습니다.");
    w.document.write(
      `<!doctype html><meta charset="utf-8"><title>전담 결손 목록</title><style>body{font-family:sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px;font-size:12px}</style><h2>전담 결손 목록 (${props.events.map((e) => e.name).join(", ")})</h2><table><tr><th>선생님</th><th>날짜</th><th>교시</th><th>반</th><th>교과</th><th>행사</th><th>보충</th><th>메모</th></tr>${rows}</table>`,
    );
    w.document.close();
    w.print();
  }

  return (
    <div className="space-y-3 rounded-xl border border-gray-200 p-4" data-tour="grade-makeup">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            전담 결손 목록 <span className="text-sm font-normal text-gray-500">({total}차시 · 보충 완료 {doneCount})</span>
          </h3>
          <p className="text-xs text-gray-500">행사 때문에 빠지는 전담·원어민 수업입니다. 보충은 프로그램이 정하지 않습니다. 미리 확인해서 전달해 주세요.</p>
        </div>
        {total > 0 && (
          <button className={btn} onClick={printAll}>
            인쇄
          </button>
        )}
      </div>
      {total === 0 && <p className="text-sm text-gray-500">빠지는 전담 수업이 없습니다.</p>}
      {[...byTeacher.entries()].map(([tid, items]) => (
        <div key={tid} className="rounded-lg bg-gray-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>
              {nameOf(tid)} <span className="font-normal text-gray-500">— {items.length}차시</span>
            </b>
            <button
              className={btn}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message(tid, items));
                  setCopied(tid);
                  setTimeout(() => setCopied(null), 2000);
                } catch {
                  alert("복사하지 못했습니다.");
                }
              }}
            >
              {copied === tid ? "복사했습니다 ✓" : "전달 문구 복사"}
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {items.map((i) => (
              <li key={i.key} className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={!props.canEdit || props.busy}
                    checked={!!notes[i.key]?.done}
                    onChange={(e) => setNote(i.key, { done: e.target.checked })}
                  />
                  <span className={notes[i.key]?.done ? "text-gray-400 line-through" : ""}>
                    {formatDate(i.date)} {i.period}교시 {i.classId} {i.subject}
                  </span>
                </label>
                <span className="text-xs text-violet-700">{i.eventName}</span>
                <input
                  key={`${i.key}-${notes[i.key]?.memo ?? ""}`}
                  defaultValue={notes[i.key]?.memo ?? ""}
                  disabled={!props.canEdit}
                  placeholder="처리 메모 (예: 12/17 5교시 보충)"
                  onBlur={(e) => e.target.value !== (notes[i.key]?.memo ?? "") && setNote(i.key, { memo: e.target.value })}
                  className="min-w-40 flex-1 rounded border border-gray-300 px-2 py-0.5 text-xs"
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

