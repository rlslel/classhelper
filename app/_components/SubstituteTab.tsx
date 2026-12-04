"use client";

// [보결] 탭 (CLAUDE.md §6): 결근 입력 → 보결 필요 칸 → 순번·추천 → 배정 → 빈 시간 격자 → 복사·인쇄
import { useMemo, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { SubRecords } from "@/app/_components/SubRecords";
import { isVirtualAbsence, withEscorts, withoutEscorts } from "@/lib/scheduler/events";
import { absenceGroup, autoAssignDates, makeRangeAbsences, rangeSchoolDays, removeAbsenceGroup } from "@/lib/substitute/longAbsence";
import { RulesEditor } from "@/app/_components/SettingsTab";
import { sortTeachers, teacherLabel, TYPE_LABELS, TYPE_ORDER } from "@/app/_components/teacherUtils";
import { dayStatus, neededSlots, offDayOf, overlappingAbsence, type NeededSlot, type SlotStatus } from "@/lib/substitute/availability";
import { assignSubstitute, rankSlots, removeAbsence, unassignSubstitute, type Candidate } from "@/lib/substitute/ranking";
import { newId, resolveSubRules, nextSchoolDay, todayString, weekdayOf } from "@/lib/substitute/rules";
import {
  ABSENCE_REASONS,
  WEEKDAY_LABELS,
  type Absence,
  type AbsenceReason,
  type CellChange,
  type SchoolData,
  type SubRules,
  type SubstituteData,
} from "@/lib/types";

/** "3" 또는 묶음이면 "1~6" */
export const periodLabel = (s: { period: number; periods?: number[] }) =>
  s.periods && s.periods.length > 1 ? `${s.periods[0]}~${s.periods[s.periods.length - 1]}` : String(s.period);

/** 보결 탭에서 마지막으로 고른 날짜 (탭을 옮겨도 유지, 새로고침하면 처음으로) */
let rememberedDate: string | null = null;

/** 홈 화면에서 [보결 배정하기]를 누르면 그 날짜로 보결 탭을 연다 */
export function setSubDate(date: string) {
  rememberedDate = date;
}

export function formatDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = weekdayOf(date);
  const [y, mm, dd] = date.split("-").map(Number);
  const dayName = wd ? WEEKDAY_LABELS[wd] : "일월화수목금토"[new Date(y, mm - 1, dd).getDay()];
  return `${m}월 ${d}일(${dayName})`;
}

