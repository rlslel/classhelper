"use client";

// 교감 처음 설정: 회원가입처럼 한 쪽씩 넘기며 학교 준비를 끝낸다 (12/3 사용자 요청)
// 소개 → 데이터 → 학교 → 기초시간표 → 교사 명단 → 보결 규칙 → 완료
import { useState } from "react";
import { useApp } from "@/app/AppProvider";
import { bigBtn, PageFrame, RoleJobs, WhatIsThis, WhereIsData } from "@/app/_components/AppIntro";
import { CalendarEditor } from "@/app/_components/CalendarEditor";
import { CreateSchoolForm } from "@/app/_components/CreateSchoolForm";
import { RulesWizard } from "@/app/_components/RulesWizard";
import { TeacherList } from "@/app/_components/SettingsTab";
import { TimetableImport } from "@/app/_components/TimetableImport";
import { describeRules } from "@/lib/substitute/rulesSheet";

const STEPS = ["소개", "데이터", "학교", "기초시간표", "교사 명단", "보결 규칙", "완료"];

/** startAtBeginning: 이미 준비된 학교에서 다시 볼 때 첫 쪽부터 */
export function SetupWizard({ onDone, startAtBeginning = false }: { onDone: () => void; startAtBeginning?: boolean }) {
  const { session } = useApp();
  const loaded = session?.loaded ?? null;
  const data = loaded?.data;
  const hasTimetable = (data?.baseTimetable.length ?? 0) > 0;
  const [step, setStep] = useState(() => (startAtBeginning || !loaded ? 0 : !hasTimetable ? 3 : 4));
  const [reimport, setReimport] = useState(false);
  const [redoRules, setRedoRules] = useState(false);
  const [rulesInQuestions, setRulesInQuestions] = useState(false);
  const go = (n: number) => {
    setStep(n);
    window.scrollTo({ top: 0 });
  };
  const prev = step > 0 ? () => go(step - 1) : undefined;
  const next = () => go(step + 1);

  if (step === 0)
    return (
      <PageFrame steps={STEPS} index={0} title="📅 이 프로그램은요" onNext={next}>
        <WhatIsThis />
      </PageFrame>
    );

  if (step === 1)
    return (
      <PageFrame steps={STEPS} index={1} title="🔒 데이터는 어디에 저장되나요?" onPrev={prev} onNext={next}>
        <WhereIsData />
      </PageFrame>
    );

  if (step === 2)
    return (
      <PageFrame
        steps={STEPS}
        index={2}
        title="🏫 우리 학교를 찾아 주세요"
        onPrev={prev}
        onNext={next}
        nextDisabled={!loaded}
        nextHint={!loaded ? "학교를 고르고 [학교 만들기]를 누르면 다음으로 넘어갈 수 있습니다" : undefined}
      >
        {!loaded || !data ? (
          <div className="space-y-4">
            <p className="text-lg leading-relaxed">
              학교 이름으로 찾아 고르면
              <br />
              <b>방학·휴업일·공휴일(학사일정)</b>도 나이스에서 자동으로 가져옵니다.
            </p>
            <CreateSchoolForm />
          </div>
        ) : (
          <div className="space-y-4 text-lg">
            <p className="rounded-2xl bg-green-50 p-5 text-green-900">
              ✓ <b>{data.school.name}</b> ({data.school.schoolYear}학년도 {data.school.semester}학기)이 준비되었습니다.
              <br />
              학사일정의 쉬는 날 <b>{data.calendar?.length ?? 0}일</b>을 가져왔습니다.
            </p>
            <details className="rounded-2xl border-2 border-gray-200 p-4">
              <summary className="cursor-pointer text-base font-semibold">학사일정(쉬는 날) 확인·고치기 ▾</summary>
              <div className="mt-3">
                <CalendarEditor data={data} canEdit />
              </div>
            </details>
          </div>
        )}
      </PageFrame>
    );

  if (step === 3 && data)
    return (
      <PageFrame
        steps={STEPS}
        index={3}
        title="📄 나이스 기초시간표를 올려 주세요"
        onPrev={prev}
        onNext={next}
        nextDisabled={!hasTimetable}
        nextHint={!hasTimetable ? "시간표를 올리고 저장하면 다음으로 넘어갈 수 있습니다" : undefined}
      >
        <div className="space-y-4">
          <div className="rounded-2xl bg-blue-50 p-5 text-base leading-relaxed text-blue-900">
            <b className="text-lg">이렇게 준비하세요</b>
            <ol className="mt-2 list-decimal space-y-1 pl-6">
              <li>
                나이스에서 <b>&lsquo;전체시간표&rsquo;</b>를 <b>전학년</b>, <b>2주</b>(기간을 2주로)로 골라 <b>PDF로 저장</b>합니다.
                파일 하나에 모든 반이 들어 있습니다.
                <span className="block text-sm">
                  2주를 받으면 두 주를 비교해 보결·행사로 바뀐 칸을 평소 수업으로 채웁니다. 한 주만 받아도 되고, 보결
                  칸은 원래 선생님을 찾아 자동으로 바꿉니다. (반별 &lsquo;기초시간표 조회&rsquo; PDF 여러 개도 됩니다.)
                </span>
              </li>
              <li>
                그 PDF를 아래 상자에 <b>끌어다 놓거나</b> <b>[PDF 고르기]</b>로 고릅니다.
              </li>
              <li>잘못 읽은 칸이 있으면 눌러서 고치고, 담임 선생님을 확인한 뒤 저장합니다.</li>
            </ol>
            <p className="mt-2 text-sm">PDF는 이 컴퓨터 안에서만 읽고, 원본 파일은 어디에도 저장하지 않습니다.</p>
          </div>
          {hasTimetable && !reimport ? (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-green-50 p-5 text-lg text-green-900">
              <span>
                ✓ <b>{data.classes.length}개 반</b>, 선생님 <b>{data.teachers.length}명</b>의 시간표가 들어 있습니다.
              </span>
              <button className={bigBtn} onClick={() => setReimport(true)}>
                다시 올리기
              </button>
            </div>
          ) : (
            <TimetableImport onDone={() => setReimport(false)} />
          )}
        </div>
      </PageFrame>
    );

  if (step === 4 && data)
    return (
      <PageFrame steps={STEPS} index={4} title="👥 선생님 명단을 확인해 주세요" onPrev={prev} onNext={next}>
        <div className="space-y-4">
          <div className="rounded-2xl bg-blue-50 p-5 text-base leading-relaxed text-blue-900">
            시간표 속 이름으로 명단을 자동으로 만들었습니다. 아래 세 가지만 확인해 주세요.
            <ul className="mt-2 list-disc space-y-1 pl-6">
              <li>
                <b>원어민·비교과</b>(보건·사서·상담)는 PDF로 구별되지 않습니다 → &lsquo;유형&rsquo;을 바꿔 주세요. 보건 선생님처럼{" "}
                <b>수업도 하는 비교과 선생님</b>은 시간표 속 수업이 그대로 들어가니 유형만 &lsquo;비교과&rsquo;로 바꾸면 됩니다 (그
                시간은 담임 없이 하는 전담 시간). 수업이 적은 전담 선생님은 아래 노란 상자에 모아 보여 드립니다.
              </li>
              <li>
                시간표에 없는 선생님(보건·사서 등)은 맨 아래에서 <b>추가</b>합니다.
              </li>
              <li>
                보결에서 꼭 빼야 하는 선생님은 <b>&lsquo;보결 제외&rsquo;</b>에 체크합니다.
              </li>
            </ul>
            <p className="mt-2">
              고쳤다면 <b>[명단 저장]</b>을 누르고, 고칠 것이 없으면 그냥 <b>[다음 ▶]</b>을 누르세요.
            </p>
          </div>
          <TeacherList key={JSON.stringify(data.teachers)} data={data} canEdit />
        </div>
      </PageFrame>
    );

  if (step === 5 && data)
    return (
      <PageFrame
        steps={STEPS}
        index={5}
        title="📋 우리 학교 보결 규칙을 정해 주세요"
        onPrev={rulesInQuestions ? undefined : prev}
        onNext={data.subRules && !redoRules ? next : undefined}
      >
        {data.subRules && !redoRules ? (
          <div className="space-y-4">
            <ul className="space-y-2 rounded-2xl bg-green-50 p-5 text-lg text-green-900">
              {describeRules(data.subRules).map((l) => (
                <li key={l}>✔ {l}</li>
              ))}
            </ul>
            <button className={bigBtn} onClick={() => setRedoRules(true)}>
              다시 정하기
            </button>
          </div>
        ) : (
          <RulesWizard
            data={data}
            onPageChange={setRulesInQuestions}
            onSaved={() => {
              setRulesInQuestions(false);
              setRedoRules(false);
              next();
            }}
          />
        )}
      </PageFrame>
    );

  if (step === 6 && session?.role)
    return (
      <PageFrame steps={STEPS} index={6} title="🎉 준비가 끝났습니다!" onPrev={prev} onNext={onDone} nextLabel="보결 화면으로 ✓">
        <div className="space-y-4">
          <p className="text-lg">
            학년부장님들께 <b>이 프로그램 주소</b>와 <b>학교 폴더</b>를 알려 주세요.
            <br />
            학년부장님은 같은 폴더를 열고 &lsquo;n학년 부장&rsquo; 역할을 고르면 됩니다.
          </p>
          <RoleJobs role={session.role} />
        </div>
      </PageFrame>
    );

  return null;
}
