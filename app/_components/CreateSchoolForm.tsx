"use client";

import { useState } from "react";
import { useApp } from "@/app/AppProvider";
import { SchoolSearch } from "@/app/_components/SchoolSearch";
import { BUILTIN_NEIS_KEY, fetchOffDays, schoolYearRange, type SchoolHit } from "@/lib/neis";
import type { OffDay } from "@/lib/types";

export function CreateSchoolForm() {
  const { session, createSchool, busy } = useApp();
  const now = new Date();
  // 3~8월이면 그해 1학기, 9~2월이면 2학기 (1~2월은 지난해 학년도)
  const month = now.getMonth() + 1;
  const [hit, setHit] = useState<SchoolHit | null>(null);
  const [manual, setManual] = useState(false);
  const [name, setName] = useState("");
  const [schoolYear, setSchoolYear] = useState(month <= 2 ? now.getFullYear() - 1 : now.getFullYear());
  const [semester, setSemester] = useState<1 | 2>(month >= 3 && month <= 8 ? 1 : 2);
  const [maxPeriods, setMaxPeriods] = useState(6);
  const [status, setStatus] = useState<string | null>(null);

  if (session?.role?.kind !== "admin") {
    return (
      <section className="rounded-xl border border-amber-300 bg-amber-50 p-6">
        <h2 className="text-lg font-semibold">아직 학교가 만들어지지 않은 폴더입니다</h2>
        <p className="mt-1 text-sm text-gray-700">
          교감 선생님이 이 폴더에서 먼저 학교를 만들어야 합니다. 폴더를 잘못 고르셨다면 &lsquo;닫기&rsquo;를 누르고
          다시 골라 주세요.
        </p>
      </section>
    );
  }

  const finalName = manual ? name.trim() : (hit?.name ?? "");

  async function submit() {
    let calendar: OffDay[] = [];
    if (hit && BUILTIN_NEIS_KEY) {
      setStatus("나이스에서 학사일정을 불러오는 중…");
      try {
        const { from, to } = schoolYearRange(schoolYear);
        calendar = await fetchOffDays(hit.officeCode, hit.schoolCode, from, to);
      } catch {
        // 학사일정을 못 불러와도 학교는 만든다 (나중에 [설정]에서 다시 불러오기)
        calendar = [];
      }
    }
    setStatus(null);
    await createSchool(
      {
        name: finalName,
        schoolYear,
        semester,
        maxPeriods,
        ...(hit && !manual ? { neis: { officeCode: hit.officeCode, schoolCode: hit.schoolCode } } : {}),
      },
      calendar,
    );
  }

  return (
    <form
      className="space-y-4 rounded-xl border border-gray-200 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (finalName) submit();
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">새 학교 만들기</h2>
        <p className="mt-1 text-sm text-gray-600">
          우리 학교를 찾아 고르면 <b>학사일정(방학·휴업일·공휴일)도 나이스에서 자동으로</b> 불러옵니다. 이 폴더에{" "}
          <code className="rounded bg-gray-100 px-1">학교설정.json</code>, <code className="rounded bg-gray-100 px-1">기초시간표.json</code>{" "}
          파일이 만들어집니다.
        </p>
      </div>

      {manual ? (
        <label className="block">
          <span className="text-sm font-medium">학교 이름 (직접 입력)</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: ○○초등학교"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
          />
          <button type="button" onClick={() => setManual(false)} className="mt-1 text-xs text-blue-600 underline">
            학교 찾기로 돌아가기
          </button>
        </label>
      ) : (
        <div>
          <span className="text-sm font-medium">우리 학교 찾기</span>
          <div className="mt-1">
            <SchoolSearch selected={hit} onSelect={setHit} />
          </div>
          <button type="button" onClick={() => setManual(true)} className="mt-1 text-xs text-gray-500 underline">
            학교가 검색되지 않으면 이름 직접 입력 (학사일정은 직접 넣어야 함)
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <label className="block">
          <span className="text-sm font-medium">학년도</span>
          <input
            type="number"
            value={schoolYear}
            onChange={(e) => setSchoolYear(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium">학기</span>
          <select
            value={semester}
            onChange={(e) => setSemester(Number(e.target.value) as 1 | 2)}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
          >
            <option value={1}>1학기</option>
            <option value={2}>2학기</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">하루 최대 교시</span>
          <input
            type="number"
            min={4}
            max={8}
            value={maxPeriods}
            onChange={(e) => setMaxPeriods(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
          />
        </label>
      </div>
      {status && <p className="text-sm text-blue-700">{status}</p>}
      <button
        type="submit"
        disabled={busy || !finalName || !!status}
        className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        학교 만들기
      </button>
    </form>
  );
}
