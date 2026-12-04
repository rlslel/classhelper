// pdf.js 작업 파일을 public/ 으로 복사한다 (npm run dev / build 전에 자동 실행)
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("public", { recursive: true });
copyFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "public/pdf.worker.min.mjs");
