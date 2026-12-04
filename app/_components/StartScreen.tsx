"use client";

import { useSyncExternalStore } from "react";
import { useApp } from "@/app/AppProvider";
import { isEmbeddedBrowser, isFolderSupported } from "@/lib/storage";

const noSubscribe = () => () => {};

// 서버에서 미리 그릴 때는 기본값, 브라우저에서는 실제 값
const useFolderSupported = () => useSyncExternalStore(noSubscribe, isFolderSupported, () => true);
const useEmbedded = () => useSyncExternalStore(noSubscribe, () => isEmbeddedBrowser(), () => false);

export function StartScreen() {
  const { openDemo, openFolder, reopenFolder, openFiles, rememberedFolder, busy, error } = useApp();
  const folderSupported = useFolderSupported();
  const embedded = useEmbedded();

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-gray-200 p-6">
        <h2 className="text-lg font-semibold">우리 학교 데이터로 시작하기</h2>
        <p className="mt-1 text-sm text-gray-600">
          구글 공유드라이브의 학교 폴더(예: <code className="rounded bg-gray-100 px-1">G:\공유 드라이브\…\시간표도우미</code>)를
          고르세요. 처음이면 빈 폴더를 고르면 됩니다.
        </p>

        {embedded && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            지금 창은 다른 프로그램 안에 들어 있는 브라우저라 <b>학교 폴더를 열 수 없습니다.</b> 크롬이나 엣지를 열고
            주소창에 <code className="rounded bg-white px-1">{typeof location === "undefined" ? "" : location.origin}</code>
            을(를) 입력해 주세요. 체험 모드는 이 창에서도 됩니다.
          </p>
        )}

        {folderSupported ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {rememberedFolder && (
              <button
                onClick={reopenFolder}
                disabled={busy}
                className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                지난번 폴더 다시 열기 ({rememberedFolder})
              </button>
            )}
            <button
              onClick={() => openFolder()}
              disabled={busy}
              className={
                rememberedFolder
                  ? "rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50 disabled:opacity-50"
                  : "rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              }
            >
              학교 데이터 폴더 열기
            </button>
            <details className="w-full rounded-lg bg-gray-50 p-3 text-sm" open={!!error}>
              <summary className="cursor-pointer font-medium text-gray-700">폴더 열기가 안 될 때</summary>
              <ol className="mt-2 list-decimal space-y-3 pl-5 text-gray-600">
                <li>
                  폴더 창에서 폴더를 고른 뒤 오른쪽 아래 <b>[폴더 선택]</b>을 눌렀는지 확인해 주세요. 바탕화면·문서 폴더
                  자체는 고를 수 없으니 그 안의 폴더를 고릅니다.
                </li>
                <li>
                  다른 브라우저(<b>엣지</b> 또는 크롬)로 같은 주소를 열어 보세요.
                </li>
                <li>
                  <label className="inline-block cursor-pointer rounded border border-gray-300 bg-white px-3 py-1 font-medium hover:bg-gray-100">
                    폴더 파일 불러오기
                    <input
                      type="file"
                      // @ts-expect-error 폴더째 고르기 (비표준 속성이지만 모든 주요 브라우저 지원)
                      webkitdirectory=""
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) openFiles(e.target.files, { allowEmpty: true });
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <span className="ml-1">
                    — 폴더 안 파일을 읽어 옵니다. 저장하면 파일이 <b>내려받아지므로</b> 학교 폴더에 덮어써 주세요.
                    브라우저가 &lsquo;업로드&rsquo;라고 물어도 파일은 이 컴퓨터 밖으로 나가지 않습니다.
                  </span>
                </li>
              </ol>
            </details>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              이 브라우저는 폴더에 바로 저장할 수 없습니다. 크롬·엣지·웨일을 쓰시면 더 편합니다. 지금은 학교 폴더의
              파일을 불러온 뒤, 저장할 때 내려받은 파일을 폴더에 덮어쓰는 방식으로 쓸 수 있습니다.
            </p>
            <label className="inline-block cursor-pointer rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700">
              데이터 파일 불러오기
              <input
                type="file"
                accept=".json"
                multiple
                className="hidden"
                onChange={(e) => e.target.files && openFiles(e.target.files)}
              />
            </label>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 p-6">
        <h2 className="text-lg font-semibold">체험 모드</h2>
        <p className="mt-1 text-sm text-gray-600">
          가상초등학교(6개 학년 × 8반, 가상 교사 62명)로 모든 기능을 써 볼 수 있습니다. 실제 개인정보는 없으며,
          새로고침하면 처음 상태로 돌아갑니다.
        </p>
        <button
          onClick={openDemo}
          disabled={busy}
          className="mt-4 rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50 disabled:opacity-50"
        >
          가상초등학교 열기
        </button>
      </section>
    </div>
  );
}
