import type { NextConfig } from "next";

// 서버 없이 정적 파일로만 배포한다 (데이터를 외부로 보내지 않기 위함)
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  // 개발 서버(npm run dev)를 켜 둔 채 배포판을 만들 수 있게 빌드 작업 폴더를 따로 쓸 수 있다
  // (npm run build:site → site/ 폴더에 배포할 정적 파일이 만들어진다)
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
