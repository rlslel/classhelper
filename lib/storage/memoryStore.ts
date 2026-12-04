import type { DataStore } from "./types";

/** 체험 모드·테스트용 저장소. 메모리에만 있고 새로고침하면 사라진다. */
export class MemoryStore implements DataStore {
  readonly kind = "memory" as const;
  private files = new Map<string, string>();

  constructor(readonly label = "체험 모드") {}

  async read(fileName: string): Promise<unknown | null> {
    const text = this.files.get(fileName);
    return text === undefined ? null : JSON.parse(text);
  }

  async write(fileName: string, value: unknown): Promise<void> {
    // 문자열로 저장해 두어 실제 파일처럼 복사본만 주고받게 한다
    this.files.set(fileName, JSON.stringify(value));
  }
}
