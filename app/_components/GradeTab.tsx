"use client";

// [n학년] 탭: 외부강사 프로그램 입력 → 자동 배정(추천 안 비교) → 전·후 시간표 → 회차 옮기기 → 확정 (CLAUDE.md §7)
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { EventsSection } from "@/app/_components/EventsSection";
import { formatDate } from "@/app/_components/SubstituteTab";
import { addDays, mondayOf, weekDates } from "@/lib/scheduler/dates";
import {
  alternativesFor,
  changesOf,
  generatePlans,
  moveSession,
  summarize,
  type Plan,
} from "@/lib/scheduler/externalAssign";
import { TimetableGrid } from "@/lib/scheduler/grid";
import { newId, nextSchoolDay, todayString } from "@/lib/substitute/rules";
import {
  PATTERN_LABELS,
  WEEKDAYS,
  WEEKDAY_LABELS,
  type CellChange,
  type ExternalProgram,
  type OffDay,
  type ExternalSession,
  type GradeData,
  type ProgramPattern,
  type SchoolData,
  type SpecialistRequest,
  type Weekday,
} from "@/lib/types";

const btn = "rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";

export function GradeTab({ grade }: { grade: number }) {
  const { session, saveGrade, busy } = useApp();
  const loaded = session?.loaded;
  const [editing, setEditing] = useState<ExternalProgram | null>(null);
  const [planning, setPlanning] = useState<string | null>(null);
  if (!loaded) return null;
  const data = loaded.data;
  const gradeData: GradeData = loaded.grades[grade] ?? { programs: [] };
  const canEdit = session?.role?.kind === "grade" && session.role.grade === grade;
  const classes = data.classes.filter((c) => c.grade === grade);

  const save = (programs: ExternalProgram[]) => saveGrade(grade, { ...gradeData, programs });
  const upsert = async (p: ExternalProgram) => {
    const exists = gradeData.programs.some((x) => x.id === p.id);
    const ok = await save(exists ? gradeData.programs.map((x) => (x.id === p.id ? p : x)) : [...gradeData.programs, p]);
    if (ok) setEditing(null);
    return ok;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{grade}학년 외부강사</h2>
          <p className="text-sm text-gray-600">
            {canEdit
              ? "프로그램을 넣고 [자동 배정]을 누르면 반마다 들어갈 날짜·교시를 찾아 줍니다."
              : `${grade}학년 부장 역할에서 편집할 수 있습니다. 지금은 보기만 됩니다.`}
          </p>
        </div>
        {canEdit && !editing && (
          <button data-tour="grade-add-program" className={btnPrimary} onClick={() => setEditing(emptyProgram(grade, classes.map((c) => c.id)))}>
            + 외부강사 프로그램 추가
          </button>
        )}
      </div>

      {classes.length > 0 && (
        <GradeWeekView data={data} classIds={classes.map((c) => c.id)} changes={loaded.changes ?? []} />
      )}

      {classes.length === 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{grade}학년 학급이 없습니다. 먼저 기초시간표를 올려 주세요.</p>
      )}

      {editing && (
        <ProgramForm
          key={editing.id}
          initial={editing}
          classIds={classes.map((c) => c.id)}
          maxPeriods={data.school.maxPeriods}
          offDays={data.calendar ?? []}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={upsert}
        />
      )}

      {gradeData.programs.length === 0 && !editing && (
        <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-600">아직 등록된 외부강사 프로그램이 없습니다.</p>
      )}

      {gradeData.programs.map((p) => (
        <ProgramCard
          key={p.id}
          program={p}
          data={data}
          allPrograms={Object.values(loaded.grades).flatMap((g) => g.programs)}
          eventChanges={loaded.eventChanges ?? []}
          canEdit={canEdit}
          busy={busy}
          planning={planning === p.id}
          onPlan={(on) => setPlanning(on ? p.id : null)}
          onEdit={() => setEditing(p)}
          onDelete={() => {
            if (confirm(`'${p.name}' 프로그램을 지울까요? 확정된 회차도 함께 지워집니다.`)) {
              save(gradeData.programs.filter((x) => x.id !== p.id));
            }
          }}
          onSaveSessions={async (sessions) => {
            const ok = await save(gradeData.programs.map((x) => (x.id === p.id ? { ...x, sessions } : x)));
            if (ok) setPlanning(null);
            return ok;
          }}
        />
      ))}

      <EventsSection
        grade={grade}
        data={data}
        gradeData={gradeData}
        canEdit={canEdit}
        busy={busy}
        save={(next) => saveGrade(grade, next)}
        onReplan={(programId) => {
          setPlanning(programId);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    </div>
  );
}

function emptyProgram(grade: number, classIds: string[]): ExternalProgram {
  // 처음 값: 다음 주 월요일 ~ 4주 뒤 금요일 (12/3: '오늘~오늘'이면 자동 배정이 거의 안 됨)
  const start = addDays(mondayOf(todayString()), 7);
  return {
    id: newId("prog"),
    grade,
    name: "",
    instructor: "",
    classIds,
    hoursPerClass: 2,
    blockSize: 1,
    slots: [],
    startDate: start,
    endDate: addDays(start, 25),
    excludeDates: [],
    pattern: "weekly",
    perDay: 4,
    sessions: [],
  };
}

// ---------------- 프로그램 입력 ----------------

function ProgramForm({
  initial,
  classIds,
  maxPeriods,
  offDays,
  busy,
  onCancel,
  onSave,
}: {
  initial: ExternalProgram;
  classIds: string[];
  maxPeriods: number;
  /** 학사일정 쉬는 날 (자동으로 빠짐, 기간 안의 것만 보여 준다) */
  offDays: OffDay[];
  busy: boolean;
  onCancel: () => void;
  onSave: (p: ExternalProgram) => Promise<boolean>;
}) {
  const [p, setP] = useState(initial);
  const [exclude, setExclude] = useState("");
  const set = (patch: Partial<ExternalProgram>) => setP((x) => ({ ...x, ...patch }));
  const hasSlot = (weekday: Weekday, period: number) => p.slots.some((s) => s.weekday === weekday && s.period === period);
  // 칸을 누른 채 끌면 여러 칸을 한 번에 고르거나 지운다 (누른 칸의 반대 상태로 칠함)
  const [paint, setPaint] = useState<boolean | null>(null);
  const setSlot = (weekday: Weekday, period: number, on: boolean) =>
    setP((x) => {
      const has = x.slots.some((s) => s.weekday === weekday && s.period === period);
      if (has === on) return x;
      return {
        ...x,
        slots: on ? [...x.slots, { weekday, period }] : x.slots.filter((s) => !(s.weekday === weekday && s.period === period)),
      };
    });
  const allPeriods = Array.from({ length: maxPeriods }, (_, i) => i + 1);
  const toggleColumn = (weekday: Weekday) => {
    const on = !allPeriods.every((q) => hasSlot(weekday, q));
    allPeriods.forEach((q) => setSlot(weekday, q, on));
  };
  const toggleRow = (period: number) => {
    const on = !WEEKDAYS.every((d) => hasSlot(d, period));
    WEEKDAYS.forEach((d) => setSlot(d, period, on));
  };
  const autoOff = offDays.filter((d) => d.date >= p.startDate && d.date <= p.endDate);
  const problems = [
    !p.name.trim() && "프로그램명을 넣어 주세요",
    !p.instructor.trim() && "강사(별칭)를 넣어 주세요",
    p.classIds.length === 0 && "대상 반을 하나 이상 골라 주세요",
    p.slots.length === 0 && "강사가 올 수 있는 요일·교시를 골라 주세요",
    p.startDate > p.endDate && "기간의 시작일이 종료일보다 늦습니다",
    p.hoursPerClass < 1 && "차시는 1 이상이어야 합니다",
  ].filter(Boolean) as string[];
  const confirmedNote = initial.sessions.length > 0;
  // [추가]·[고치기]를 누르면 입력 칸이 시간표 아래에 생기므로 그 자리로 내려간다 (12/3)
  const formRef = useRef<HTMLElement>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <section ref={formRef} className="scroll-mt-4 space-y-4 rounded-xl border-2 border-blue-300 bg-blue-50/30 p-5">
      <h3 className="font-semibold">{initial.name ? `'${initial.name}' 고치기` : "외부강사 프로그램 추가"}</h3>
      {confirmedNote && (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">
          이미 확정된 회차가 있습니다. 저장하면 확정 회차는 그대로 두고, 다시 [자동 배정]해야 바뀝니다.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="block font-medium">프로그램명</span>
          <input value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="예: 코딩 교실" className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" />
        </label>
        <label className="text-sm">
          <span className="block font-medium">강사 (별칭)</span>
          <input value={p.instructor} onChange={(e) => set({ instructor: e.target.value })} placeholder="예: 코딩강사A" className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" />
          <span className="text-xs text-gray-500">같은 별칭이면 같은 강사로 보고, 다른 프로그램과 시간이 겹치지 않게 합니다.</span>
        </label>
      </div>

      <div className="text-sm">
        <span className="font-medium">대상 반</span>
        <div className="mt-1 flex flex-wrap gap-3">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={p.classIds.length === classIds.length}
              onChange={(e) => set({ classIds: e.target.checked ? classIds : [] })}
            />
            전체
          </label>
          {classIds.map((id) => (
            <label key={id} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={p.classIds.includes(id)}
                onChange={(e) => set({ classIds: e.target.checked ? [...p.classIds, id] : p.classIds.filter((x) => x !== id) })}
              />
              {id}
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        <label>
          <span className="block font-medium">반마다 차시</span>
          <input type="number" min={1} max={40} value={p.hoursPerClass} onChange={(e) => set({ hoursPerClass: Math.max(1, Number(e.target.value)) })} className="mt-1 w-20 rounded border border-gray-300 px-2 py-1" /> 차시
        </label>
        <label>
          <span className="block font-medium">한 번에</span>
          <select value={p.blockSize} onChange={(e) => set({ blockSize: Number(e.target.value) as 1 | 2 })} className="mt-1 rounded border border-gray-300 px-2 py-1">
            <option value={1}>1차시씩</option>
            <option value={2}>2차시 연속 (블록)</option>
          </select>
        </label>
        <label>
          <span className="block font-medium">기간</span>
          <input type="date" value={p.startDate} onChange={(e) => e.target.value && set({ startDate: e.target.value })} className="mt-1 rounded border border-gray-300 px-2 py-1" />
          {" ~ "}
          <input type="date" value={p.endDate} onChange={(e) => e.target.value && set({ endDate: e.target.value })} className="mt-1 rounded border border-gray-300 px-2 py-1" />
        </label>
      </div>

      <div className="text-sm">
        <span className="font-medium">강사가 올 수 있는 요일·교시</span>{" "}
        <span className="text-xs text-gray-500">(칸을 누른 채 끌면 여러 칸을 한 번에 · 요일·교시 이름을 누르면 줄 전체)</span>
        <table
          className="mt-1 select-none border-collapse text-center text-xs"
          onMouseLeave={() => setPaint(null)}
          onMouseUp={() => setPaint(null)}
        >
          <thead>
            <tr>
              <th className="border p-1"></th>
              {WEEKDAYS.map((d) => (
                <th key={d} className="w-12 border p-0">
                  <button type="button" onClick={() => toggleColumn(d)} className="w-full p-1 hover:bg-blue-50" title={`${WEEKDAY_LABELS[d]}요일 전체`}>
                    {WEEKDAY_LABELS[d]}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {allPeriods.map((period) => (
              <tr key={period}>
                <td className="border p-0">
                  <button type="button" onClick={() => toggleRow(period)} className="w-full px-2 py-1 hover:bg-blue-50" title={`${period}교시 전체`}>
                    {period}교시
                  </button>
                </td>
                {WEEKDAYS.map((d) => (
                  <td key={d} className="border p-0">
                    <div
                      role="checkbox"
                      aria-checked={hasSlot(d, period)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        const on = !hasSlot(d, period);
                        setPaint(on);
                        setSlot(d, period, on);
                      }}
                      onMouseEnter={() => paint !== null && setSlot(d, period, paint)}
                      className={`flex h-7 w-full cursor-pointer items-center justify-center ${hasSlot(d, period) ? "bg-blue-600 text-white" : "hover:bg-blue-50"}`}
                    >
                      {hasSlot(d, period) ? "✓" : ""}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="text-sm">
        <span className="font-medium">빼는 날짜</span>
        {autoOff.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
            <span className="text-gray-600">학사일정에서 자동으로 빠짐:</span>
            {autoOff.map((d) => (
              <span key={d.date} className="rounded-full bg-gray-200 px-2 py-0.5 text-gray-700" title={d.name}>
                {formatDate(d.date)} {d.name}
              </span>
            ))}
          </div>
        )}
        <div className="mt-1 text-xs text-gray-500">
          공휴일·방학 등 학사일정 쉬는 날은 자동으로 빠집니다. 이 프로그램만 따로 빼야 하는 날(강사 사정 등)이 있으면 아래에서 추가하세요.
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {p.excludeDates.map((d) => (
            <span key={d} className="rounded-full bg-gray-100 px-2 py-0.5">
              {formatDate(d)}{" "}
              <button type="button" onClick={() => set({ excludeDates: p.excludeDates.filter((x) => x !== d) })} className="text-gray-500">
                ✕
              </button>
            </span>
          ))}
          <input type="date" value={exclude} onChange={(e) => setExclude(e.target.value)} className="rounded border border-gray-300 px-2 py-1" />
          <button
            type="button"
            className={btn}
            disabled={!exclude}
            onClick={() => {
              if (exclude && !p.excludeDates.includes(exclude)) set({ excludeDates: [...p.excludeDates, exclude].sort() });
              setExclude("");
            }}
          >
            추가
          </button>
        </div>
      </div>

      <div className="text-sm">
        <span className="font-medium">진행 패턴</span>
        <div className="mt-1 space-y-1">
          {(Object.keys(PATTERN_LABELS) as ProgramPattern[]).map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="radio" checked={p.pattern === k} onChange={() => set({ pattern: k })} />
              {PATTERN_LABELS[k]}
              {k === "rotation" && p.pattern === "rotation" && (
                <span>
                  — 하루 최대{" "}
                  <input type="number" min={1} max={20} value={p.perDay} onChange={(e) => set({ perDay: Math.max(1, Number(e.target.value)) })} className="w-14 rounded border border-gray-300 px-1" /> 반
                </span>
              )}
            </label>
          ))}
        </div>
      </div>

      {problems.length > 0 && <p className="text-sm text-red-600">{problems.join(" · ")}</p>}
      <div className="flex gap-2">
        <button className={btnPrimary} disabled={busy || problems.length > 0} onClick={() => onSave({ ...p, name: p.name.trim(), instructor: p.instructor.trim() })}>
          저장
        </button>
        <button className={btn} onClick={onCancel}>
          취소
        </button>
      </div>
    </section>
  );
}

// ---------------- 프로그램 카드 ----------------

function ProgramCard(props: {
  program: ExternalProgram;
  data: SchoolData;
  allPrograms: ExternalProgram[];
  /** 모든 학년 행사가 바꾼 칸 (외부강사는 이 칸을 피한다) */
  eventChanges: CellChange[];
  canEdit: boolean;
  busy: boolean;
  planning: boolean;
  onPlan: (on: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onSaveSessions: (sessions: ExternalSession[]) => Promise<boolean>;
}) {
  const { program: p, data } = props;
  const confirmed = p.sessions.length > 0;
  const summary = useMemo(() => summarize(data, p, p.sessions), [data, p]);
  const slotsText = WEEKDAYS.map((d) => {
    const ps = p.slots.filter((s) => s.weekday === d).map((s) => s.period).sort((a, b) => a - b);
    return ps.length ? `${WEEKDAY_LABELS[d]} ${ps.join("·")}` : null;
  })
    .filter(Boolean)
    .join(", ");
  // 다른 프로그램이 이미 확정한 변경 (그 위에 얹어 배정한다)
  const existing = useMemo(
    () => [...changesOf(props.allPrograms.filter((x) => x.id !== p.id)), ...props.eventChanges],
    [props.allPrograms, props.eventChanges, p.id],
  );

  return (
    <article className="space-y-3 rounded-xl border border-gray-200 p-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            {p.name} <span className="text-sm font-normal text-gray-500">· {p.instructor}</span>
          </h3>
          <p className="text-sm text-gray-600">
            {p.classIds.join(", ")} · 반마다 {p.hoursPerClass}차시{p.blockSize === 2 ? " (2차시 연속)" : ""} · {PATTERN_LABELS[p.pattern].split(" ")[0]}
            {p.pattern === "rotation" ? ` 하루 ${p.perDay}반` : ""}
          </p>
          <p className="text-xs text-gray-500">
            {formatDate(p.startDate)} ~ {formatDate(p.endDate)} · 가능: {slotsText || "없음"}
            {p.excludeDates.length > 0 && ` · 빼는 날 ${p.excludeDates.length}일`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {confirmed ? (
            <span className="rounded-full bg-green-600 px-3 py-1 text-sm text-white">
              확정 {summary.placedHours}/{summary.neededHours}차시
            </span>
          ) : (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-sm text-amber-800">배정 전</span>
          )}
          {props.canEdit && (
            <>
              {!props.planning && (
                <button data-tour="grade-auto" className={btnPrimary} disabled={props.busy} onClick={() => props.onPlan(true)}>
                  {confirmed ? "다시 배정" : "⚡ 자동 배정"}
                </button>
              )}
              <button className={btn} onClick={props.onEdit}>
                고치기
              </button>
              {confirmed && (
                <button
                  className={btn}
                  disabled={props.busy}
                  onClick={() => confirm("확정을 취소할까요? 배정된 회차가 모두 지워집니다.") && props.onSaveSessions([])}
                >
                  확정 취소
                </button>
              )}
              <button className={btn} onClick={props.onDelete}>
                지우기
              </button>
            </>
          )}
        </div>
      </header>

      {props.planning ? (
        <PlanPicker
          program={p}
          data={data}
          existing={existing}
          busy={props.busy}
          onCancel={() => props.onPlan(false)}
          onConfirm={props.onSaveSessions}
        />
      ) : (
        confirmed && <PlanDetail program={p} data={data} existing={existing} sessions={p.sessions} />
      )}
    </article>
  );
}

// ---------------- 추천 안 고르기 ----------------

function PlanPicker(props: {
  program: ExternalProgram;
  data: SchoolData;
  existing: CellChange[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: (sessions: ExternalSession[]) => Promise<boolean>;
}) {
  const result = useMemo(
    () => generatePlans(props.data, props.program, props.existing),
    [props.data, props.program, props.existing],
  );
  const [chosen, setChosen] = useState<Plan | null>(result.plans[0] ?? null);
  const [sessions, setSessions] = useState<ExternalSession[]>(result.plans[0]?.sessions ?? []);
  const choose = (plan: Plan) => {
    setChosen(plan);
    setSessions(plan.sessions);
  };

  if (result.plans.length === 0) {
    return <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">배정할 수 있는 안이 없습니다. 기간·요일·교시를 확인해 주세요.</p>;
  }
  const edited = chosen && sessions !== chosen.sessions;

  return (
    <div className="space-y-4 rounded-lg bg-gray-50 p-4">
      {result.capacityHours < result.neededHours && (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          ⚠ 강사가 올 수 있는 시간은 기간 동안 모두 <b>{result.capacityHours}차시</b>인데, 필요한 차시는 <b>{result.neededHours}차시</b>
          입니다.{result.busyHours > 0 && ` (같은 강사의 다른 프로그램 수업 ${result.busyHours}차시는 뺐습니다.)`} 강사는 한 번에 한 반만
          가르칠 수 있어서 모두 놓을 수 없습니다. 기간을 늘리거나 가능 요일·교시를 더 골라 주세요.
        </p>
      )}
      <div>
        <h4 className="font-semibold">추천 안 {result.plans.length}개</h4>
        <p className="text-xs text-gray-600">
          반마다 놓을 수 있는 자리가 모두 {result.candidateSlots}곳이라 경우의 수가 매우 많습니다. {result.tried}가지 방식으로 배치해 서로
          다른 안 {result.plans.length}개를 골랐습니다. (좋은 순: 다 놓았는지 → 전담 변경 요청이 적은지 → 빨리 끝나는지)
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full bg-white text-sm">
          <thead className="text-left text-xs text-gray-500">
            <tr>
              <th className="p-2"></th>
              <th className="p-2">안</th>
              <th className="p-2">배정 차시</th>
              <th className="p-2">전담 변경 요청</th>
              <th className="p-2">끝나는 날</th>
              <th className="p-2">빠지는 담임 수업 (전체)</th>
            </tr>
          </thead>
          <tbody>
            {result.plans.map((plan, i) => {
              const dropped = totalDropped(plan.dropped);
              return (
                <tr key={plan.id} onClick={() => choose(plan)} className={`cursor-pointer border-t ${chosen?.id === plan.id ? "bg-blue-50" : "hover:bg-gray-50"}`}>
                  <td className="p-2">
                    <input type="radio" readOnly checked={chosen?.id === plan.id} />
                  </td>
                  <td className="p-2 font-medium">
                    안 {i + 1} <span className="text-xs font-normal text-gray-500">({plan.label})</span>
                    {i === 0 && <span className="ml-1 rounded bg-blue-600 px-1.5 text-xs text-white">추천</span>}
                  </td>
                  <td className={`p-2 ${plan.placedHours < plan.neededHours ? "text-red-600" : ""}`}>
                    {plan.placedHours}/{plan.neededHours}
                  </td>
                  <td className={`p-2 ${plan.requests.length ? "text-red-600" : "text-green-700"}`}>{plan.requests.length}건</td>
                  <td className="p-2">{plan.endDate ? formatDate(plan.endDate) : "-"}</td>
                  <td className="p-2 text-xs text-gray-600">{dropped || "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {chosen && (
        <>
          <PlanDetail
            program={props.program}
            data={props.data}
            existing={props.existing}
            sessions={sessions}
            onMove={(id, to) => setSessions((list) => moveSession(list, id, to))}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={btnPrimary}
              disabled={props.busy}
              onClick={() => {
                // 덜 놓은 채 확정하면 한 번 묻는다 (12/3)
                const placed = sessions.reduce((n, s) => n + s.periods.length, 0);
                if (
                  placed < result.neededHours &&
                  !confirm(
                    `아직 ${result.neededHours - placed}차시를 놓지 못했습니다 (${placed}/${result.neededHours}차시).
` +
                      "이대로 확정할까요? 나머지는 기간이나 요일·교시를 늘려 [다시 배정]하면 됩니다.",
                  )
                )
                  return;
                props.onConfirm(sessions);
              }}
            >
              이 안으로 확정
            </button>
            {edited && (
              <button className={btn} onClick={() => setSessions(chosen.sessions)}>
                옮긴 것 되돌리기
              </button>
            )}
            <button className={btn} onClick={props.onCancel}>
              닫기
            </button>
            <span className="text-xs text-gray-500">확정하면 {props.program.grade}학년.json 에 저장되고, 보결 빈 시간 계산에도 반영됩니다.</span>
          </div>
        </>
      )}
    </div>
  );
}

function totalDropped(dropped: Record<string, Record<string, number>>): string {
  const sum: Record<string, number> = {};
  for (const bySubject of Object.values(dropped)) for (const [s, n] of Object.entries(bySubject)) sum[s] = (sum[s] ?? 0) + n;
  return Object.entries(sum)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => `${s} ${n}`)
    .join(", ");
}

// ---------------- 안 자세히: 변경 요청 · 반별 전후 시간표 · 회차 옮기기 ----------------

export function requestText(r: SpecialistRequest, nameOf: (id: string) => string): string {
  const from = `${formatDate(r.from.date)} ${r.from.period}교시 ${r.from.classId} ${r.subject}`;
  const to = `${formatDate(r.to.date)} ${r.to.period}교시`;
  return r.kind === "swapWithClass"
    ? `${from} → ${to}로 (${r.otherClassId}반 ${r.subject}과 맞바꿈: ${r.otherClassId}반은 ${formatDate(r.from.date)} ${r.from.period}교시로)`
    : `${from} → ${to}로 옮김 (${nameOf(r.teacherId)} 선생님 빈 시간)`;
}

function PlanDetail(props: {
  program: ExternalProgram;
  data: SchoolData;
  existing: CellChange[];
  sessions: ExternalSession[];
  onMove?: (sessionId: string, to: ReturnType<typeof alternativesFor>[number]) => void;
}) {
  const { program, data, sessions } = props;
  const summary = summarize(data, program, sessions);
  const nameOf = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? id;
  const [classId, setClassId] = useState(program.classIds[0] ?? "");
  const classSessions = sessions.filter((s) => s.classId === classId).sort((a, b) => a.date.localeCompare(b.date));
  // 프로그램 기간의 모든 주 (회차가 없는 주도 넘겨 볼 수 있게)
  const weeks = programWeeks(program, sessions);
  const [week, setWeek] = useState<string | null>(null);
  const firstSessionWeek = sessions.length ? mondayOf([...sessions].sort((a, b) => a.date.localeCompare(b.date))[0].date) : null;
  const shownWeek = week && weeks.includes(week) ? week : (firstSessionWeek ?? weeks[0]);
  const weekIndex = weeks.indexOf(shownWeek);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const byTeacher = new Map<string, SpecialistRequest[]>();
  for (const r of summary.requests) byTeacher.set(r.teacherId, [...(byTeacher.get(r.teacherId) ?? []), r]);
  const message = [...byTeacher.entries()]
    .map(
      ([tid, rs]) =>
        `[${nameOf(tid)} 선생님께 수업 변경 요청]\n${program.name}(${program.instructor}) 수업 때문에 아래와 같이 수업 시간 변경을 부탁드립니다.\n` +
        rs.map((r) => `- ${requestText(r, nameOf)}`).join("\n"),
    )
    .join("\n\n");

  return (
    <div className="space-y-4">
      {summary.unplaced.length > 0 && (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <b>배정하지 못한 회차</b>
          <ul className="list-disc pl-5">
            {summary.unplaced.map((u) => (
              <li key={u.classId}>
                {u.classId}: {u.missing}회 — {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {byTeacher.size > 0 && (
        <div className="space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="text-red-800">⚠ 전담·원어민 선생님께 수업 변경 요청 {summary.requests.length}건</b>
            <button
              className={btn}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  alert("복사하지 못했습니다.");
                }
              }}
            >
              {copied ? "복사했습니다 ✓" : "요청 문구 복사"}
            </button>
          </div>
          {[...byTeacher.entries()].map(([tid, rs]) => (
            <div key={tid}>
              <div className="font-medium">{nameOf(tid)}</div>
              <ul className="list-disc pl-5 text-gray-700">
                {rs.map((r, i) => (
                  <li key={i}>{requestText(r, nameOf)}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <b>전체 반 시간표</b>
          <button className={btn} disabled={weekIndex <= 0} onClick={() => setWeek(weeks[weekIndex - 1])}>
            ◀ 이전 주
          </button>
          <span className="font-medium">
            {shownWeek ? `${formatDate(shownWeek)} ~ ${formatDate(weekDates(shownWeek)[4])}` : "-"}
          </span>
          <button className={btn} disabled={weekIndex < 0 || weekIndex >= weeks.length - 1} onClick={() => setWeek(weeks[weekIndex + 1])}>
            다음 주 ▶
          </button>
          <span className="flex flex-wrap gap-1 text-xs">
            <span className="rounded bg-red-500 px-1.5 font-bold text-white">외부강사</span>
            <span className="rounded bg-pink-100 px-1.5">전담 수업</span>
            <span className="rounded bg-yellow-200 px-1.5">담임 수업 바뀜</span>
            <span className="rounded border-2 border-red-500 px-1.5">전담 옮김(상대 반)</span>
            <span className="rounded bg-gray-200 px-1.5">쉬는 날</span>
          </span>
        </div>
        <p className="text-xs text-gray-500">반 이름을 누르면 아래에 그 반 회차 목록과 [옮기기]가 나옵니다.</p>
        {shownWeek && (
          <AllClassesWeek
            data={data}
            classIds={program.classIds}
            week={shownWeek}
            existing={props.existing}
            sessions={sessions}
            selected={classId}
            onSelect={setClassId}
          />
        )}
        {shownWeek && (
          <InstructorWeek data={data} program={program} week={shownWeek} existing={props.existing} sessions={sessions} />
        )}
      </div>

      <div>
        <b className="text-sm">{classId} 회차</b>
        <ul className="mt-1 space-y-1 text-sm">
          {classSessions.map((s, i) => (
            <li key={s.id} className="rounded bg-white px-2 py-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-10 text-gray-400">{i + 1}회</span>
                <span>
                  {formatDate(s.date)} {s.periods.join("·")}교시
                </span>
                {s.requests.length > 0 && <span className="rounded bg-red-100 px-1.5 text-xs text-red-700">전담 변경 {s.requests.length}</span>}
                {props.onMove && (
                  <button className="ml-auto text-xs text-blue-600 underline" onClick={() => setMovingId(movingId === s.id ? null : s.id)}>
                    {movingId === s.id ? "닫기" : "옮기기"}
                  </button>
                )}
              </div>
              {movingId === s.id && props.onMove && (
                <MoveList
                  data={data}
                  program={program}
                  sessions={sessions}
                  sessionId={s.id}
                  existing={props.existing}
                  onPick={(to) => {
                    props.onMove!(s.id, to);
                    setMovingId(null);
                    setWeek(mondayOf(to.date));
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </div>

      {Object.keys(summary.dropped).length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-600">빠지는 담임 수업 (나이스 입력 참고용)</summary>
          <ul className="mt-1 grid gap-1 sm:grid-cols-2">
            {Object.entries(summary.dropped)
              .sort()
              .map(([cid, subj]) => (
                <li key={cid} className="text-gray-700">
                  <b>{cid}</b>:{" "}
                  {Object.entries(subj)
                    .map(([s, n]) => `${s} ${n}`)
                    .join(", ")}
                </li>
              ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function MoveList(props: {
  data: SchoolData;
  program: ExternalProgram;
  sessions: ExternalSession[];
  sessionId: string;
  existing: CellChange[];
  onPick: (to: ReturnType<typeof alternativesFor>[number]) => void;
}) {
  const alts = useMemo(
    () => alternativesFor(props.data, props.program, props.sessions, props.sessionId, props.existing),
    [props.data, props.program, props.sessions, props.sessionId, props.existing],
  );
  if (alts.length === 0) return <p className="mt-1 text-xs text-gray-500">옮길 수 있는 다른 자리가 없습니다.</p>;
  return (
    <div className="mt-1 flex max-h-40 flex-wrap gap-1 overflow-auto">
      {alts.map((a) => (
        <button
          key={`${a.date}-${a.periods[0]}`}
          onClick={() => props.onPick(a)}
          className={`rounded border px-2 py-0.5 text-xs hover:bg-blue-50 ${a.cost ? "border-red-300 text-red-700" : "border-gray-300"}`}
          title={a.cost ? "전담 수업을 옮겨야 하는 자리" : "담임 수업 자리"}
        >
          {formatDate(a.date)} {a.periods.join("·")}교시{a.cost ? " ⚠" : ""}
        </button>
      ))}
    </div>
  );
}

/** 프로그램 기간에 걸친 모든 주의 월요일 (회차가 기간 밖에 있어도 포함) */
function programWeeks(program: ExternalProgram, sessions: ExternalSession[]): string[] {
  const set = new Set<string>();
  if (program.startDate <= program.endDate) {
    for (let w = mondayOf(program.startDate); w <= program.endDate; w = addDays7(w)) {
      set.add(w);
      if (set.size > 60) break;
    }
  }
  for (const s of sessions) set.add(mondayOf(s.date));
  return [...set].sort();
}

const addDays7 = (monday: string, weeks = 1) => {
  const [y, m, d] = monday.split("-").map(Number);
  const dt = new Date(y, m - 1, d + 7 * weeks);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
};

const HEADER_COLORS = ["bg-red-500", "bg-orange-400", "bg-yellow-300", "bg-lime-400", "bg-cyan-400", "bg-blue-500", "bg-violet-500", "bg-fuchsia-500"];

/**
 * 고른 주의 학년 전체 반 시간표 (반마다 작은 표: 세로 교시 × 가로 월~금, 한 줄에 4반)
 * 사용자가 보내 준 학교 엑셀 형식을 따랐다.
 */
export function AllClassesWeek(props: {
  data: SchoolData;
  classIds: string[];
  week: string;
  existing: CellChange[];
  sessions: ExternalSession[];
  selected: string;
  onSelect: (classId: string) => void;
}) {
  const { data, week } = props;
  const planChanges = props.sessions.flatMap((s) => s.changes);
  const grid = new TimetableGrid(data, [...props.existing, ...planChanges]);
  const base = new TimetableGrid(data, props.existing);
  const changed = new Set(planChanges.map((c) => `${c.classId}|${c.date}|${c.period}`));
  // 맞바꾼 칸에 상대 반 표시
  const partner = new Map<string, string>();
  for (const s of props.sessions) {
    for (const r of s.requests) {
      if (r.kind === "swapWithClass" && r.otherClassId) {
        partner.set(`${r.from.classId}|${r.to.date}|${r.to.period}`, r.otherClassId);
        partner.set(`${r.otherClassId}|${r.from.date}|${r.from.period}`, r.from.classId);
      } else {
        partner.set(`${r.from.classId}|${r.to.date}|${r.to.period}`, "옮김");
      }
    }
  }
  const typeOf = (id: string | null) => (id ? data.teachers.find((t) => t.id === id)?.type : undefined);
  const dates = weekDates(week);
  const off = new Map((data.calendar ?? []).map((d) => [d.date, d.name]));
  const periods = Array.from({ length: data.school.maxPeriods }, (_, i) => i + 1);
  const shortName = (classId: string) => data.classes.find((c) => c.id === classId)?.name ?? classId;

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {props.classIds.map((classId, ci) => (
        <table key={classId} className={`w-full table-fixed border-collapse bg-white text-center text-[11px] ${props.selected === classId ? "ring-2 ring-blue-500" : ""}`}>
          <thead>
            <tr>
              <th className="w-8 border border-gray-400 p-0">
                <button
                  onClick={() => props.onSelect(classId)}
                  className={`w-full px-0.5 py-1 font-bold ${HEADER_COLORS[ci % HEADER_COLORS.length]} text-white`}
                  title={`${classId} 회차 보기`}
                >
                  {shortName(classId)}
                </button>
              </th>
              {dates.map((d, i) => (
                <th key={d} className={`border border-gray-400 py-1 font-semibold ${off.has(d) ? "bg-gray-200 text-gray-500" : "bg-gray-50"}`} title={off.get(d) ?? formatDate(d)}>
                  {"월화수목금"[i]}
                  {off.has(d) && <span className="block text-[9px] font-normal">쉬는 날</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p}>
                <td className="border border-gray-400 bg-gray-50 font-semibold">{p}</td>
                {dates.map((d) => {
                  if (off.has(d)) return <td key={d} className="border border-gray-400 bg-gray-200" />;
                  const key = `${classId}|${d}|${p}`;
                  const cell = grid.cell(d, classId, p);
                  const before = base.cell(d, classId, p);
                  const isChanged = changed.has(key);
                  const type = typeOf(cell?.teacherId ?? null);
                  const other = partner.get(key);
                  const specialist = !cell?.external && !cell?.event && (type === "specialist" || type === "native");
                  const cls = [
                    "h-7 border border-gray-400 px-0.5 leading-tight",
                    cell?.external ? "bg-red-500 font-bold text-white" : "",
                    cell?.event ? "bg-violet-100 font-bold text-violet-700" : "",
                    specialist ? (isChanged ? "bg-pink-100 outline outline-2 -outline-offset-2 outline-red-500" : "bg-pink-100") : "",
                    !cell?.external && !cell?.event && !specialist && isChanged ? "bg-yellow-200" : "",
                  ].join(" ");
                  const title = cell
                    ? `${formatDate(d)} ${p}교시: ${cell.subject}${cell.external ? ` (${cell.external.instructor} + 담임)` : ""}${isChanged && before ? ` / 원래 ${before.subject}` : ""}`
                    : "";
                  return (
                    <td key={d} className={cls} title={title}>
                      {cell ? (
                        <span className="block truncate">
                          {cell.subject}
                          {other && <span className="font-normal">({other === "옮김" ? "옮김" : shortName(other)})</span>}
                        </span>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

/** 학년 탭 맨 위: 그 주 우리 학년 실제 시간표 (외부강사·행사·쉬는 날 반영), 주 넘기기 */
function GradeWeekView(props: { data: SchoolData; classIds: string[]; changes: CellChange[] }) {
  const [week, setWeek] = useState(() =>
    mondayOf(nextSchoolDay(todayString(), (props.data.calendar ?? []).map((d) => d.date))),
  );
  const [open, setOpen] = useState(true);
  return (
    <section className="space-y-2 rounded-xl border border-gray-200 p-4" data-tour="grade-week">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button onClick={() => setOpen((o) => !o)} className="font-semibold">
          {open ? "▾" : "▸"} 우리 학년 주간 시간표
        </button>
        {open && (
          <>
            <button className={btn} onClick={() => setWeek((w) => addDays7(w, -1))}>
              ◀ 이전 주
            </button>
            <span className="font-medium">
              {formatDate(week)} ~ {formatDate(weekDates(week)[4])}
            </span>
            <button className={btn} onClick={() => setWeek((w) => addDays7(w))}>
              다음 주 ▶
            </button>
            <span className="flex flex-wrap gap-1 text-xs">
              <span className="rounded bg-red-500 px-1.5 font-bold text-white">외부강사</span>
              <span className="rounded bg-violet-100 px-1.5 font-bold text-violet-700">행사</span>
              <span className="rounded bg-pink-100 px-1.5">전담 수업</span>
              <span className="rounded bg-gray-200 px-1.5">쉬는 날</span>
            </span>
          </>
        )}
      </div>
      {open && (
        <>
          <p className="text-xs text-gray-500">확정된 외부강사 수업과 행사, 학사일정 쉬는 날이 모두 반영된 그 주의 실제 시간표입니다.</p>
          <AllClassesWeek data={props.data} classIds={props.classIds} week={week} existing={props.changes} sessions={[]} selected="" onSelect={() => {}} />
        </>
      )}
    </section>
  );
}

/**
 * 강사 입장의 그 주 시간표: 언제 어느 반에 들어가는지 (같은 강사 별칭의 다른 프로그램도 함께)
 * 연한 파랑 = 강사가 올 수 있다고 한 시간 중 비어 있는 칸
 */
function InstructorWeek(props: {
  data: SchoolData;
  program: ExternalProgram;
  week: string;
  existing: CellChange[];
  sessions: ExternalSession[];
}) {
  const { data, program, week } = props;
  const dates = weekDates(week);
  const off = new Map((data.calendar ?? []).map((d) => [d.date, d.name]));
  const periods = Array.from({ length: data.school.maxPeriods }, (_, i) => i + 1);
  const at = new Map<string, { classId: string; name: string; mine: boolean }>();
  for (const ch of [...props.existing, ...props.sessions.flatMap((x) => x.changes)]) {
    const ext = ch.after.external;
    if (!ext || ext.instructor !== program.instructor || !dates.includes(ch.date)) continue;
    at.set(`${ch.date}|${ch.period}`, { classId: ch.classId, name: ch.after.subject, mine: ext.programId === program.id });
  }
  const available = (d: string, p: number) => {
    const wd = "월화수목금".indexOf("월화수목금"[dates.indexOf(d)]) + 1;
    return program.slots.some((sl) => sl.weekday === wd && sl.period === p);
  };
  const count = [...at.values()].filter((x) => x.mine).length;

  return (
    <div className="space-y-1 pt-2">
      <div className="text-sm">
        <b>강사 시간표 — {program.instructor}</b>{" "}
        <span className="text-xs text-gray-500">
          이번 주 {count}차시 · 연한 파랑 = 올 수 있는 시간 중 빈 칸 · 회색 글씨 = 같은 강사의 다른 프로그램
        </span>
      </div>
      <table className="w-full max-w-xl table-fixed border-collapse bg-white text-center text-xs">
        <thead>
          <tr>
            <th className="w-10 border border-gray-400 bg-gray-50"></th>
            {dates.map((d) => (
              <th key={d} className={`border border-gray-400 py-1 ${off.has(d) ? "bg-gray-200 text-gray-500" : "bg-gray-50"}`}>
                {formatDate(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => (
            <tr key={p}>
              <td className="border border-gray-400 bg-gray-50 font-semibold">{p}</td>
              {dates.map((d) => {
                if (off.has(d)) return <td key={d} className="border border-gray-400 bg-gray-200" />;
                const hit = at.get(`${d}|${p}`);
                return (
                  <td
                    key={d}
                    className={`h-7 border border-gray-400 ${hit ? (hit.mine ? "bg-red-500 font-bold text-white" : "bg-gray-100 text-gray-500") : available(d, p) ? "bg-sky-50" : ""}`}
                    title={hit ? `${hit.classId} ${hit.name}` : available(d, p) ? "올 수 있는 시간 (비어 있음)" : ""}
                  >
                    {hit ? (hit.mine ? hit.classId : `${hit.classId} ${hit.name}`) : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
