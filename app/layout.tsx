import type { Metadata } from "next";
import { AppProvider } from "./AppProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "보결·외부강사 시간표 도우미",
  description: "보결 배정과 외부강사 시간표 조정을 돕는 프로그램. 데이터는 학교 폴더에만 저장됩니다.",
};

/**
 * 콘텐츠 보안 정책 (배포판에만 적용)
 * - 이 페이지가 데이터를 주고받을 수 있는 곳은 자기 자신과 나이스 교육정보 개방 포털뿐이다.
 *   → 실수로라도 학교 데이터가 다른 서버로 나가는 것을 브라우저가 막는다 (CLAUDE.md §8)
 * - 개발 모드(npm run dev)는 화면 자동 새로고침에 eval 등이 필요해 적용하지 않는다.
 */
const CSP = [
  "default-src 'self'",
  "connect-src 'self' https://open.neis.go.kr",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head>{process.env.NODE_ENV === "production" && <meta httpEquiv="Content-Security-Policy" content={CSP} />}</head>
      <body className="antialiased">
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
