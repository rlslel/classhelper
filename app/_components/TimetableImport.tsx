"use client";

// 나이스 기초시간표 PDF 올리기 → 미리보기·수정 → 저장 (교감)
import { useEffect, useState } from "react";
import { useApp } from "@/app/AppProvider";
import {
  classKey,
  guessHomeroom,
  importTimetables,
  type ImportResult,
} from "@/lib/parsers/importTimetables";
import { fixSubstitutes, setSubFixApplied } from "@/lib/parsers/fixSubstitutes";
import {
  isWholeTimetable,
  parseNeisWholeTimetable,
  type PageItem,
} from "@/lib/parsers/neisWholePdf";
import {
  extractPdf,
  parseNeisTimetable,
  type ParsedCell,
  type ParsedClassTimetable,
} from "@/lib/parsers/neisPdf";
import { WEEKDAYS, WEEKDAY_LABELS, type Weekday } from "@/lib/types";

interface Loaded extends ParsedClassTimetable {
  fileName: string;
}

const ALIAS_KEY = "timetable-helper:aliases";

function loadAliasMemory(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(ALIAS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function saveAliasMemory(map: Record<string, string>) {
  try {
    localStorage.setItem(ALIAS_KEY, JSON.stringify(map));
  } catch {
    // 기억하지 못하면 다음에 새 별칭이 붙을 수 있다 (합쳐지지는 않음)
  }
}

export function TimetableImport({ onDone }: { onDone: () => void }) {
  const { session, saveSchool, busy } = useApp();
  const [classes, setClasses] = useState<Loaded[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  /** 전체시간표에서 나온 파일 단위 안내 (빠진 요일 등) */
  const [notices, setNotices] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);

  // 끌어다 놓기가 상자를 벗어나 떨어져도 브라우저가 PDF를 새 창으로 열지 않게
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);
  const [homerooms, setHomerooms] = useState<Record<string, string | null>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    weekday: Weekday;
    period: number;
  } | null>(null);
  const [useAlias, setUseAlias] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const existing = session?.loaded?.data;
  if (!existing) return null;

  async function onFiles(files: FileList | File[]) {
    const list = Array.from(files);
    const pdfs = list.filter(
      (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name),
    );
    if (pdfs.length === 0) {
      setFailures(list.map((f) => `${f.name}: PDF 파일이 아닙니다.`));
      return;
    }
    setReading(true);
    const ok: Loaded[] = [];
    const bad: string[] = list
      .filter((f) => !pdfs.includes(f))
      .map((f) => `${f.name}: PDF 파일이 아니라 건너뛰었습니다.`);
    const info: string[] = [];
    // 전체시간표는 여러 파일(여러 주)이어도 쪽을 모아 한꺼번에 읽는다
    const wholePages: PageItem[][] = [];
    const wholeNames: string[] = [];
    for (const file of pdfs) {
      try {
        const { firstPage, pages } = await extractPdf(await file.arrayBuffer());
        if (isWholeTimetable(pages)) {
          wholePages.push(...pages);
          wholeNames.push(file.name);
        } else {
          ok.push({
            ...parseNeisTimetable(firstPage, file.name),
            fileName: file.name,
          });
        }
      } catch (e) {
        bad.push(
          e instanceof Error ? e.message : `${file.name}: 읽지 못했습니다.`,
        );
      }
    }
    if (wholePages.length > 0) {
      const name = wholeNames.join(", ");
      try {
        const r = parseNeisWholeTimetable(wholePages, name);
        // 보결('(보)') 칸은 원래 선생님을 찾아 미리 바꿔 둔다
        const fixed = fixSubstitutes(r.classes);
        ok.push(...fixed.map((c) => ({ ...c, fileName: name })));
        info.push(
          `전체시간표에서 ${r.classes.length}개 반을 읽었습니다${r.weeks > 1 ? ` (${r.weeks}주를 비교해 평소 수업으로)` : ""}.` +
            (r.weeks > 1
              ? ""
              : " 행사로 바뀐 칸이 있으면 고쳐 주세요. 두 주를 함께 올리면 더 정확합니다."),
          ...r.warnings,
        );
      } catch (e) {
        bad.push(e instanceof Error ? e.message : `${name}: 읽지 못했습니다.`);
      }
    }
    const merged = [
      ...classes.filter((c) => !ok.some((n) => classKey(n) === classKey(c))),
      ...ok,
    ].sort(
      (a, b) =>
        a.grade - b.grade ||
        a.className.localeCompare(b.className, "ko", { numeric: true }),
    );
    setClasses(merged);
    setHomerooms((h) => {
      const next = { ...h };
      for (const c of ok) next[classKey(c)] = guessHomeroom(c);
      return next;
    });
    setFailures(bad);
    setNotices(info);
    setSelected((s) => s ?? (merged[0] ? classKey(merged[0]) : null));
    setResult(null);
    setReading(false);
  }

  const current = classes.find((c) => classKey(c) === selected) ?? null;

  function updateCell(
    weekday: Weekday,
    period: number,
    next: ParsedCell | null,
  ) {
    setClasses((list) =>
      list.map((c) => {
        if (classKey(c) !== selected) return c;
        const cells = c.cells.filter(
          (x) => !(x.weekday === weekday && x.period === period),
        );
        if (next) cells.push(next);
        cells.sort((a, b) => a.weekday - b.weekday || a.period - b.period);
        return { ...c, cells };
      }),
    );
    setEditing(null);
  }

  async function save() {
    const r = importTimetables(existing!, classes, {
      homeroomByClass: homerooms,
      useAlias,
      rememberedAliases: loadAliasMemory(),
    });
    if (await saveSchool(r.data)) {
      // 체험 모드가 아니면 실명 → 별칭 표를 이 브라우저에만 기억한다 (학교 폴더에는 저장하지 않음)
      if (useAlias && session?.store.kind !== "memory")
        saveAliasMemory({ ...loadAliasMemory(), ...r.aliases });
      setResult(r);
      setClasses([]);
      setSelected(null);
    }
  }

  const maxPeriod = Math.max(
    existing.school.maxPeriods,
    ...(current?.cells.map((c) => c.period) ?? [0]),
  );
  const teacherNames = (c: ParsedClassTimetable) => [
    ...new Set(
      c.cells.map((x) => x.teacherName).filter((n): n is string => !!n),
    ),
  ];

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">기초시간표 올리기</h2>
          <p className="mt-1 text-sm text-gray-600">
            나이스 <b>&lsquo;전체시간표&rsquo;(전학년, 한 주) PDF 하나</b>로
            모든 반을 한 번에 읽습니다. 반별 &lsquo;기초시간표 조회&rsquo; PDF
            여러 개도 됩니다. PDF는 이 컴퓨터 안에서만 읽고 원본은 저장하지
            않으며, 바닥글의 학교명·출력자·IP는 읽지 않습니다.
          </p>
        </div>
        <button
          onClick={onDone}
          className="shrink-0 text-sm text-gray-500 underline"
        >
          닫기
        </button>
      </div>

      {/* 폴더 창에서 PDF를 끌어다 이 상자에 놓으면 바로 읽는다 (12/4 사용자) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!reading && e.dataTransfer.files.length)
            onFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
          dragOver ? "border-blue-500 bg-blue-50" : "border-gray-300 bg-gray-50"
        }`}
      >
        <div className="text-3xl" aria-hidden>
          📄
        </div>
        <div className="font-medium">
          {reading
            ? "읽는 중…"
            : dragOver
              ? "여기에 놓으세요"
              : "PDF 파일을 이 상자에 끌어다 놓으세요"}
        </div>
        <div className="text-sm text-gray-500">또는</div>
        <label className="inline-block cursor-pointer rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700">
          {reading
            ? "읽는 중…"
            : classes.length
              ? "PDF 더 고르기"
              : "PDF 고르기 (여러 개 가능)"}
          <input
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            disabled={reading}
            onChange={(e) => {
              if (e.target.files?.length) onFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {notices.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {notices.map((n) => (
            <li key={n}>⚠ {n}</li>
          ))}
        </ul>
      )}

      <SubFixSummary
        classes={classes}
        onApplyAll={(apply) =>
          setClasses((list) => setSubFixApplied(list, apply) as Loaded[])
        }
        onPick={(key, weekday, period, name) =>
          setClasses((list) =>
            list.map((c) =>
              classKey(c) !== key
                ? c
                : {
                    ...c,
                    cells: c.cells.map((x) =>
                      x.weekday === weekday && x.period === period && x.subFix
                        ? {
                            ...x,
                            teacherName: name,
                            subFix: {
                              ...x.subFix,
                              applied: name !== x.subFix.from,
                            },
                          }
                        : x,
                    ),
                  },
            ),
          )
        }
      />

      {failures.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {failures.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}

      {result && (
        <div className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
          저장했습니다. 새 학급 {result.addedClasses.length}개, 바뀐 학급{" "}
          {result.updatedClasses.length}개, 새 교사{" "}
          {result.addedTeachers.length}명.
          {result.warnings.map((w) => (
            <div key={w} className="text-amber-700">
              ⚠ {w}
            </div>
          ))}
        </div>
      )}

      {classes.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th className="py-1 pr-2">학급</th>
                  <th className="py-1 pr-2">수업</th>
                  <th className="py-1 pr-2">담임 (확인해 주세요)</th>
                  <th className="py-1">확인할 점</th>
                </tr>
              </thead>
              <tbody>
                {classes.map((c) => {
                  const key = classKey(c);
                  return (
                    <tr
                      key={key}
                      onClick={() => {
                        setSelected(key);
                        setEditing(null);
                      }}
                      className={`cursor-pointer border-t ${key === selected ? "bg-blue-50" : "hover:bg-gray-50"}`}
                    >
                      <td className="py-1 pr-2 font-medium whitespace-nowrap">
                        {c.grade}학년 {c.className}반
                      </td>
                      <td className="py-1 pr-2">{c.cells.length}시간</td>
                      <td
                        className="py-1 pr-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={homerooms[key] ?? ""}
                          onChange={(e) =>
                            setHomerooms((h) => ({
                              ...h,
                              [key]: e.target.value || null,
                            }))
                          }
                          className="rounded border border-gray-300 px-1 py-0.5"
                        >
                          <option value="">(담임 없음)</option>
                          {teacherNames(c).map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1 text-xs text-amber-700">
                        {[
                          ...c.warnings,
                          ...(c.cells.some((x) => x.subFix?.uncertain)
                            ? [
                                `보결 칸 확인 필요 ${c.cells.filter((x) => x.subFix?.uncertain).length}칸`,
                              ]
                            : []),
                        ].join(" · ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {current && (
            <div>
              <h3 className="mb-2 font-medium">
                {current.grade}학년 {current.className}반 미리보기{" "}
                <span className="text-xs font-normal text-gray-500">
                  ({current.fileName}) · 칸을 누르면 고칠 수 있습니다
                </span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full table-fixed border-collapse text-center text-xs">
                  <thead>
                    <tr className="bg-gray-50">
                      <th className="w-12 border p-1">교시</th>
                      {WEEKDAYS.map((d) => (
                        <th key={d} className="border p-1">
                          {WEEKDAY_LABELS[d]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: maxPeriod }, (_, i) => i + 1).map(
                      (period) => (
                        <tr key={period}>
                          <td className="border bg-gray-50 p-1">{period}</td>
                          {WEEKDAYS.map((weekday) => {
                            const cell = current.cells.find(
                              (c) =>
                                c.weekday === weekday && c.period === period,
                            );
                            const isHomeroom =
                              cell?.teacherName &&
                              cell.teacherName === homerooms[classKey(current)];
                            const isEditing =
                              editing?.weekday === weekday &&
                              editing.period === period;
                            return (
                              <td
                                key={weekday}
                                onClick={() => setEditing({ weekday, period })}
                                className={`h-12 cursor-pointer border p-1 align-middle hover:ring-2 hover:ring-blue-300 ${
                                  isEditing ? "ring-2 ring-blue-500" : ""
                                } ${cell?.subFix ? (cell.subFix.uncertain ? "bg-red-50" : "bg-amber-50") : cell && !isHomeroom ? "bg-sky-50" : ""} ${
                                  cell?.varies
                                    ? "border-2 border-dashed border-amber-400"
                                    : ""
                                }`}
                              >
                                {cell && (
                                  <>
                                    <div className="font-medium break-keep">
                                      {cell.subject}
                                    </div>
                                    <div className="text-gray-500">
                                      {cell.teacherName ?? "교사 없음"}
                                    </div>
                                    {cell.subFix && (
                                      <div
                                        className={`text-[10px] ${cell.subFix.uncertain ? "text-red-600" : "text-amber-700"}`}
                                        title={cell.subFix.reason}
                                      >
                                        {cell.subFix.uncertain
                                          ? "보결 칸 · 확인 필요"
                                          : cell.subFix.applied
                                            ? `보결 ${cell.subFix.from ?? ""} → 바꿈`
                                            : "보결 칸 (PDF 그대로)"}
                                      </div>
                                    )}
                                    {cell.overlap && (
                                      <div className="text-[10px] text-amber-600">
                                        겹침
                                      </div>
                                    )}
                                  </>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                파란 칸 = 담임이 아닌 교사(전담 후보)의 수업
              </p>

              {editing && (
                <CellEditor
                  key={`${selected}-${editing.weekday}-${editing.period}`}
                  label={`${WEEKDAY_LABELS[editing.weekday]} ${editing.period}교시`}
                  cell={current.cells.find(
                    (c) =>
                      c.weekday === editing.weekday &&
                      c.period === editing.period,
                  )}
                  onCancel={() => setEditing(null)}
                  onSave={(subject, teacherName) =>
                    updateCell(
                      editing.weekday,
                      editing.period,
                      subject
                        ? {
                            weekday: editing.weekday,
                            period: editing.period,
                            subject,
                            teacherName,
                            overlap: false,
                          }
                        : null,
                    )
                  }
                />
              )}
            </div>
          )}

          <div className="space-y-3 border-t pt-4">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={useAlias}
                onChange={(e) => setUseAlias(e.target.checked)}
                className="mt-1"
              />
              <span>
                교사 이름을 별칭으로 바꿔 저장 (예: &lsquo;6-바다 담임&rsquo;,
                &lsquo;체육전담A&rsquo;)
                <span className="block text-xs text-gray-500">
                  켜면 학교 폴더에 실명이 남지 않습니다. 다른 학교와 파일을
                  공유하거나 시연할 때 권장합니다.
                </span>
              </span>
            </label>
            <button
              onClick={save}
              disabled={busy}
              className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {classes.length}개 학급 시간표 저장
            </button>
            <p className="text-xs text-gray-500">
              이미 있는 학급은 새 시간표로 바뀌고, 올리지 않은 학급은 그대로
              둡니다.
            </p>
          </div>
        </>
      )}
    </section>
  );
}

function CellEditor({
  label,
  cell,
  onSave,
  onCancel,
}: {
  label: string;
  cell?: ParsedCell;
  onSave: (subject: string, teacherName: string | null) => void;
  onCancel: () => void;
}) {
  const [subject, setSubject] = useState(cell?.subject ?? "");
  const [teacher, setTeacher] = useState(cell?.teacherName ?? "");
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-gray-50 p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(subject.trim(), teacher.trim() || null);
      }}
    >
      <span className="w-full font-medium">{label} 고치기</span>
      <label>
        <span className="block text-xs text-gray-500">과목</span>
        <input
          autoFocus
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="rounded border border-gray-300 px-2 py-1"
        />
      </label>
      <label>
        <span className="block text-xs text-gray-500">교사</span>
        <input
          value={teacher}
          onChange={(e) => setTeacher(e.target.value)}
          className="rounded border border-gray-300 px-2 py-1"
        />
      </label>
      <button
        type="submit"
        className="rounded bg-blue-600 px-3 py-1 text-white"
      >
        적용
      </button>
      <button
        type="button"
        onClick={() => onSave("", null)}
        className="rounded border border-gray-300 px-3 py-1"
      >
        빈칸으로
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="px-2 py-1 text-gray-500 underline"
      >
        취소
      </button>
    </form>
  );
}

/** 보결('(보)') 칸을 원래 선생님으로 바꾼 요약. 틀린 것만 골라 고치고, 모두 되돌릴 수도 있다 (12/4 사용자) */
function SubFixSummary({
  classes,
  onApplyAll,
  onPick,
}: {
  classes: Loaded[];
  onApplyAll: (apply: boolean) => void;
  onPick: (
    classKey: string,
    weekday: Weekday,
    period: number,
    name: string | null,
  ) => void;
}) {
  const rows = classes.flatMap((c) =>
    c.cells.filter((x) => x.subFix).map((x) => ({ cls: c, cell: x })),
  );
  if (rows.length === 0) return null;
  const applied = rows.filter((r) => r.cell.subFix!.applied).length;
  const uncertain = rows.filter((r) => r.cell.subFix!.uncertain).length;
  const names = [
    ...new Set(
      classes.flatMap((c) =>
        c.cells.map((x) => x.teacherName).filter((n): n is string => !!n),
      ),
    ),
  ].sort((a, b) => a.localeCompare(b, "ko"));
  return (
    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-base">
          {applied > 0 ? "✅" : "ℹ️"} 그 주 보결 칸 {rows.length}개 중 {applied}
          개를 원래 선생님으로 바꿨습니다
        </b>
        {uncertain > 0 && (
          <span className="text-red-700">⚠ 확인 필요 {uncertain}칸</span>
        )}
        <span className="flex-1" />
        {applied > 0 ? (
          <button
            className="rounded-lg border border-gray-300 bg-white px-3 py-1 hover:bg-gray-50"
            onClick={() => onApplyAll(false)}
          >
            모두 되돌리기 (PDF 그대로)
          </button>
        ) : (
          <button
            className="rounded-lg border border-gray-300 bg-white px-3 py-1 hover:bg-gray-50"
            onClick={() => onApplyAll(true)}
          >
            추천대로 다시 바꾸기
          </button>
        )}
      </div>
      <p className="text-gray-600">
        같은 반의 같은 과목 → 같은 학년의 그 과목 전담 → 담임 순서로 찾았습니다.
        틀린 줄만 오른쪽에서 고르세요.
      </p>
      <details open={rows.length <= 12 || uncertain > 0}>
        <summary className="cursor-pointer text-gray-700">
          자세히 ({rows.length}칸)
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-xs text-gray-500">
              <tr>
                <th className="py-1 pr-2">반</th>
                <th className="py-1 pr-2">시간</th>
                <th className="py-1 pr-2">과목</th>
                <th className="py-1 pr-2">PDF의 보결</th>
                <th className="py-1 pr-2">원래 선생님</th>
                <th className="py-1">근거</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ cls, cell }) => {
                const f = cell.subFix!;
                return (
                  <tr
                    key={`${classKey(cls)}-${cell.weekday}-${cell.period}`}
                    className={`border-t ${f.uncertain ? "bg-red-50" : ""}`}
                  >
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {cls.grade}-{cls.className}
                    </td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {WEEKDAY_LABELS[cell.weekday]} {cell.period}교시
                    </td>
                    <td className="py-1 pr-2">{cell.subject}</td>
                    <td className="py-1 pr-2 text-gray-500">{f.from ?? "-"}</td>
                    <td className="py-1 pr-2">
                      <select
                        value={cell.teacherName ?? ""}
                        onChange={(e) =>
                          onPick(
                            classKey(cls),
                            cell.weekday,
                            cell.period,
                            e.target.value || null,
                          )
                        }
                        className={`rounded border px-1 py-0.5 ${f.applied ? "border-amber-400 font-semibold" : "border-gray-300"}`}
                      >
                        {f.to && <option value={f.to}>{f.to} (추천)</option>}
                        {f.from && f.from !== f.to && (
                          <option value={f.from}>{f.from} (PDF 그대로)</option>
                        )}
                        {names
                          .filter((n) => n !== f.to && n !== f.from)
                          .map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td
                      className={`py-1 text-xs ${f.uncertain ? "text-red-700" : "text-gray-600"}`}
                    >
                      {f.reason}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
