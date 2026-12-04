"use client";

// [설정] 탭: 학교·기초시간표, 보결 규칙, 교사 명단
import { Fragment, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { CalendarEditor } from "@/app/_components/CalendarEditor";
import { OPEN_SETUP_EVENT } from "@/app/_components/HeaderTools";
import { SchoolSummary } from "@/app/_components/SchoolSummary";
import { sortTeachers, TYPE_LABELS } from "@/app/_components/teacherUtils";
import { TimetableImport } from "@/app/_components/TimetableImport";
import { HoursSummary, TeacherWeek } from "@/app/_components/HoursCheck";
import { teacherHourChecks } from "@/lib/timetable/hoursCheck";
import { defaultSubRules, resolveSubRules } from "@/lib/substitute/rules";
import { SORT_CRITERION_LABELS, type SchoolData, type SortCriterion, type SubRules, type TeacherType } from "@/lib/types";

const ALL_CRITERIA = Object.keys(SORT_CRITERION_LABELS) as SortCriterion[];

export function SettingsTab() {
  const { session } = useApp();
  const data = session?.loaded?.data;
  // 기초시간표가 없는 새 학교는 올리기 화면을 바로 펼친다
  const [showImport, setShowImport] = useState(() => (data?.baseTimetable.length ?? 0) === 0);
  if (!data) return null;
  const canEdit = session?.role?.kind === "admin";

  return (
    <div className="space-y-5">
      <SchoolSummary />
      <button
        onClick={() => window.dispatchEvent(new Event(OPEN_SETUP_EVENT))}
        className="rounded-xl border-2 border-blue-300 bg-blue-50 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-100"
      >
        🧭 {canEdit ? "처음 설정 화면 다시 보기 (학교·시간표·명단·보결 규칙 한 쪽씩)" : "프로그램 소개 다시 보기"}
      </button>
      {canEdit &&
        (showImport ? (
          <TimetableImport onDone={() => setShowImport(false)} />
        ) : (
          <button
            onClick={() => setShowImport(true)}
            className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700"
          >
            기초시간표 올리기 (나이스 PDF)
          </button>
        ))}
      {/* 정보가 많아 하나씩 펼쳐 보게 한다 (12/3) */}
      <Fold title="📆 학사일정 (쉬는 날)" desc="방학·휴업일·공휴일 — 외부강사 배정과 보결에서 뺍니다">
        <CalendarEditor data={data} canEdit={canEdit} />
      </Fold>
      <Fold title="📋 보결 규칙" desc="순번 기준, 보결에서 빼는 선생님, 하루·한 달 최대 횟수">
        <RulesEditor data={data} canEdit={canEdit} />
      </Fold>
      <Fold title="👥 교사 명단" desc={`${data.teachers.length}명 — 유형 바꾸기, 보결 제외, 선생님 추가`}>
        <TeacherList key={JSON.stringify(data.teachers)} data={data} canEdit={canEdit} />
      </Fold>
    </div>
  );
}

function Fold({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border-2 border-gray-200 bg-white">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 p-4 hover:bg-gray-50">
        <span className="text-lg font-bold">{title}</span>
        <span className="text-base text-gray-600">{desc}</span>
        <span className="ml-auto text-base font-semibold text-blue-700 group-open:hidden">펼치기 ▾</span>
        <span className="ml-auto hidden text-base font-semibold text-blue-700 group-open:inline">접기 ▴</span>
      </summary>
      <div className="px-2 pb-2">{children}</div>
    </details>
  );
}

function isValidRules(x: unknown): x is SubRules {
  const r = x as Partial<SubRules>;
  return (
    !!r &&
    Array.isArray(r.order) &&
    r.order.every((o) => ALL_CRITERIA.includes(o)) &&
    (r.skipHandling === "priority" || r.skipHandling === "pass") &&
    Array.isArray(r.excludeTypes) &&
    (r.lastResortTypes === undefined || Array.isArray(r.lastResortTypes)) &&
    typeof r.maxPerDay === "number" &&
    (r.maxPerMonth === undefined || typeof r.maxPerMonth === "number") &&
    typeof r.countFrom === "string" &&
    Array.isArray(r.fixedOrder)
  );
}

/**
 * 보결 규칙 편집. setup = 아직 규칙을 저장한 적 없는 학교에서 [보결] 탭 맨 위에 보이는 '처음 설정' 모양
 */
export function RulesEditor({ data, canEdit, setup = false }: { data: SchoolData; canEdit: boolean; setup?: boolean }) {
  const { saveSchool, busy } = useApp();
  const saved = resolveSubRules(data);
  const [rules, setRules] = useState<SubRules>(saved);
  const [notice, setNotice] = useState<string | null>(null);
  // 저장하거나 다시 읽어서 파일의 규칙이 바뀌면 편집 값도 새로 맞춘다 (안내 문구는 그대로 둔다)
  const savedJson = JSON.stringify(saved);
  const [baseJson, setBaseJson] = useState(savedJson);
  if (baseJson !== savedJson) {
    setBaseJson(savedJson);
    setRules(saved);
  }
  const dirty = JSON.stringify(rules) !== JSON.stringify(saved);
  const set = (patch: Partial<SubRules>) => setRules((r) => ({ ...r, ...patch }));
  const move = <T,>(list: T[], i: number, d: -1 | 1) => {
    const next = [...list];
    const j = i + d;
    if (j < 0 || j >= next.length) return list;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };

  // 고정 순번: 저장된 순서 → 나머지 교사(이름 순)
  const eligible = sortTeachers(data.teachers).filter((t) => !t.excludeFromSub && !rules.excludeTypes.includes(t.type));
  const fixedList = [
    ...rules.fixedOrder.filter((id) => eligible.some((t) => t.id === id)),
    ...eligible.filter((t) => !rules.fixedOrder.includes(t.id)).map((t) => t.id),
  ];
  const nameOf = (id: string) => data.teachers.find((t) => t.id === id)?.displayName ?? id;

  return (
    <section className={`space-y-4 rounded-xl border p-5 ${setup ? "border-blue-400 bg-blue-50/40 ring-2 ring-blue-100" : "border-gray-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {setup ? (
            <>
              <h2 className="text-lg font-semibold">📋 우리 학교 보결 규칙을 먼저 정해 주세요 (처음 한 번)</h2>
              <p className="text-sm text-gray-700">
                보결 규정은 학교마다 다릅니다. 특히 <b>3번(교사 유형별)</b>에서 교감·교장·비교과 선생님이 보결에 들어가는지
                확인해 주세요. 정한 뒤에도 [설정] 탭에서 언제든 바꿀 수 있습니다.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold">보결 규칙</h2>
              <p className="text-sm text-gray-600">학교 규정에 맞게 고르세요. 바꾸면 [보결] 탭의 순번이 바로 달라집니다.</p>
            </>
          )}
        </div>
        <div className="flex gap-2 text-sm">
          <button
            onClick={() => {
              const blob = new Blob([JSON.stringify(rules, null, 2)], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = "보결규칙.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }}
            className="rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50"
          >
            내보내기
          </button>
          {canEdit && (
            <label className="cursor-pointer rounded-lg border border-gray-300 px-3 py-1.5 hover:bg-gray-50">
              가져오기
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const parsed = JSON.parse(await file.text());
                    if (!isValidRules(parsed)) throw new Error();
                    // 다른 학교의 고정 순번(교사 id)은 우리 학교와 맞지 않으므로 비운다
                    setRules({ ...resolveSubRules({ school: data.school, subRules: parsed }), fixedOrder: [] });
                    setNotice("규칙을 불러왔습니다. 확인 후 [규칙 저장]을 눌러 주세요. (고정 순번은 우리 학교 교사로 다시 정해야 합니다)");
                  } catch {
                    setNotice("보결 규칙 파일이 아닙니다.");
                  }
                }}
              />
            </label>
          )}
        </div>
      </div>

      {notice && <p className="rounded-lg bg-blue-50 p-2 text-sm text-blue-800">{notice}</p>}

      <fieldset disabled={!canEdit} className="grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-medium">1. 정렬 기준 (위에서부터 먼저 적용)</h3>
          <ol className="mt-2 space-y-1">
            {rules.order.map((c, i) => (
              <li key={c} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-sm">
                <span className="text-gray-400">{i + 1}</span>
                <span className="flex-1">{SORT_CRITERION_LABELS[c]}</span>
                <button type="button" onClick={() => set({ order: move(rules.order, i, -1) })} className="px-1 text-gray-500" title="위로">
                  ▲
                </button>
                <button type="button" onClick={() => set({ order: move(rules.order, i, 1) })} className="px-1 text-gray-500" title="아래로">
                  ▼
                </button>
                <button
                  type="button"
                  onClick={() => set({ order: rules.order.filter((x) => x !== c) })}
                  className="px-1 text-gray-400 hover:text-red-600"
                  title="빼기"
                >
                  ✕
                </button>
              </li>
            ))}
          </ol>
          {rules.order.length < ALL_CRITERIA.length && (
            <select
              value=""
              onChange={(e) => e.target.value && set({ order: [...rules.order, e.target.value as SortCriterion] })}
              className="mt-2 rounded border border-gray-300 px-2 py-1 text-sm"
            >
              <option value="">+ 기준 추가</option>
              {ALL_CRITERIA.filter((c) => !rules.order.includes(c)).map((c) => (
                <option key={c} value={c}>
                  {SORT_CRITERION_LABELS[c]}
                </option>
              ))}
            </select>
          )}
          <p className="mt-1 text-xs text-gray-500">기준이 모두 같으면 고정 순번 → 이름 순으로 정합니다.</p>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-medium">2. 수업이 있어 건너뛴 교사</h3>
            <label className="mt-1 flex items-center gap-2 text-sm">
              <input type="radio" checked={rules.skipHandling === "priority"} onChange={() => set({ skipHandling: "priority" })} />
              다음 보결 때 <b>우선 배정</b>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={rules.skipHandling === "pass"} onChange={() => set({ skipHandling: "pass" })} />
              그냥 다음 순번으로 넘김
            </label>
          </div>
          <div>
            <h3 className="text-sm font-medium">3. 교사 유형별 순번 넣기</h3>
            <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {(Object.keys(TYPE_LABELS) as TeacherType[]).map((type) => {
                const mode = rules.excludeTypes.includes(type)
                  ? "exclude"
                  : rules.lastResortTypes.includes(type)
                    ? "last"
                    : "include";
                return (
                  <label key={type} className="flex items-center justify-between gap-2">
                    <span>{TYPE_LABELS[type]}</span>
                    <select
                      value={mode}
                      onChange={(e) => {
                        const v = e.target.value;
                        set({
                          excludeTypes: v === "exclude" ? [...rules.excludeTypes.filter((x) => x !== type), type] : rules.excludeTypes.filter((x) => x !== type),
                          lastResortTypes: v === "last" ? [...rules.lastResortTypes.filter((x) => x !== type), type] : rules.lastResortTypes.filter((x) => x !== type),
                        });
                      }}
                      className={`rounded border border-gray-300 px-1 py-0.5 ${mode === "exclude" ? "text-red-600" : mode === "last" ? "text-amber-700" : ""}`}
                    >
                      <option value="include">포함</option>
                      <option value="last">최후 순번</option>
                      <option value="exclude">제외</option>
                    </select>
                  </label>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              최후 순번: 목록 맨 뒤에 두고 <b>다른 교사가 모두 안 될 때만</b> 추천합니다 (예: 보건·사서·상담).
            </p>
            <p className="mt-1 text-xs text-gray-500">개별 교사는 아래 교사 명단에서 &lsquo;보결 제외&rsquo;로 뺍니다.</p>
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="text-sm">
              <span className="block font-medium">4. 하루 최대 보결</span>
              <input
                type="number"
                min={0}
                max={8}
                value={rules.maxPerDay}
                onChange={(e) => set({ maxPerDay: Math.max(0, Number(e.target.value)) })}
                className="mt-1 w-20 rounded border border-gray-300 px-2 py-1"
              />{" "}
              회 <span className="text-xs text-gray-500">(0 = 제한 없음)</span>
              <span className="mt-1 block text-xs text-gray-600">채운 선생님밖에 없으면</span>
              <select
                value={rules.dayLimitMode ?? "soft"}
                disabled={rules.maxPerDay === 0}
                onChange={(e) => set({ dayLimitMode: e.target.value as "soft" | "hard" })}
                className="mt-0.5 rounded border border-gray-300 px-2 py-1 text-sm disabled:opacity-50"
              >
                <option value="soft">어쩔 수 없을 때만 맡김 (맨 뒤)</option>
                <option value="hard">맡기지 않음</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="block font-medium">4-2. 한 달 최대 보결</span>
              <input
                type="number"
                min={0}
                max={200}
                value={rules.maxPerMonth}
                onChange={(e) => set({ maxPerMonth: Math.max(0, Number(e.target.value)) })}
                className="mt-1 w-20 rounded border border-gray-300 px-2 py-1"
              />{" "}
              회 <span className="text-xs text-gray-500">(0 = 제한 없음)</span>
              <span className="block text-xs text-gray-500">보결수업수당 월 한도에 맞춰 정하세요 (교육청·학교 규정)</span>
            </label>
            <label className="text-sm">
              <span className="block font-medium">5. 누적 횟수 세기 시작일</span>
              <input
                type="date"
                value={rules.countFrom}
                onChange={(e) => e.target.value && set({ countFrom: e.target.value })}
                className="mt-1 rounded border border-gray-300 px-2 py-1"
              />
              <span className="block text-xs text-gray-500">학기 시작일 또는 학년도 시작일</span>
            </label>
          </div>
        </div>
      </fieldset>

      {rules.order.includes("fixedOrder") && (
        <details className="rounded-lg bg-gray-50 p-3" open>
          <summary className="cursor-pointer text-sm font-medium">고정 순번 정하기 ({fixedList.length}명)</summary>
          <ol className="mt-2 grid max-h-80 gap-1 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {fixedList.map((id, i) => (
              <li key={id} className="flex items-center gap-2 rounded bg-white px-2 py-1 text-sm">
                <span className="w-6 text-right text-gray-400">{i + 1}</span>
                <span className="flex-1">{nameOf(id)}</span>
                {canEdit && (
                  <>
                    <button type="button" onClick={() => set({ fixedOrder: move(fixedList, i, -1) })} className="text-gray-500" title="위로">
                      ▲
                    </button>
                    <button type="button" onClick={() => set({ fixedOrder: move(fixedList, i, 1) })} className="text-gray-500" title="아래로">
                      ▼
                    </button>
                  </>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            disabled={(!setup && !dirty) || busy || rules.order.length === 0}
            onClick={async () => {
              if (await saveSchool({ ...data, subRules: rules })) setNotice("규칙을 저장했습니다.");
            }}
            className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {setup ? "이 규칙으로 시작" : "규칙 저장"}
          </button>
          {setup && (
            <button
              disabled={busy}
              onClick={() => saveSchool({ ...data, subRules: defaultSubRules(data.school) })}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
              title="처음 값으로 시작하고 나중에 [설정] 탭에서 바꿉니다"
            >
              기본값으로 시작 (나중에 정하기)
            </button>
          )}
          {!setup && dirty && (
            <button onClick={() => setRules(saved)} className="text-sm text-gray-500 underline">
              되돌리기
            </button>
          )}
          {rules.order.length === 0 && <span className="text-sm text-red-600">정렬 기준을 하나 이상 골라 주세요.</span>}
        </div>
      )}
      <p className="text-xs text-amber-700">
        ⚠ 학교 보결 규정을 받기 전까지 쓰는 임시 규칙입니다. 처음 값: 누적 적은 순 → 시수 적은 순, 건너뛴 교사 우선, 교감·교장·원어민
        제외, 비교과 최후 순번, 하루 2회, 한 달 제한 없음.
      </p>
    </section>
  );
}

/** 이 시간 이하인 전담은 '수업도 하는 비교과(보건 등)일 수 있음'으로 모아 보여 준다 */
const FEW_HOURS = 8;

export function TeacherList({ data, canEdit }: { data: SchoolData; canEdit: boolean }) {
  const { saveSchool, busy } = useApp();
  const [teachers, setTeachers] = useState(data.teachers);
  const [open, setOpen] = useState<string | null>(null);
  const [onlyWarn, setOnlyWarn] = useState(false);
  // 실제 시수는 저장 전에도 바로 비교되게 지금 고친 명단으로 계산
  const checks = teacherHourChecks({ ...data, teachers });
  const warnCount = [...checks.values()].filter((c) => c.notes.length > 0).length;
  // 수업이 적은 전담 = 보건 선생님처럼 수업도 하는 비교과일 수 있다 (과목명으로는 구별 안 됨: 보건 수업이 '체육'으로 나옴)
  const [hideFew, setHideFew] = useState(false);
  const fewHours = sortTeachers(teachers).filter((t) => t.type === "specialist" && (checks.get(t.id)?.hours ?? 0) <= FEW_HOURS);
  const dirty = JSON.stringify(teachers) !== JSON.stringify(data.teachers);
  const update = (id: string, patch: Partial<(typeof teachers)[number]>) =>
    setTeachers((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  return (
    <section className="space-y-3 rounded-xl border border-gray-200 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">교사 명단 ({teachers.length}명)</h2>
          <p className="text-sm text-gray-600">
            PDF로는 구별되지 않는 <b>원어민</b>·<b>비교과</b>(보건·사서·상담)는 여기서 유형을 바꿔 주세요.
          </p>
        </div>
        {canEdit && (
          <button
            disabled={!dirty || busy}
            onClick={() => saveSchool({ ...data, teachers })}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            명단 저장
          </button>
        )}
      </div>
      {teachers.length === 0 && (
        <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
          아직 교사가 없습니다. 위의 <b>[기초시간표 올리기]</b>로 나이스 PDF를 올리면 시간표 속 이름으로 교사 명단이 자동으로
          만들어집니다. 시간표에 없는 교직원(보건·사서 등)은 아래에서 따로 추가하세요.
        </p>
      )}
      {canEdit && !hideFew && fewHours.length > 0 && (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            <b>수업이 적은 전담 선생님 {fewHours.length}명</b> (주 {FEW_HOURS}시간 이하) — 보건·사서·상담처럼 <b>수업도 하는 비교과 선생님</b>이면{" "}
            [비교과로]를 눌러 주세요. 그 수업은 그대로 남고(담임 없이 하는 전담 시간), 보결에서는 비교과 규칙(처음 값: 최후 순번)을 따릅니다.
          </p>
          <ul className="space-y-1">
            {fewHours.map((t) => {
              const ck = checks.get(t.id)!;
              const subj = new Map<string, number>();
              for (const c of ck.cells) {
                const k = `${data.classes.find((x) => x.id === c.classId)?.grade ?? "?"}학년 ${c.subject}`;
                subj.set(k, (subj.get(k) ?? 0) + 1);
              }
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-2">
                  <b>{t.displayName}</b>
                  <span>
                    주 {ck.hours}시간 · {[...subj].map(([k, n]) => `${k} ${n}`).join(", ") || "수업 없음"}
                  </span>
                  <button
                    onClick={() => update(t.id, { type: "nonHomeroom" })}
                    className="rounded border border-amber-500 bg-white px-2 py-0.5 hover:bg-amber-100"
                  >
                    비교과로
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="flex flex-wrap items-center gap-2 text-xs">
            바꾼 뒤 위의 <b>[명단 저장]</b>을 눌러 주세요. 시간이 아주 적으면(1시간 등) 보결이 들어간 칸이 잘못 남은 것일 수도 있습니다 — 시수를 눌러
            확인하세요.
            <button className="underline" onClick={() => setHideFew(true)}>
              모두 전담이 맞아요 (숨기기)
            </button>
          </p>
        </div>
      )}
      {data.baseTimetable.length > 0 && (
        <div className="space-y-1">
          <HoursSummary data={data} warnCount={warnCount} />
          {warnCount > 0 && (
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={onlyWarn} onChange={(e) => setOnlyWarn(e.target.checked)} />
              ⚠ 선생님만 보기
            </label>
          )}
        </div>
      )}
      <div className="max-h-[560px] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white text-left text-xs text-gray-500">
            <tr>
              <th className="py-1 pr-2">이름(별칭)</th>
              <th className="py-1 pr-2">유형</th>
              <th className="py-1 pr-2">담임 학급</th>
              <th className="py-1 pr-2">주당 수업</th>
              <th className="py-1 pr-2">실제 시수</th>
              <th className="py-1">보결 제외</th>
            </tr>
          </thead>
          <tbody>
            {sortTeachers(teachers)
              .filter((t) => !onlyWarn || warnCount === 0 || (checks.get(t.id)?.notes.length ?? 0) > 0)
              .map((t) => {
                const ck = checks.get(t.id)!;
                const warn = ck.notes.length > 0;
                return (
              <Fragment key={t.id}>
              <tr className="border-t">
                <td className="py-1 pr-2">
                  {canEdit ? (
                    <input
                      value={t.displayName}
                      onChange={(e) => update(t.id, { displayName: e.target.value })}
                      className="w-40 rounded border border-transparent px-1 hover:border-gray-300 focus:border-blue-400"
                    />
                  ) : (
                    t.displayName
                  )}
                </td>
                <td className="py-1 pr-2">
                  <select
                    disabled={!canEdit}
                    value={t.type}
                    onChange={(e) => update(t.id, { type: e.target.value as TeacherType })}
                    className="rounded border border-gray-300 px-1 py-0.5"
                  >
                    {(Object.keys(TYPE_LABELS) as TeacherType[]).map((type) => (
                      <option key={type} value={type}>
                        {TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-2 text-gray-600">{t.classId ?? "-"}</td>
                <td className="py-1 pr-2">
                  <button
                    onClick={() => setOpen(open === t.id ? null : t.id)}
                    title="눌러서 이 선생님 시간표 보기"
                    className={`rounded px-1.5 py-0.5 ${warn ? "bg-amber-100 font-semibold text-amber-900 hover:bg-amber-200" : "text-gray-600 hover:bg-gray-100"}`}
                  >
                    {ck.hours}시간{warn && " ⚠"} {open === t.id ? "▴" : "▾"}
                  </button>
                </td>
                <td className="py-1 pr-2">
                  <input
                    type="number"
                    min={0}
                    max={40}
                    disabled={!canEdit}
                    value={t.expectedHours ?? ""}
                    placeholder="-"
                    onChange={(e) => update(t.id, { expectedHours: e.target.value === "" ? undefined : Number(e.target.value) })}
                    className="w-14 rounded border border-gray-300 px-1 py-0.5"
                  />
                </td>
                <td className="py-1">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={t.excludeFromSub}
                    onChange={(e) => update(t.id, { excludeFromSub: e.target.checked })}
                  />
                </td>
              </tr>
              {open === t.id && (
                <tr>
                  <td colSpan={6} className="pb-2">
                    <TeacherWeek data={data} teacherId={t.id} check={ck} canEdit={canEdit} />
                  </td>
                </tr>
              )}
              </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-600">시간표에 없는 교직원 추가 (보건·사서·상담 등)</summary>
          <AddTeacher onAdd={(name, type) => setTeachers((list) => [...list, { id: `t-${Date.now().toString(36)}`, displayName: name, type, excludeFromSub: false }])} />
        </details>
      )}
    </section>
  );
}

function AddTeacher({ onAdd }: { onAdd: (name: string, type: TeacherType) => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<TeacherType>("nonHomeroom");
  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onAdd(name.trim(), type);
        setName("");
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 보건교사" className="rounded border border-gray-300 px-2 py-1" />
      <select value={type} onChange={(e) => setType(e.target.value as TeacherType)} className="rounded border border-gray-300 px-2 py-1">
        {(Object.keys(TYPE_LABELS) as TeacherType[]).map((t) => (
          <option key={t} value={t}>
            {TYPE_LABELS[t]}
          </option>
        ))}
      </select>
      <button type="submit" className="rounded bg-gray-700 px-3 py-1 text-white">
        추가
      </button>
      <span className="text-xs text-gray-500">추가한 뒤 [명단 저장]을 눌러 주세요.</span>
    </form>
  );
}
