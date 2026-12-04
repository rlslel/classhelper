"use client";

import { useApp } from "@/app/AppProvider";
import { TYPE_LABELS } from "@/app/_components/teacherUtils";

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 학교 데이터를 읽은 뒤 보이는 임시 요약 화면 (탭 화면은 다음 단계에서 만든다) */
export function SchoolSummary() {
  const { session } = useApp();
  const loaded = session?.loaded;
  if (!loaded) return null;
  const { school, teachers, classes, baseTimetable } = loaded.data;

  const typeCounts = Object.entries(TYPE_LABELS)
    .map(([type, label]) => [label, teachers.filter((t) => t.type === type).length] as const)
    .filter(([, n]) => n > 0);

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 p-6">
      <div>
        <h2 className="text-lg font-semibold">
          {school.name}{" "}
          <span className="text-sm font-normal text-gray-500">
            {school.schoolYear}학년도 {school.semester}학기
          </span>
        </h2>
      </div>

      <dl className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-lg bg-gray-50 p-3">
          <dt className="text-xs text-gray-500">학급</dt>
          <dd className="text-xl font-semibold">{classes.length}</dd>
        </div>
        <div className="rounded-lg bg-gray-50 p-3">
          <dt className="text-xs text-gray-500">교사</dt>
          <dd className="text-xl font-semibold">{teachers.length}</dd>
        </div>
        <div className="rounded-lg bg-gray-50 p-3">
          <dt className="text-xs text-gray-500">시간표 칸</dt>
          <dd className="text-xl font-semibold">{baseTimetable.length}</dd>
        </div>
      </dl>

      {typeCounts.length > 0 && (
        <p className="text-sm text-gray-600">{typeCounts.map(([label, n]) => `${label} ${n}명`).join(" · ")}</p>
      )}

      {baseTimetable.length === 0 && (
        <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
          아직 기초시간표가 없습니다. 다음 단계에서 나이스 기초시간표 PDF를 올리는 화면이 생깁니다.
        </p>
      )}

      <div className="text-xs text-gray-500">
        {Object.entries(loaded.savedInfo).map(([file, info]) => (
          <div key={file}>
            {file}: {formatTime(info.savedAt)} {info.savedBy} 저장
          </div>
        ))}
      </div>
    </section>
  );
}
