"use client";

import { useApp } from "@/app/AppProvider";
import { GRADES, roleLabel, writableFiles, type Role } from "@/lib/storage";

const ROLES: Role[] = [
  { kind: "admin" },
  ...GRADES.map((grade) => ({ kind: "grade" as const, grade })),
  { kind: "viewer" },
];

const DESCRIPTIONS: Record<Role["kind"], string> = {
  admin: "학교 설정, 기초시간표, 보결 배정",
  grade: "우리 학년 외부강사·행사",
  viewer: "보기만 합니다",
};

export function RolePicker() {
  const { chooseRole, session } = useApp();

  return (
    <section className="rounded-xl border border-gray-200 p-6">
      <h2 className="text-lg font-semibold">어떤 역할로 쓰시나요?</h2>
      <p className="mt-1 text-sm text-gray-600">
        역할마다 저장하는 파일이 달라서 여러 선생님이 같은 폴더를 써도 서로 덮어쓰지 않습니다. 다른 역할의 내용은
        모두 볼 수 있습니다.
        {session?.store.kind !== "memory" && " 고른 역할은 이 브라우저에 기억됩니다."}
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {ROLES.map((role) => (
          <button
            key={roleLabel(role)}
            onClick={() => chooseRole(role)}
            className="rounded-lg border border-gray-300 p-3 text-left hover:border-blue-500 hover:bg-blue-50"
          >
            <div className="font-medium">{roleLabel(role)}</div>
            <div className="text-xs text-gray-500">
              {DESCRIPTIONS[role.kind]}
              {writableFiles(role).length > 0 && ` · 저장: ${writableFiles(role).join(", ")}`}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
