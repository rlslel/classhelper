"use client";

// 보결 규칙을 '질문 한 쪽씩' 정하거나 엑셀 양식으로 올린다 (12/3 사용자 요청)
import { useEffect, useState } from "react";
import { useApp } from "@/app/AppProvider";
import { resolveSubRules } from "@/lib/substitute/rules";
import { describeRules, rowsToRules, rulesToRows } from "@/lib/substitute/rulesSheet";
import type { SchoolData, SortCriterion, SubRules, TeacherType } from "@/lib/types";

interface Choice {
  label: string;
  hint?: string;
  apply: (r: SubRules) => SubRules;
  isOn: (r: SubRules) => boolean;
}
interface Question {
  title: string;
  explain: string;
  choices: Choice[];
}

/** 유형 하나를 포함 / 최후 순번 / 제외 중 하나로 */
function typeChoices(type: TeacherType, labels: [string, string, string], hints: [string?, string?, string?] = []): Choice[] {
  const without = (l: TeacherType[]) => l.filter((t) => t !== type);
  const mk = (mode: "in" | "last" | "out", i: number): Choice => ({
    label: labels[i],
    hint: hints[i],
    apply: (r) => ({
      ...r,
      excludeTypes: mode === "out" ? [...without(r.excludeTypes), type] : without(r.excludeTypes),
      lastResortTypes: mode === "last" ? [...without(r.lastResortTypes), type] : without(r.lastResortTypes),
    }),
    isOn: (r) =>
      mode === "out" ? r.excludeTypes.includes(type) : mode === "last" ? !r.excludeTypes.includes(type) && r.lastResortTypes.includes(type) : !r.excludeTypes.includes(type) && !r.lastResortTypes.includes(type),
  });
  return [mk("in", 0), mk("last", 1), mk("out", 2)];
}

const orderChoice = (label: string, order: SortCriterion[], hint?: string): Choice => ({
  label,
  hint,
  apply: (r) => ({ ...r, order }),
  isOn: (r) => r.order.join() === order.join(),
});
const dayChoice = (n: number): Choice => ({
  label: n ? `하루 ${n}번까지` : "제한 없음",
  apply: (r) => ({ ...r, maxPerDay: n }),
  isOn: (r) => r.maxPerDay === n,
});

const QUESTIONS: Question[] = [
  {
    title: "교감 선생님도 보결에 들어가나요?",
    explain: "학교마다 다릅니다. 교감도 순번에 넣는 학교가 있고, 빼는 학교도 있습니다.",
    choices: typeChoices("admin", ["예, 다른 선생님과 똑같이", "다른 선생님이 모두 안 될 때만", "아니요, 보결에서 뺍니다"]),
  },
  {
    title: "교장 선생님은요?",
    explain: "교감은 보결에 들어가도 교장은 빼는 학교가 많습니다.",
    choices: typeChoices("principal", ["예, 다른 선생님과 똑같이", "다른 선생님이 모두 안 될 때만", "아니요, 보결에서 뺍니다"], [undefined, undefined, "많은 학교가 이렇게 합니다"]),
  },
  {
    title: "보건·사서·상담 선생님(비교과)은요?",
    explain: "보통은 보결을 하지 않지만, 정말 아무도 없을 때는 들어가기도 합니다.",
    choices: typeChoices("nonHomeroom", ["예, 다른 선생님과 똑같이", "다른 선생님이 모두 안 될 때만", "아니요, 보결에서 뺍니다"], [undefined, "많은 학교가 이렇게 합니다"]),
  },
  {
    title: "원어민 선생님은요?",
    explain: "원어민 선생님은 혼자 수업할 수 없어 보통 보결에서 뺍니다.",
    choices: typeChoices("native", ["예, 보결에 넣습니다", "다른 선생님이 모두 안 될 때만", "아니요, 보결에서 뺍니다"], [undefined, undefined, "보통 이렇게 합니다"]),
  },
  {
    title: "보결 순번은 무엇으로 정하나요?",
    explain: "그 시간에 비어 있는 선생님 가운데, 아래 기준으로 맨 앞 선생님을 ⭐추천합니다.",
    choices: [
      orderChoice("보결을 적게 한 선생님부터", ["fewestSubs", "fewestWeeklyHours"], "횟수가 같으면 주당 수업이 적은 선생님부터"),
      orderChoice("정해 둔 순번표대로", ["fixedOrder"], "순번표는 나중에 [⚙️ 설정]에서 선생님 순서를 정합니다"),
      orderChoice("주당 수업이 적은 선생님부터", ["fewestWeeklyHours", "fewestSubs"]),
      orderChoice("같은 학년 선생님부터", ["sameGradeFirst", "fewestSubs"], "같은 학년끼리는 보결을 적게 한 선생님부터"),
    ],
  },
  {
    title: "순번인데 그 시간에 수업이 있어 건너뛴 선생님은?",
    explain: "예: 순번이 김 선생님인데 3교시에 수업이 있어 다음 사람이 맡았을 때",
    choices: [
      { label: "다음 보결 때 먼저 맡깁니다", hint: "순번이 공평하게 돌아갑니다", apply: (r) => ({ ...r, skipHandling: "priority" }), isOn: (r) => r.skipHandling === "priority" },
      { label: "그냥 다음 순번으로 넘어갑니다", apply: (r) => ({ ...r, skipHandling: "pass" }), isOn: (r) => r.skipHandling === "pass" },
    ],
  },
  {
    title: "한 선생님이 하루에 보결을 몇 번까지 하나요?",
    explain: "예: 2번까지면 한 선생님이 하루 3시간 넘게 연달아 보결하는 일을 막습니다.",
    choices: [dayChoice(1), dayChoice(2), dayChoice(3), dayChoice(0)],
  },
  {
    title: "그 횟수를 채운 선생님밖에 없으면요?",
    explain: "예: 하루 2번까지인데 그 시간에 비어 있는 선생님이 이미 2번 한 분뿐일 때 (앞에서 '제한 없음'을 골랐다면 아무거나 골라도 됩니다)",
    choices: [
      {
        label: "어쩔 수 없을 때는 맡깁니다",
        hint: "그 선생님은 순번 맨 뒤로 가고, 아무도 없을 때만 ⭐추천합니다",
        apply: (r) => ({ ...r, dayLimitMode: "soft" }),
        isOn: (r) => (r.dayLimitMode ?? "soft") === "soft",
      },
      {
        label: "그래도 맡기지 않습니다",
        hint: "추천할 선생님이 없으면 비워 두고 직접 정합니다",
        apply: (r) => ({ ...r, dayLimitMode: "hard" }),
        isOn: (r) => r.dayLimitMode === "hard",
      },
    ],
  },
];