export function SubstituteTab({ onGoSettings }: { onGoSettings: () => void }) {
  const { session, saveSub: saveSubFile, busy } = useApp();
  // 행사 인솔 지원 교사는 계산에만 더하고, 저장할 때는 뺀다
  const saveSub = (next: SubstituteData) => saveSubFile(withoutEscorts(next));
  // 처음 날짜: 오늘 (주말·학사일정 쉬는 날이면 다음 수업일)
  const [date, setDateState] = useState(
    () =>
      rememberedDate ??
      nextSchoolDay(
        todayString(),
        (session?.loaded?.data.calendar ?? []).map((d) => d.date),
      ),
  );
  const setDate = (d: string) => {
    rememberedDate = d;
    setDateState(d);
  };
  const loaded = session?.loaded;
  const canEdit = session?.role?.kind === "admin";

  const data = loaded?.data;
  const sub = useMemo(() => (loaded ? withEscorts(loaded.sub, loaded.events ?? [], loaded.data) : undefined), [loaded]);
  const rules = useMemo(() => (data ? resolveSubRules(data) : null), [data]);
  // 외부강사 등 확정된 날짜별 변경도 반영한다
  const changes = useMemo(() => loaded?.changes ?? [], [loaded]);
  const slots = useMemo(() => (data && sub ? neededSlots(data, sub, date, changes) : []), [data, sub, date, changes]);
  // 같은 교시 두 반에 같은 교사가 추천되지 않게 그날 칸을 한꺼번에 줄 세운다
  const rankings = useMemo(() => (data && sub && rules ? rankSlots(data, sub, rules, slots, changes) : []), [data, sub, rules, slots, changes]);
  const [formOpen, setFormOpen] = useState(false);
  const [openPeriod, setOpenPeriod] = useState<number | null>(null);
  const [panel, setPanel] = useState<"grid" | "cover" | "records" | null>(null);

  if (!data || !sub || !rules) return null;
  const nameOf = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? "(알 수 없음)";
  const weekend = weekdayOf(date) === null;
  const offDay = offDayOf(data, date);
  const absences = sub.absences.filter((a) => a.date === date);
  const assignedCount = slots.filter((s) => s.assignment).length;

  // 기초시간표가 없으면 보결을 계산할 수 없다 → 먼저 올리도록 안내
  if (data.baseTimetable.length === 0) {
    return (
      <section className="space-y-3 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/40 p-6 text-center">
        <h2 className="text-lg font-semibold">1단계: 기초시간표를 먼저 올려 주세요</h2>
        <p className="text-sm text-gray-700">
          나이스 &lsquo;전체시간표&rsquo;(전학년 한 주) PDF 하나를 올리면 <b>교사 명단과 교사별 시간표가 자동으로</b> 만들어지고, 그다음 보결 규칙을 정해
          바로 쓸 수 있습니다.
        </p>
        {canEdit ? (
          <button onClick={onGoSettings} className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700">
            [설정] 탭에서 기초시간표 올리기 →
          </button>
        ) : (
          <p className="text-sm text-amber-700">교감 선생님이 기초시간표를 올리면 이곳에 보결 현황이 보입니다.</p>
        )}
      </section>
    );
  }

  const offDates = (data.calendar ?? []).map((d) => d.date);
  const left = slots.length - assignedCount;
  // 교시 줄: 그 요일 시간표의 마지막 교시까지 (보결 칸이 더 뒤면 거기까지)
  const wd = weekdayOf(date);
  const lastPeriod = Math.max(
    1,
    ...data.baseTimetable.filter((c) => c.weekday === wd).map((c) => c.period),
    ...slots.map((s) => s.periods?.[s.periods.length - 1] ?? s.period),
  );
  const periodRows = Array.from({ length: lastPeriod }, (_, i) => i + 1);
  const covers = data.covers ?? [];
  const showForm = canEdit && (formOpen || absences.length === 0);

  return (
    <div className="space-y-5">
      {/* 날짜: 크게, ◀ ▶ 로 수업일 하루씩 (12/4 B안 '교시 시간표형') */}
      <div className="flex flex-wrap items-center gap-2 print:hidden" data-tour="sub-date">
        <button
          onClick={() => setDate(shiftSchoolDay(date, -1, offDates))}
          className="rounded-xl border border-gray-300 px-3 py-2 text-lg hover:bg-gray-50"
          aria-label="이전 수업일"
        >
          ◀
        </button>
        <div className="min-w-[10rem] text-center text-2xl font-bold">{formatDate(date)}</div>
        <button
          onClick={() => setDate(shiftSchoolDay(date, 1, offDates))}
          className="rounded-xl border border-gray-300 px-3 py-2 text-lg hover:bg-gray-50"
          aria-label="다음 수업일"
        >
          ▶
        </button>
        <button onClick={() => setDate(nextSchoolDay(todayString(), offDates))} className="rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50">
          오늘
        </button>
        <input
          id="sub-date"
          type="date"
          value={date}
          aria-label="날짜 고르기"
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        />
      </div>

      {/* 처음 한 번: 아직 규칙을 저장한 적 없는 학교 */}
      {!data.subRules &&
        (canEdit ? (
          // 접어 두는 카드 (12/4 사용자): 누르면 규칙 편집이 펼쳐진다
          <details className="group rounded-xl border-2 border-blue-300 bg-blue-50/40 print:hidden" data-tour="sub-setup">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className="font-semibold text-blue-900">📋 보결 규칙을 아직 정하지 않았습니다</span>
              <span className="text-sm text-gray-700">지금은 기본 규칙으로 순번을 보여 줍니다.</span>
              <span className="ml-auto rounded-full bg-blue-600 px-3 py-1 text-sm font-medium text-white group-open:bg-gray-500">
                <span className="group-open:hidden">눌러서 정하기 ▾</span>
                <span className="hidden group-open:inline">접기 ▴</span>
              </span>
            </summary>
            <div className="p-3 pt-0">
              <RulesEditor data={data} canEdit setup />
            </div>
          </details>
        ) : (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 print:hidden">
            아직 교감 선생님이 보결 규칙을 정하지 않아 기본 규칙으로 순번을 보여 줍니다.
          </p>
        ))}

      {weekend || offDay ? (
        <p className="rounded-xl bg-gray-50 p-5 text-gray-600">
          {offDay ? `학사일정상 쉬는 날(${offDay.name})이라 수업이 없습니다. ◀ ▶로 다른 날을 골라 주세요.` : "주말입니다. ◀ ▶로 다른 날을 골라 주세요."}
        </p>
      ) : (
        <>
          {/* 숫자 요약 */}
          <div className="grid grid-cols-3 gap-3 print:hidden">
            <div className="rounded-xl bg-gray-50 p-3">
              <div className="text-sm text-gray-600">결근·출장</div>
              <div className="text-2xl font-bold">
                {absences.length}
                <span className="text-base font-medium">명</span>
              </div>
            </div>
            <div className="rounded-xl bg-gray-50 p-3">
              <div className="text-sm text-gray-600">보결 필요</div>
              <div className="text-2xl font-bold">
                {slots.length}
                <span className="text-base font-medium">칸</span>
              </div>
            </div>
            <div className={`rounded-xl p-3 ${left > 0 ? "bg-red-50 text-red-800" : slots.length ? "bg-green-50 text-green-800" : "bg-gray-50"}`}>
              <div className="text-sm">{left > 0 ? "아직 못 정함" : slots.length ? "모두 배정" : "남은 보결"}</div>
              <div className="text-2xl font-bold">
                {left > 0 ? left : slots.length ? "✓" : 0}
                {left > 0 && <span className="text-base font-medium">칸</span>}
              </div>
            </div>
          </div>

          {/* 결근: 한 줄로, 넣기는 단추를 눌러 */}
          <section className="space-y-2 print:hidden" data-tour="sub-absence">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-1 font-semibold">결근·출장</h2>
              {absences.length === 0 && <span className="text-sm text-gray-500">이 날짜에 넣은 결근이 없습니다.</span>}
              {absences.length > 0 && (
                <ul className="contents">
                  {absences.map((a) => (
                    <AbsenceChip
                      key={a.id}
                      a={a}
                      data={data}
                      sub={sub}
                      rules={rules}
                      changes={changes}
                      canEdit={canEdit}
                      busy={busy}
                      nameOf={nameOf}
                      onSave={saveSub}
                    />
                  ))}
                </ul>
              )}
              {canEdit && absences.length > 0 && (
                <button
                  onClick={() => setFormOpen((o) => !o)}
                  className={`rounded-full px-4 py-1 text-sm font-medium ${formOpen ? "border border-gray-300 text-gray-600" : "bg-blue-600 text-white hover:bg-blue-700"}`}
                >
                  {formOpen ? "닫기" : "+ 결근 넣기"}
                </button>
              )}
            </div>
            {showForm && (
              <AbsenceForm
                data={data}
                sub={sub}
                date={date}
                busy={busy}
                onSave={async (s) => {
                  const ok = await saveSub(s);
                  if (ok) setFormOpen(false);
                  return ok;
                }}
              />
            )}
          </section>

          {/* 교시 시간표: 교시마다 한 줄, ⭐ 단추로 바로 배정, 줄을 누르면 순번 목록 */}
          <section className="space-y-2" data-tour="sub-slots">
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <h2 className="font-semibold">
                교시별 보결 <span className="text-sm font-normal text-gray-500">— ⭐ 단추를 누르면 그 선생님으로 배정, 줄을 누르면 순번 전체</span>
              </h2>
              {slots.length > 0 && <ExportButtons date={date} slots={slots} nameOf={nameOf} />}
            </div>
            <div className="overflow-hidden rounded-xl border border-gray-200 print:hidden">
              {periodRows.map((p) => {
                const rowSlots = slots.map((s, si) => ({ s, si })).filter(({ s }) => (s.periods?.[0] ?? s.period) === p);
                const rowLeft = rowSlots.filter(({ s }) => !s.assignment).length;
                const open = openPeriod === p;
                return (
                  <div key={p} className={`border-t border-gray-200 first:border-t-0 ${rowLeft ? "bg-amber-50/40" : ""}`}>
                    <div className="flex items-stretch">
                      <button
                        disabled={rowSlots.length === 0}
                        onClick={() => setOpenPeriod(open ? null : p)}
                        className={`w-20 shrink-0 border-r-4 px-3 py-3 text-left font-bold ${
                          rowSlots.length === 0 ? "border-gray-100 text-gray-400" : rowLeft ? "border-amber-400" : "border-green-500"
                        }`}
                        title={rowSlots.length ? "순번 전체 보기" : undefined}
                      >
                        {p}교시
                        {rowSlots.length > 0 && <span className="block text-xs font-normal text-gray-500">{open ? "접기 ▴" : "순번 ▾"}</span>}
                      </button>
                      <div className="flex flex-1 flex-wrap items-center gap-2 px-3 py-2">
                        {rowSlots.length === 0 && <span className="text-sm text-gray-400">보결 없음</span>}
                        {rowSlots.map(({ s, si }) => {
                          const ranking = rankings[si] ?? [];
                          const rec = ranking.find((c) => c.recommended);
                          return (
                            <div key={`${s.period}-${s.classId}`} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-1.5 ring-1 ring-gray-200">
                              <span>
                                {s.periods && s.periods.length > 1 && <span className="mr-1 text-xs text-violet-700">{periodLabel(s)}교시</span>}
                                <b>{s.classId}</b> {s.subject}
                                <span className="ml-1 text-xs text-gray-500">
                                  {nameOf(s.absentTeacherId)} {s.absence.reason}
                                </span>
                              </span>
                              {s.assignment ? (
                                <span className="rounded-full bg-green-600 px-3 py-0.5 text-sm font-medium text-white">✓ {nameOf(s.assignment.subTeacherId)}</span>
                              ) : rec && canEdit ? (
                                <button
                                  disabled={busy}
                                  onClick={() => saveSub(assignSubstitute(sub, s, rec.teacher.id, ranking))}
                                  className={`rounded-full px-3 py-0.5 text-sm font-medium text-white ${rec.overDayLimit ? "bg-amber-600 hover:bg-amber-700" : "bg-blue-600 hover:bg-blue-700"}`}
                                  title={rec.overDayLimit ? "하루 최대를 넘지만 다른 선생님이 모두 안 됩니다. 누르면 이 선생님으로 배정합니다" : "누르면 이 선생님으로 배정합니다"}
                                >
                                  ⭐ {rec.teacher.displayName}
                                  {rec.overDayLimit && <span className="ml-1 text-xs font-normal">(하루 최대 넘음)</span>}
                                </button>
                              ) : rec ? (
                                <span className="rounded-full bg-blue-50 px-3 py-0.5 text-sm text-blue-800">
                                  ⭐ {rec.teacher.displayName}
                                  {rec.overDayLimit && <span className="ml-1 text-xs">(하루 최대 넘음)</span>}
                                </span>
                              ) : (
                                <span className="rounded-full bg-red-100 px-3 py-0.5 text-sm text-red-800">추천할 선생님 없음</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    {open && (
                      <div className="grid gap-3 border-t border-gray-200 bg-gray-50 p-3 lg:grid-cols-2">
                        {rowSlots.map(({ s, si }) => (
                          <SlotCard
                            ranking={rankings[si] ?? []}
                            key={`${s.period}-${s.classId}`}
                            slot={s}
                            rules={rules}
                            data={data}
                            sub={sub}
                            canEdit={canEdit}
                            busy={busy}
                            nameOf={nameOf}
                            onSave={saveSub}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <PrintTable date={date} slots={slots} nameOf={nameOf} />
          </section>
        </>
      )}

      {/* 덜 쓰는 것은 아래 단추 한 줄로 */}
      <div className="space-y-3 print:hidden">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["grid", "🗓 선생님별 빈 시간", "sub-grid", !(weekend || offDay)],
              ["cover", `🧑‍🏫 기간제 선생님${covers.length ? ` (${covers.length})` : ""}`, "sub-cover", canEdit || covers.length > 0],
              ["records", "📊 나이스 입력 · 월별 집계", "sub-records", true],
            ] as const
          )
            .filter((x) => x[3])
            .map(([k, label, tour]) => (
              <button
                key={k}
                data-tour={tour}
                onClick={() => setPanel(panel === k ? null : k)}
                className={`rounded-xl px-4 py-2 text-sm font-medium ${panel === k ? "bg-gray-800 text-white" : "border border-gray-300 bg-white hover:bg-gray-50"}`}
              >
                {label} {panel === k ? "▴" : "▾"}
              </button>
            ))}
        </div>
        {panel === "grid" && !(weekend || offDay) && <AvailabilityGrid data={data} sub={sub} date={date} rules={rules} changes={changes} />}
        {panel === "cover" && <CoverSection data={data} canEdit={canEdit} nameOf={nameOf} />}
        {panel === "records" && <SubRecords data={data} sub={sub} rules={rules} date={date} canEdit={canEdit} busy={busy} onSave={saveSub} />}
      </div>
    </div>
  );
}

/** 수업일 하루 앞·뒤 (주말·학사일정 쉬는 날 건너뜀) */
function shiftSchoolDay(date: string, dir: 1 | -1, offDates: string[]): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const off = new Set(offDates);
  for (let i = 0; i < 400; i++) {
    dt.setDate(dt.getDate() + dir);
    if (dt.getDay() !== 0 && dt.getDay() !== 6 && !off.has(todayString(dt))) break;
  }
  return todayString(dt);
}
/** 결근 한 줄. 기간 결근이면 기간과 [기간 보결 자동 배정]·[기간 문구 복사]·[기간 전체 지우기] (12/4) */
function AbsenceChip(props: {
  a: Absence;
  data: SchoolData;
  sub: SubstituteData;
  rules: SubRules;
  changes: CellChange[];
  canEdit: boolean;
  busy: boolean;
  nameOf: (id: string) => string;
  onSave: (s: SubstituteData) => Promise<boolean>;
}) {
  const { a, data, sub, rules, changes, nameOf } = props;
  const [note, setNote] = useState("");
  const group = a.groupId ? absenceGroup(sub, a.groupId) : [];
  const groupDates = group.map((g) => g.date);
  const inGroup = (s: NeededSlot) => !!a.groupId && s.absence.groupId === a.groupId;
  const groupSlots = () => groupDates.map((d) => ({ date: d, slots: neededSlots(data, sub, d, changes).filter(inGroup) }));
  const left = a.groupId ? groupSlots().reduce((n, g) => n + g.slots.filter((s) => !s.assignment).length, 0) : 0;
  const virtual = isVirtualAbsence(a);
  const labelOf = (id: string) => {
    const t = data.teachers.find((x) => x.id === id);
    return t ? teacherLabel(t) : nameOf(id);
  };
  const label =
    a.reason === "행사 인솔" ? `행사 인솔(${a.memo ?? ""})` : a.reason === "기간제 대체" ? `기간제 선생님(${a.memo ?? ""})이 맡음` : a.reason;
  const small = "rounded-full border border-red-200 bg-white px-2 py-0.5 text-xs hover:bg-red-100 disabled:opacity-50";

  return (
    <li className={`flex flex-wrap items-center gap-2 rounded-2xl px-3 py-1 text-sm ${virtual && a.reason === "기간제 대체" ? "bg-gray-100 text-gray-700" : "bg-red-50 text-red-800"}`}>
      <span>
        <b>{labelOf(a.teacherId)}</b> {label}
        {a.reason !== "기간제 대체" && <> · {a.periods.length ? `${a.periods.join(",")}교시` : "하루 전체"}</>}
        {a.memo && !virtual && <span className="text-red-600"> ({a.memo})</span>}
        {group.length > 1 && (
          <span className="ml-1 rounded bg-red-100 px-1.5 text-xs">
            기간 {formatDate(groupDates[0]).replace(/\(.\)/, "")}~{formatDate(groupDates[groupDates.length - 1]).replace(/\(.\)/, "")} · {group.length}일
            {left > 0 ? ` · 미배정 ${left}칸` : " · 모두 배정"}
          </span>
        )}
      </span>
      {props.canEdit && group.length > 1 && (
        <>
          <button
            className={small}
            disabled={props.busy || left === 0}
            title="날짜 순서대로 칸마다 ⭐추천 선생님을 배정합니다. 앞에서 배정한 횟수가 다음 칸 순번에 바로 반영됩니다."
            onClick={async () => {
              const r = autoAssignDates(data, sub, rules, groupDates, changes, inGroup);
              if (r.assigned === 0) return setNote("배정할 수 있는 선생님이 없습니다.");
              if (await props.onSave(r.sub))
                setNote(`${r.assigned}칸 배정했습니다.${r.left.length ? ` ${r.left.length}칸은 비어 있는 선생님이 없어 남았습니다.` : ""} 날짜를 넘기며 확인하고 바꿀 칸만 고치세요.`);
            }}
          >
            ⚡ 기간 보결 자동 배정
          </button>
          <button
            className={small}
            onClick={async () => {
              const text = groupSlots()
                .filter((g) => g.slots.length)
                .map((g) => buildMessage(g.date, g.slots, nameOf))
                .join("\n\n");
              try {
                await navigator.clipboard.writeText(text);
                setNote("기간 전체 보결 문구를 복사했습니다.");
              } catch {
                alert("복사하지 못했습니다. 브라우저에서 클립보드 사용을 허용해 주세요.");
              }
            }}
          >
            📋 기간 문구 복사
          </button>
          <button
            className={small}
            disabled={props.busy}
            onClick={() => {
              if (confirm(`${nameOf(a.teacherId)} 선생님의 기간 결근 ${group.length}일을 모두 지울까요? 이 기간에 배정한 보결도 함께 지워집니다.`))
                props.onSave(removeAbsenceGroup(sub, a.groupId!));
            }}
          >
            ✕ 기간 전체
          </button>
        </>
      )}
      {props.canEdit && !virtual && (
        <button
          disabled={props.busy}
          onClick={() => {
            if (confirm(`${nameOf(a.teacherId)} ${group.length > 1 ? `${formatDate(a.date)} 하루` : ""} 결근을 지울까요? 이 결근으로 배정한 보결도 함께 지워집니다.`)) {
              props.onSave(removeAbsence(sub, a.id));
            }
          }}
          className="text-red-500 hover:text-red-800"
          title={group.length > 1 ? "이날만 지우기" : "결근 지우기"}
        >
          {group.length > 1 ? <span className="text-xs">✕ 이날만</span> : "✕"}
        </button>
      )}
      {note && <span className="w-full text-xs text-blue-800">{note}</span>}
    </li>
  );
}

function SlotCard(props: {
  ranking: Candidate[];
  slot: NeededSlot;
  rules: SubRules;
  data: SchoolData;
  sub: SubstituteData;
  canEdit: boolean;
  busy: boolean;
  nameOf: (id: string) => string;
  onSave: (s: SubstituteData) => Promise<boolean>;
}) {
  const { slot } = props;
  const [open, setOpen] = useState(!slot.assignment);
  const [showAll, setShowAll] = useState(false);
  const ranking = props.ranking;
  const visible = showAll ? ranking : ranking.slice(0, 8);

  return (
    <article className={`rounded-xl border p-4 print:hidden ${slot.assignment ? "border-green-300 bg-green-50/40" : "border-amber-300"}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-semibold">
            {periodLabel(slot)}교시 · {slot.classId} {slot.subject}
            {slot.escortCover && <span className="ml-1 rounded bg-violet-100 px-1.5 text-xs text-violet-700">한 분이 행사 내내</span>}
          </div>
          <div className="text-xs text-gray-500">
            {props.nameOf(slot.absentTeacherId)} {slot.absence.reason}
          </div>
          {slot.partial && (
            <div className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
              ⚠ 교시마다 따로 배정된 보결이 있습니다 ({slot.partial.map((a) => `${a.period}교시 ${props.nameOf(a.subTeacherId)}`).join(", ")}). 행사 내내 한
              분이 맡도록 아래에서 다시 골라 주세요.
            </div>
          )}
        </div>
        {slot.assignment ? (
          <div className="flex items-center gap-2 text-sm">
            <span className="rounded-full bg-green-600 px-3 py-1 font-medium text-white">
              보결: {props.nameOf(slot.assignment.subTeacherId)}
            </span>
            {props.canEdit && (
              <>
                <button onClick={() => setOpen((o) => !o)} className="text-gray-500 underline">
                  {open ? "접기" : "바꾸기"}
                </button>
                <button
                  disabled={props.busy}
                  onClick={() => props.onSave(unassignSubstitute(props.sub, slot))}
                  className="text-gray-500 underline"
                >
                  취소
                </button>
              </>
            )}
          </div>
        ) : (
          <span className="rounded-full bg-amber-100 px-3 py-1 text-sm text-amber-800">미배정</span>
        )}
      </header>

      {(open || !slot.assignment) && (
        <ol className="mt-3 space-y-1">
          {visible.map((c, i) => {
            const chosen = slot.assignment?.subTeacherId === c.teacher.id;
            const clickable = props.canEdit && c.available && !chosen;
            return (
              <li key={c.teacher.id}>
                <button
                  disabled={!clickable || props.busy}
                  onClick={async () => {
                    if (await props.onSave(assignSubstitute(props.sub, slot, c.teacher.id, ranking))) setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${
                    c.recommended && !slot.assignment ? "bg-blue-50 ring-1 ring-blue-300" : chosen ? "bg-green-100" : ""
                  } ${clickable ? "hover:bg-blue-100" : ""} ${c.available ? "" : "text-gray-400"}`}
                  title={clickable ? "누르면 이 선생님으로 배정합니다" : undefined}
                >
                  <span className="w-5 text-right text-xs text-gray-400">{i + 1}</span>
                  <span className={`font-medium ${c.available ? "text-gray-900" : ""}`}>{teacherLabel(c.teacher)}</span>
                  {c.recommended && !slot.assignment && <span className="rounded bg-blue-600 px-1.5 text-xs text-white">⭐ 추천</span>}
                  {c.heldFor && !slot.assignment && (
                    <span className="rounded bg-gray-100 px-1.5 text-xs text-gray-600" title="같은 시간 다른 반에 먼저 추천됨">
                      {c.heldFor} 추천
                    </span>
                  )}
                  {c.hasPriority && <span className="rounded bg-purple-100 px-1.5 text-xs text-purple-700">우선</span>}
                  {c.lastResort && <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">최후 순번</span>}
                  {c.overDayLimit && (
                    <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800" title="하루 최대를 채워 맨 뒤로 갔습니다. 다른 선생님이 모두 안 될 때만 추천합니다">
                      하루 최대 넘음
                    </span>
                  )}
                  {chosen && <span className="rounded bg-green-600 px-1.5 text-xs text-white">배정됨</span>}
                  <span className="ml-auto text-xs">
                    {c.reason ?? (
                      <span className="text-gray-500">
                        누적 {c.subCount}회 · 이번 달 {c.monthCount}
                        {props.rules.maxPerMonth > 0 ? `/${props.rules.maxPerMonth}` : ""}회 · 주 {c.weeklyHours}시간
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {(open || !slot.assignment) && ranking.length > 8 && (
        <button onClick={() => setShowAll((s) => !s)} className="mt-1 text-xs text-gray-500 underline">
          {showAll ? "접기" : `전체 ${ranking.length}명 보기`}
        </button>
      )}
    </article>
  );
}

function AbsenceForm({
  data,
  sub,
  date,
  onSave,
  busy,
}: {
  data: SchoolData;
  sub: SubstituteData;
  date: string;
  onSave: (s: SubstituteData) => Promise<boolean>;
  busy: boolean;
}) {
  const [teacherId, setTeacherId] = useState("");
  const [allDay, setAllDay] = useState(true);
  const [periods, setPeriods] = useState<number[]>([]);
  const [reason, setReason] = useState<AbsenceReason>("병가");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState("");
  /** 여러 날이면 마지막 날 (12/4: 일주일 휴가·몇 주 병가를 한 번에) */
  const [endDate, setEndDate] = useState("");
  const teachers = sortTeachers(data.teachers);
  const rangeDates = endDate && endDate > date ? rangeSchoolDays(data, date, endDate) : [date];
  const max = data.school.maxPeriods;

  return (
    <form
      className="flex flex-wrap items-end gap-3 rounded-lg bg-gray-50 p-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!teacherId || (!allDay && periods.length === 0)) return;
        if (rangeDates.length === 0) return setError("그 기간에는 수업일이 없습니다.");
        for (const d of rangeDates) {
          const dup = overlappingAbsence(sub, teacherId, d, allDay ? [] : periods);
          if (!dup) continue;
          const when = rangeDates.length > 1 ? `${formatDate(d)}에 ` : "이날 ";
          setError(
            dup.reason === "행사 인솔"
              ? `이 선생님은 ${when}행사 인솔(${dup.memo ?? ""})로 이미 빠져 있습니다.`
              : dup.reason === "기간제 대체"
                ? `이 선생님은 ${when}기간제 선생님(${dup.memo ?? ""})이 맡고 있어 결근을 넣을 필요가 없습니다.`
                : `이 선생님은 ${when}이미 결근(${dup.reason} · ${dup.periods.length ? `${dup.periods.join(",")}교시` : "하루 전체"})으로 들어가 있습니다. 바꾸려면 위의 ✕로 지우고 다시 넣어 주세요.`,
          );
          return;
        }
        setError("");
        const added = makeRangeAbsences(
          {
            teacherId,
            periods: allDay ? [] : [...periods].sort((a, b) => a - b),
            reason,
            ...(memo.trim() ? { memo: memo.trim() } : {}),
          },
          rangeDates,
        );
        const ok = await onSave({ ...sub, absences: [...sub.absences, ...added] });
        if (ok) {
          setTeacherId("");
          setPeriods([]);
          setMemo("");
          setEndDate("");
        }
      }}
    >
      <label>
        <span className="block text-xs text-gray-500">교사</span>
        <select
          value={teacherId}
          onChange={(e) => {
            setTeacherId(e.target.value);
            setError("");
          }}
          className="rounded border border-gray-300 bg-white px-2 py-1.5"
          required
        >
          <option value="">선택</option>
          {TYPE_ORDER.map((type) => {
            const group = teachers.filter((t) => t.type === type);
            return group.length ? (
              <optgroup key={type} label={TYPE_LABELS[type]}>
                {group.map((t) => (
                  <option key={t.id} value={t.id}>
                    {teacherLabel(t)}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </label>
      <fieldset>
        <span className="block text-xs text-gray-500">교시</span>
        <div className="flex flex-wrap items-center gap-2 py-1">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
            하루 전체
          </label>
          {!allDay &&
            Array.from({ length: max }, (_, i) => i + 1).map((p) => (
              <label key={p} className="flex items-center gap-0.5">
                <input
                  type="checkbox"
                  checked={periods.includes(p)}
                  onChange={(e) => setPeriods((ps) => (e.target.checked ? [...ps, p] : ps.filter((x) => x !== p)))}
                />
                {p}
              </label>
            ))}
        </div>
      </fieldset>
      <label>
        <span className="block text-xs text-gray-500">마지막 날 (여러 날이면)</span>
        <input
          type="date"
          value={endDate}
          min={date}
          onChange={(e) => setEndDate(e.target.value)}
          className="rounded border border-gray-300 bg-white px-2 py-1"
        />
        {rangeDates.length > 1 && (
          <span className="block text-xs text-blue-700">수업일 {rangeDates.length}일 (주말·쉬는 날 뺌)</span>
        )}
      </label>
      <label>
        <span className="block text-xs text-gray-500">사유</span>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value as AbsenceReason)}
          className="rounded border border-gray-300 bg-white px-2 py-1.5"
        >
          {ABSENCE_REASONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      <label>
        <span className="block text-xs text-gray-500">메모 (선택)</span>
        <input
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          placeholder="예: 교육청 연수"
          className="w-36 rounded border border-gray-300 px-2 py-1.5"
        />
      </label>
      <button
        type="submit"
        disabled={busy || !teacherId || (!allDay && periods.length === 0)}
        className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {rangeDates.length > 1 ? `${rangeDates.length}일 결근 추가` : "결근 추가"}
      </button>
      {error && <p className="w-full rounded bg-red-50 px-2 py-1 text-red-700">⚠ {error}</p>}
    </form>
  );
}

/** 메신저 전달용 문구 */
export function buildMessage(date: string, slots: NeededSlot[], nameOf: (id: string) => string): string {
  const lines = slots.map(
    (s) =>
      `${periodLabel(s)}교시 ${s.classId} ${s.subject} → ${s.assignment ? nameOf(s.assignment.subTeacherId) : "(미배정)"}  (${nameOf(s.absentTeacherId)} ${s.absence.reason})`,
  );
  return [`[${formatDate(date)} 보결 안내]`, ...lines].join("\n");
}

function ExportButtons({ date, slots, nameOf }: { date: string; slots: NeededSlot[]; nameOf: (id: string) => string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2 print:hidden">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(buildMessage(date, slots, nameOf));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            alert("복사하지 못했습니다. 브라우저에서 클립보드 사용을 허용해 주세요.");
          }
        }}
        className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50"
      >
        {copied ? "복사했습니다 ✓" : "메신저 문구 복사"}
      </button>
      <button onClick={() => window.print()} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">
        인쇄
      </button>
    </div>
  );
}

/** 인쇄할 때만 보이는 표 */
function PrintTable({ date, slots, nameOf }: { date: string; slots: NeededSlot[]; nameOf: (id: string) => string }) {
  return (
    <div className="hidden print:block">
      <h2 className="mb-2 text-lg font-bold">{formatDate(date)} 보결 배정</h2>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {["교시", "학급", "교과", "결근 교사", "사유", "보결 교사"].map((h) => (
              <th key={h} className="border border-gray-400 p-1">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((s) => (
            <tr key={`${s.period}-${s.classId}`}>
              <td className="border border-gray-400 p-1 text-center">{periodLabel(s)}</td>
              <td className="border border-gray-400 p-1 text-center">{s.classId}</td>
              <td className="border border-gray-400 p-1 text-center">{s.subject}</td>
              <td className="border border-gray-400 p-1">{nameOf(s.absentTeacherId)}</td>
              <td className="border border-gray-400 p-1 text-center">{s.absence.reason}</td>
              <td className="border border-gray-400 p-1">{s.assignment ? nameOf(s.assignment.subTeacherId) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STATUS_STYLE: Record<SlotStatus["kind"], string> = {
  free: "bg-white text-gray-300",
  class: "bg-gray-100 text-gray-600",
  absent: "bg-red-100 text-red-700",
  sub: "bg-blue-100 text-blue-800",
};

function statusText(s: SlotStatus): string {
  switch (s.kind) {
    case "free":
      return "·";
    case "class":
      return s.cell.classId;
    case "absent":
      // 행사 날 결근이면 무슨 행사였는지도 보이게 (예: 병가(현장체험학습))
      return s.cell?.event ? `${s.absence.reason}(${s.cell.event.name})` : s.absence.reason;
    case "sub":
      return s.assignment.subject.endsWith("인솔 대체") ? `인솔 대체 ${s.assignment.classId}` : `보결 ${s.assignment.classId}`;
  }
}

/** 그날의 교사×교시 빈 시간 격자 */
function AvailabilityGrid({
  data,
  sub,
  date,
  rules,
  changes,
}: {
  data: SchoolData;
  sub: SubstituteData;
  date: string;
  rules: SubRules;
  changes: CellChange[];
}) {
  const [onlyFreeNow, setOnlyFreeNow] = useState<number | null>(null);
  // 아래 단추 줄에서 열 때만 그려지므로 펼친 채로 시작한다 (12/4 B안)
  const [open, setOpen] = useState(true);
  const status = dayStatus(data, sub, date, changes);
  const max = data.school.maxPeriods;
  const periods = Array.from({ length: max }, (_, i) => i + 1);
  const teachers = sortTeachers(data.teachers).filter((t) => onlyFreeNow === null || status.get(t.id)?.[onlyFreeNow].kind === "free");
  const freeCount = (p: number) => data.teachers.filter((t) => status.get(t.id)?.[p].kind === "free").length;

  return (
    <section className="space-y-2 rounded-xl border border-gray-200 p-5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={() => setOpen((o) => !o)} className="text-left font-semibold">
          {open ? "▾" : "▸"} {formatDate(date)} 선생님별 빈 시간{" "}
          <span className="font-normal text-blue-700 underline">{open ? "접기" : "자세히 보기"}</span>
        </button>
        {open && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded bg-white px-2 py-0.5 ring-1 ring-gray-200">· 빈 시간</span>
            <span className="rounded bg-gray-100 px-2 py-0.5">수업(학급)</span>
            <span className="rounded bg-red-100 px-2 py-0.5 text-red-700">결근</span>
            <span className="rounded bg-blue-100 px-2 py-0.5 text-blue-800">보결</span>
          </div>
        )}
      </div>
      {!open && <p className="text-sm text-gray-600">그날 누가 몇 교시에 비어 있는지 표로 봅니다. 직접 골라 배정하고 싶을 때 쓰세요.</p>}
      {open && (
        <>
          <p className="text-xs text-gray-500">
            교시 제목을 누르면 그 시간에 비어 있는 교사만 보입니다.
            {onlyFreeNow !== null && (
              <button onClick={() => setOnlyFreeNow(null)} className="ml-2 text-blue-600 underline">
                전체 보기
              </button>
            )}
          </p>
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full border-collapse text-center text-xs">
              <thead className="sticky top-0 bg-white">
                <tr>
                  <th className="border border-gray-200 p-1 text-left">교사</th>
                  {periods.map((p) => (
                    <th key={p} className="border border-gray-200 p-1">
                      <button
                        onClick={() => setOnlyFreeNow(onlyFreeNow === p ? null : p)}
                        className={`w-full rounded ${onlyFreeNow === p ? "bg-blue-600 text-white" : "hover:bg-gray-100"}`}
                      >
                        {p}교시
                        <span className="block font-normal text-gray-400">빈 {freeCount(p)}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {teachers.map((t) => (
                  <tr key={t.id}>
                    <td className="border border-gray-200 px-2 py-1 text-left whitespace-nowrap">
                      {teacherLabel(t)}
                      {t.excludeFromSub || rules.excludeTypes.includes(t.type) ? (
                        <span className="ml-1 text-gray-400">(제외)</span>
                      ) : rules.lastResortTypes.includes(t.type) ? (
                        <span className="ml-1 text-amber-600">(최후)</span>
                      ) : null}
                    </td>
                    {periods.map((p) => {
                      const s = status.get(t.id)![p];
                      return (
                        <td key={p} className={`border border-gray-200 p-1 ${STATUS_STYLE[s.kind]}`}>
                          {statusText(s)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** 기간제 선생님 등록 (긴 병가·휴직, 12/4 사용자). 학교설정.json 의 covers 에 저장 */
function CoverSection({ data, canEdit, nameOf }: { data: SchoolData; canEdit: boolean; nameOf: (id: string) => string }) {
  const { saveSchool, busy } = useApp();
  const covers = data.covers ?? [];
  const [open, setOpen] = useState(false);
  const [teacherId, setTeacherId] = useState("");
  const [coverId, setCoverId] = useState("new");
  const [newName, setNewName] = useState("");
  const [from, setFrom] = useState(todayString());
  const [to, setTo] = useState("");
  const [noSub, setNoSub] = useState(false);
  const [error, setError] = useState("");
  const teachers = sortTeachers(data.teachers);
  const today = todayString();
  if (!canEdit && covers.length === 0) return null;

  async function add() {
    const orig = data.teachers.find((t) => t.id === teacherId);
    if (!orig || !from || !to || to < from) return setError("선생님과 기간(첫날·마지막 날)을 넣어 주세요.");
    if (coverId === "new" && !newName.trim()) return setError("기간제 선생님 이름(또는 별칭)을 넣어 주세요.");
    if (covers.some((c) => c.teacherId === teacherId && c.from <= to && from <= c.to))
      return setError(`${orig.displayName} 선생님은 그 기간에 이미 기간제 선생님이 등록되어 있습니다.`);
    let teachersNext = data.teachers;
    let cid = coverId;
    if (coverId === "new") {
      const name = newName.trim();
      const same = data.teachers.find((t) => t.displayName === name);
      if (same) cid = same.id;
      else {
        cid = newId("t");
        // 원래 선생님의 유형을 그대로 (담임 대신이면 담임 → 보결 규칙도 같게)
        teachersNext = [
          ...data.teachers,
          { id: cid, displayName: name, type: orig.type, ...(orig.grade ? { grade: orig.grade } : {}), excludeFromSub: noSub },
        ];
      }
    }
    if (cid === teacherId) return setError("원래 선생님과 기간제 선생님이 같습니다.");
    const ok = await saveSchool({
      ...data,
      teachers: teachersNext.map((t) => (t.id === cid ? { ...t, excludeFromSub: noSub } : t)),
      covers: [...covers, { id: newId("cv"), teacherId, coverTeacherId: cid, from, to }],
    });
    if (ok) {
      setTeacherId("");
      setNewName("");
      setTo("");
      setError("");
      setOpen(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <b>🧑‍🏫 기간제 선생님</b>
        <span className="text-gray-600">긴 병가·휴직 동안 수업을 통째로 맡는 선생님 (그 기간 보결이 필요 없습니다)</span>
        <span className="flex-1" />
        {canEdit && !open && (
          <button className="rounded-lg border border-gray-300 px-3 py-1 hover:bg-gray-50" onClick={() => setOpen(true)}>
            + 기간제 선생님 등록
          </button>
        )}
      </div>
      {covers.length > 0 && (
        <ul className="space-y-1">
          {[...covers]
            .sort((a, b) => a.from.localeCompare(b.from))
            .map((cv) => (
              <li key={cv.id} className={`flex flex-wrap items-center gap-2 ${cv.to < today ? "text-gray-400" : ""}`}>
                <span>
                  <b>{nameOf(cv.teacherId)}</b> 대신 <b>{nameOf(cv.coverTeacherId)}</b> · {formatDate(cv.from)} ~ {formatDate(cv.to)}
                  {cv.to < today && " (끝남)"}
                </span>
                {canEdit && (
                  <button
                    disabled={busy}
                    className="text-xs text-red-600 underline"
                    onClick={() => {
                      if (confirm(`${nameOf(cv.teacherId)} → ${nameOf(cv.coverTeacherId)} 기간제 등록을 지울까요? (교사 명단의 기간제 선생님은 남습니다)`))
                        saveSchool({ ...data, covers: covers.filter((x) => x.id !== cv.id) });
                    }}
                  >
                    지우기
                  </button>
                )}
              </li>
            ))}
        </ul>
      )}
      {open && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg bg-gray-50 p-3">
          <label>
            <span className="block text-xs text-gray-500">쉬는 선생님</span>
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1.5">
              <option value="">선택</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {teacherLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs text-gray-500">기간제 선생님</span>
            <select value={coverId} onChange={(e) => setCoverId(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1.5">
              <option value="new">+ 새로 넣기</option>
              {teachers
                .filter((t) => t.id !== teacherId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {teacherLabel(t)}
                  </option>
                ))}
            </select>
          </label>
          {coverId === "new" && (
            <label>
              <span className="block text-xs text-gray-500">이름 또는 별칭</span>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="예: 6-바다 기간제"
                className="w-40 rounded border border-gray-300 px-2 py-1.5"
              />
            </label>
          )}
          <label>
            <span className="block text-xs text-gray-500">첫날</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1" />
          </label>
          <label>
            <span className="block text-xs text-gray-500">마지막 날</span>
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1" />
          </label>
          <label className="flex items-center gap-1 pb-1.5">
            <input type="checkbox" checked={noSub} onChange={(e) => setNoSub(e.target.checked)} />
            기간제 선생님은 보결 순번에서 빼기
          </label>
          <button
            disabled={busy}
            onClick={add}
            className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            등록
          </button>
          <button className="px-2 py-1.5 text-gray-500 underline" onClick={() => setOpen(false)}>
            취소
          </button>
          <p className="w-full text-xs text-gray-500">
            등록하면 그 기간 쉬는 선생님의 모든 수업이 기간제 선생님 수업으로 바뀌고, 쉬는 선생님은 보결 순번에서 빠집니다. 기간제 선생님은 [⚙️ 설정] →
            교사 명단에도 들어갑니다.
          </p>
          {error && <p className="w-full rounded bg-red-50 px-2 py-1 text-red-700">⚠ {error}</p>}
        </div>
      )}
    </div>
  );
}