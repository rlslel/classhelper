// 전체시간표의 보결('(보)') 칸을 원래 선생님으로 바꾸는 추천 (12/4 사용자: 하나하나 고치기 귀찮다)
//
// '(보)' 칸에 적힌 이름은 그 주에 들어간 보결 선생님이다. 원래 선생님은 이 순서로 찾는다.
//   ① 같은 반, 같은 과목의 다른 시간에 들어가는 선생님
//   ② 같은 학년 다른 반에서 그 과목을 가장 많이 맡은 '담임이 아닌' 선생님 (예: 5학년 체육 전담)
//   ③ 그 반 담임
// 추천한 선생님이 그 시간에 다른 반 수업이 있으면 바꾸지 않고 '확인 필요'로 남긴다.
// 순수 함수 (테스트: tests/fixSubstitutes.test.ts)

import type { ParsedCell, ParsedClassTimetable } from "./neisPdf";

const isSub = (c: ParsedCell) => !!c.subFix;

/** 보결 칸을 빼고 센 담임 후보 (가장 많이 나오는 교사) */
export function homeroomOf(p: ParsedClassTimetable): string | null {
  const counts = new Map<string, number>();
  for (const c of p.cells) {
    if (!c.teacherName || (c.subFix && !c.subFix.applied)) continue;
    counts.set(c.teacherName, (counts.get(c.teacherName) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [name, n] of counts) {
    if (n > bestCount) {
      best = name;
      bestCount = n;
    }
  }
  return best;
}

const topOf = (counts: Map<string, number>): string | null => {
  let best: string | null = null;
  let n = 0;
  for (const [k, v] of counts) if (v > n) [best, n] = [k, v];
  return best;
};

export function fixSubstitutes(
  classes: ParsedClassTimetable[],
): ParsedClassTimetable[] {
  // 담임은 보결 칸을 빼고 센다
  const homeroom = new Map(classes.map((c) => [c, homeroomOf(c)]));
  // 보결이 아닌 칸으로: 요일·교시마다 수업 중인 교사 → 반
  const busy = new Map<string, Map<string, ParsedClassTimetable>>();
  for (const cls of classes) {
    for (const c of cls.cells) {
      if (isSub(c) || !c.teacherName) continue;
      const k = `${c.weekday}|${c.period}`;
      if (!busy.has(k)) busy.set(k, new Map());
      busy.get(k)!.set(c.teacherName, cls);
    }
  }

  return classes.map((cls) => {
    const hr = homeroom.get(cls) ?? null;
    let changed = false;
    const cells = cls.cells.map((c) => {
      if (!c.subFix || c.subFix.reason) return c; // 보결 칸이 아니거나 이미 추천함
      changed = true;
      let to: string | null = null;
      let reason = "";
      // ① 같은 반, 같은 과목
      const same = new Map<string, number>();
      for (const x of cls.cells)
        if (!isSub(x) && x.subject === c.subject && x.teacherName)
          same.set(x.teacherName, (same.get(x.teacherName) ?? 0) + 1);
      to = topOf(same);
      if (to)
        reason =
          to === hr
            ? "이 반 담임 (이 반 다른 " + c.subject + " 시간)"
            : `이 반 다른 ${c.subject} 시간`;
      // ② 같은 학년 다른 반의 그 과목 전담
      if (!to) {
        const grade = new Map<string, number>();
        for (const other of classes) {
          if (other === cls || other.grade !== cls.grade) continue;
          const otherHr = homeroom.get(other);
          for (const x of other.cells)
            if (
              !isSub(x) &&
              x.subject === c.subject &&
              x.teacherName &&
              x.teacherName !== otherHr
            )
              grade.set(x.teacherName, (grade.get(x.teacherName) ?? 0) + 1);
        }
        to = topOf(grade);
        if (to) reason = `${cls.grade}학년 ${c.subject} 전담`;
      }
      // ③ 담임
      if (!to && hr) {
        to = hr;
        reason = "이 반 담임";
      }
      if (!to)
        return {
          ...c,
          subFix: {
            ...c.subFix,
            to: null,
            reason: "찾지 못함",
            applied: false,
            uncertain: true,
          },
        };
      // 그 시간에 다른 반 수업이 있으면 바꾸지 않는다
      const elsewhere = busy.get(`${c.weekday}|${c.period}`)?.get(to);
      if (elsewhere && elsewhere !== cls) {
        return {
          ...c,
          subFix: {
            ...c.subFix,
            to,
            reason: `${reason} — 그 시간 ${elsewhere.grade}-${elsewhere.className} 수업이 있어 확인 필요`,
            applied: false,
            uncertain: true,
          },
        };
      }
      return {
        ...c,
        teacherName: to,
        subFix: { ...c.subFix, to, reason, applied: true },
      };
    });
    return changed ? { ...cls, cells } : cls;
  });
}

/** 추천을 모두 되돌리기(PDF에 적힌 보결 선생님) / 다시 적용하기 */
export function setSubFixApplied(
  classes: ParsedClassTimetable[],
  apply: boolean,
): ParsedClassTimetable[] {
  return classes.map((cls) =>
    cls.cells.some((c) => c.subFix)
      ? {
          ...cls,
          cells: cls.cells.map((c) => {
            if (!c.subFix) return c;
            const on = apply && !!c.subFix.to && !c.subFix.uncertain;
            return {
              ...c,
              teacherName: on ? c.subFix.to : c.subFix.from,
              subFix: { ...c.subFix, applied: on },
            };
          }),
        }
      : cls,
  );
}