const btn = "rounded-xl border-2 border-gray-300 bg-white px-5 py-3 text-lg font-semibold hover:bg-gray-50 disabled:opacity-40";
const btnPrimary = "rounded-xl bg-blue-600 px-6 py-3 text-lg font-bold text-white hover:bg-blue-700 disabled:opacity-40";

export function RulesWizard({
  data,
  onSaved,
  onPageChange,
}: {
  data: SchoolData;
  onSaved: () => void;
  /** 질문 화면에 들어갔는지 알려 준다 (처음 설정 화면이 바깥 [◀ 이전]을 감춰 단추가 두 개 생기지 않게) */
  onPageChange?: (inQuestions: boolean) => void;
}) {
  const { saveSchool, busy } = useApp();
  const [rules, setRules] = useState<SubRules>(() => resolveSubRules(data));
  // -1 = 방법 고르기, 0..n-1 = 질문, n = 한 달 최대, n+1 = 확인
  const [page, setPage] = useState(-1);
  useEffect(() => {
    onPageChange?.(page >= 0);
  }, [page, onPageChange]);
  const [errors, setErrors] = useState<string[]>([]);
  const monthPage = QUESTIONS.length;
  const confirmPage = QUESTIONS.length + 1;

  async function downloadTemplate() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet(rulesToRows(rules));
    ws["!cols"] = [{ wch: 24 }, { wch: 26 }, { wch: 60 }, { wch: 50 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "보결규칙");
    XLSX.writeFile(wb, "보결규칙_양식.xlsx");
  }

  async function upload(file: File) {
    setErrors([]);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer());
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false });
      const res = rowsToRules(rows, rules);
      if (!res.ok) return setErrors(res.errors);
      setRules(res.rules);
      setPage(confirmPage);
    } catch {
      setErrors(["엑셀 파일을 읽지 못했습니다. [양식 받기]로 받은 파일을 써 주세요."]);
    }
  }

  const progress = page >= 0 ? (
    <div className="flex items-center gap-2 text-sm text-gray-600">
      <span className="font-semibold">질문 {Math.min(page + 1, confirmPage)} / {confirmPage}</span>
      <div className="h-2 flex-1 rounded-full bg-gray-200">
        <div className="h-2 rounded-full bg-blue-500 transition-all" style={{ width: `${(Math.min(page + 1, confirmPage) / confirmPage) * 100}%` }} />
      </div>
    </div>
  ) : null;

  if (page === -1) {
    return (
      <div className="space-y-5">
        <p className="text-lg leading-relaxed">
          보결 순번 규칙은 학교마다 다릅니다.
          <br />
          아래 두 가지 방법 중 <b>편한 것 하나</b>로 정해 주세요.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-2xl border-2 border-blue-400 bg-blue-50 p-5">
            <div className="text-xl font-bold">① 질문에 답하기 (추천)</div>
            <p className="text-base text-gray-700">
              질문 8개에 하나씩 답하면 규칙이 만들어집니다.
              <br />약 1분 걸립니다.
            </p>
            <button className={btnPrimary} onClick={() => setPage(0)}>
              질문 시작 ▶
            </button>
          </div>
          <div className="space-y-3 rounded-2xl border-2 border-gray-300 p-5">
            <div className="text-xl font-bold">② 엑셀 양식으로 올리기</div>
            <ol className="list-decimal space-y-1 pl-5 text-base text-gray-700">
              <li>[양식 받기]로 엑셀 파일을 받고</li>
              <li>&lsquo;선택&rsquo; 칸만 우리 학교 규정에 맞게 고친 뒤</li>
              <li>[양식 올리기]로 올립니다</li>
            </ol>
            <p className="text-sm text-gray-500">다른 학교와 규칙을 주고받을 때도 이 양식을 씁니다.</p>
            <div className="flex flex-wrap gap-2">
              <button className={btn} onClick={downloadTemplate}>
                ⬇ 양식 받기
              </button>
              <label className={`${btn} inline-block`}>
                ⬆ 양식 올리기
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) upload(f);
                  }}
                />
              </label>
            </div>
          </div>
        </div>
        {errors.length > 0 && (
          <div className="rounded-xl bg-red-50 p-4 text-base text-red-800">
            <b>양식에서 고칠 곳이 있습니다</b>
            <ul className="mt-1 list-disc pl-5">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  if (page < QUESTIONS.length) {
    const q = QUESTIONS[page];
    return (
      <div className="space-y-5">
        {progress}
        <h3 className="text-2xl font-bold">{q.title}</h3>
        <p className="text-lg text-gray-700">{q.explain}</p>
        <div className="grid gap-3">
          {q.choices.map((c) => {
            const on = c.isOn(rules);
            return (
              <button
                key={c.label}
                onClick={() => setRules(c.apply(rules))}
                className={`flex items-center gap-3 rounded-xl border-2 px-5 py-4 text-left ${on ? "border-blue-600 bg-blue-50" : "border-gray-300 hover:bg-gray-50"}`}
              >
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-400"}`}>
                  {on ? "✓" : ""}
                </span>
                <span>
                  <span className="block text-lg font-semibold">{c.label}</span>
                  {c.hint && <span className="block text-base text-gray-600">{c.hint}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <Nav onPrev={() => setPage(page - 1)} onNext={() => setPage(page + 1)} />
      </div>
    );
  }

  if (page === monthPage) {
    return (
      <div className="space-y-5">
        {progress}
        <h3 className="text-2xl font-bold">한 달에 보결을 몇 번까지 하나요?</h3>
        <p className="text-lg text-gray-700">
          보결수업수당에 월 한도가 있으면 그 횟수를 넣어 주세요.
          <br />
          한도가 없거나 모르면 <b>0</b>으로 두세요. (0 = 제한 없음, 나중에 바꿀 수 있습니다)
        </p>
        <label className="flex items-center gap-3 text-xl">
          한 달에
          <input
            type="number"
            min={0}
            value={rules.maxPerMonth}
            onChange={(e) => setRules({ ...rules, maxPerMonth: Math.max(0, Number(e.target.value) || 0) })}
            className="w-28 rounded-xl border-2 border-gray-300 px-3 py-2 text-xl"
          />
          번까지
        </label>
        <Nav onPrev={() => setPage(page - 1)} onNext={() => setPage(page + 1)} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {progress}
      <h3 className="text-2xl font-bold">이렇게 정했습니다. 맞나요?</h3>
      <ul className="space-y-2 rounded-2xl bg-gray-50 p-5 text-lg">
        {describeRules(rules).map((line) => (
          <li key={line}>✔ {line}</li>
        ))}
      </ul>
      <p className="text-base text-gray-600">저장한 뒤에도 [⚙️ 설정] 탭에서 언제든 바꿀 수 있습니다.</p>
      <div className="flex flex-wrap justify-between gap-2">
        <button className={btn} onClick={() => setPage(0)}>
          ◀ 처음 질문부터 다시
        </button>
        <button
          className={btnPrimary}
          disabled={busy}
          onClick={async () => {
            if (await saveSchool({ ...data, subRules: rules })) onSaved();
          }}
        >
          이 규칙으로 저장 ✓
        </button>
      </div>
    </div>
  );
}

function Nav({ onPrev, onNext }: { onPrev: () => void; onNext: () => void }) {
  return (
    <div className="flex justify-between gap-2 pt-2">
      <button className={btn} onClick={onPrev}>
        ◀ 이전
      </button>
      <button className={btnPrimary} onClick={onNext}>
        다음 ▶
      </button>
    </div>
  );
}
