// 배포용 정적 사이트를 site/ 폴더에 만든다 (개발 서버를 켜 둔 채로도 가능)
//   npm run build:site
import { execSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";

// Vercel 프로젝트 연결 정보(site/.vercel)는 지우지 않고 다시 넣는다
// (지우면 다음 배포 때 새 프로젝트가 만들어져 주소가 바뀐다 — 12/3 실제로 겪음)
const keepLink = existsSync("site/.vercel");
if (keepLink) cpSync("site/.vercel", ".vercel-site-link", { recursive: true });
rmSync("site", { recursive: true, force: true });
execSync("node scripts/copy-pdf-worker.mjs", { stdio: "inherit" });
execSync("npx next build", { stdio: "inherit", env: { ...process.env, NEXT_DIST_DIR: "site" } });
// 정적 파일 말고 빌드 중간 파일은 지운다 (배포에 필요 없음)
for (const d of ["cache", "server", "types", "diagnostics"]) rmSync(`site/${d}`, { recursive: true, force: true });
if (keepLink) {
  cpSync(".vercel-site-link", "site/.vercel", { recursive: true });
  rmSync(".vercel-site-link", { recursive: true, force: true });
}
console.log("\n완료: site/ 폴더가 배포할 파일입니다.");
