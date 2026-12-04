// 폴더 직접 저장을 지원하지 않는 브라우저(파이어폭스·사파리 등)용 저장소
// 읽기: 사용자가 고른 파일들 / 저장: 그 파일을 다운로드한다 → 사용자가 학교 폴더에 덮어쓴다

import type { DataStore } from "./types";

export class DownloadStore implements DataStore {
  readonly kind = "download" as const;
  readonly label = "불러온 파일";
  private files = new Map<string, string>();

  /** 파일 고르기 창에서 받은 파일들로 만든다 */
  static async fromFiles(
    fileList: Iterable<{ name: string; webkitRelativePath?: string; text(): Promise<string> }>,
  ): Promise<DownloadStore> {
    const store = new DownloadStore();
    for (const file of fileList) {
      // 폴더째 고른 경우 하위 폴더 안의 파일은 건너뛴다 ("폴더/파일.json"만)
      const depth = file.webkitRelativePath ? file.webkitRelativePath.split("/").length : 1;
      if (file.name.endsWith(".json") && depth <= 2) store.files.set(file.name, await file.text());
    }
    return store;
  }

  get fileNames() {
    return [...this.files.keys()];
  }

  async read(fileName: string): Promise<unknown | null> {
    const text = this.files.get(fileName);
    if (text === undefined) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${fileName}: 파일 내용이 손상되었습니다.`);
    }
  }

  async write(fileName: string, value: unknown): Promise<void> {
    const text = JSON.stringify(value, null, 2);
    this.files.set(fileName, text);
    if (typeof document === "undefined") return;
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
