// 교사 목록 정렬·유형 이름 (여러 화면이 함께 쓴다)
import type { Teacher, TeacherType } from "@/lib/types";

export const TYPE_ORDER: TeacherType[] = ["homeroom", "specialist", "native", "nonHomeroom", "admin", "principal"];

export const TYPE_LABELS: Record<TeacherType, string> = {
  homeroom: "담임",
  specialist: "전담",
  native: "원어민",
  nonHomeroom: "비교과",
  admin: "교감",
  principal: "교장",
};

/** 이름 옆에 붙일 학급·유형: "3-2 담임", "5학년 전담", "비교과" (12/4 사용자: 이름만으로는 누군지 모름) */
export function teacherRole(t: Teacher): string {
  if (t.type === "homeroom" && t.classId) return `${t.classId} 담임`;
  if ((t.type === "specialist" || t.type === "nonHomeroom") && t.grade) return `${t.grade}학년 ${TYPE_LABELS[t.type]}`;
  return TYPE_LABELS[t.type];
}

/** "홍길동 (3-2 담임)". 별칭처럼 이름에 이미 들어 있으면("6-1 담임", "체육전담A") 붙이지 않는다 */
export function teacherLabel(t: Teacher): string {
  const role = teacherRole(t);
  return t.displayName.includes(role) || t.displayName.includes(TYPE_LABELS[t.type]) ? t.displayName : `${t.displayName} (${role})`;
}

/** 담임 학급 순서용: "6-바다" → [6, "바다"]. 학급이 없으면 맨 뒤 */
function classOrder(t: Teacher): [number, string] {
  if (!t.classId) return [99, ""];
  const m = t.classId.match(/^(\d+)-(.*)$/);
  return m ? [Number(m[1]), m[2]] : [t.grade ?? 98, t.classId];
}

/** 유형 순서(담임→전담→원어민→비교과→교감→교장) → 담임은 학급 순(학년 → 반 이름, 12/4 사용자) → 이름 순 */
export function sortTeachers(teachers: Teacher[]): Teacher[] {
  return [...teachers].sort((a, b) => {
    const byType = TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type);
    if (byType) return byType;
    if (a.type === "homeroom") {
      const [ga, na] = classOrder(a);
      const [gb, nb] = classOrder(b);
      const byClass = ga - gb || na.localeCompare(nb, "ko", { numeric: true });
      if (byClass) return byClass;
    }
    return a.displayName.localeCompare(b.displayName, "ko", { numeric: true });
  });
}
