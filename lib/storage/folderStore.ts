// 학교 데이터 폴더 저장소 (File System Access API: 크롬·엣지·웨일)
// 구글 공유드라이브는 Google Drive 데스크톱 앱이 PC에 만든 폴더(G:\공유 드라이브\…)를 고르면 된다.

import type { DataStore } from "./types";

// TypeScript 기본 타입에 아직 없는 부분만 최소한으로 선언한다
type PermissionMode = { mode: "read" | "readwrite" };

export interface DirHandle {
  readonly kind: "directory";
  readonly name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  queryPermission?(desc: PermissionMode): Promise<PermissionState>;
  requestPermission?(desc: PermissionMode): Promise<PermissionState>;
}

export interface FileHandleLike {
  getFile(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

type WindowWithPicker = Window & {
  showDirectoryPicker?: (options?: { id?: string; mode?: "read" | "readwrite" }) => Promise<DirHandle>;
};

export class FolderStore implements DataStore {
  readonly kind = "folder" as const;

  constructor(private readonly dir: DirHandle) {}

  get label() {
    return this.dir.name;
  }

  async read(fileName: string): Promise<unknown | null> {
    let text: string;
    try {
      const handle = await this.dir.getFileHandle(fileName);
      text = await (await handle.getFile()).text();
    } catch (e) {
      if (e instanceof Error && e.name === "NotFoundError") return null;
      throw e;
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${fileName}: 파일 내용이 손상되었습니다. 드라이브의 '버전 관리'에서 이전 버전을 복원해 주세요.`);
    }
  }

  async write(fileName: string, value: unknown): Promise<void> {
    await this.ensureWritable();
    const handle = await this.dir.getFileHandle(fileName, { create: true });
    // createWritable은 임시 파일에 쓴 뒤 close할 때 한 번에 바꾼다 → 저장 도중 끊겨도 원본이 깨지지 않는다
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(value, null, 2));
    await writable.close();
  }

  /**
   * 처음 저장할 때 '파일 수정 허용'을 요청한다.
   * (폴더를 고를 때는 보기 권한만 받는다 — 고르자마자 수정 허용 창이 뜨면 헷갈리기 쉽다)
   * 저장 버튼을 누른 직후에 불려야 권한 창이 뜬다.
   */
  private async ensureWritable(): Promise<void> {
    const desc: PermissionMode = { mode: "readwrite" };
    let state = (await this.dir.queryPermission?.(desc)) ?? "granted";
    if (state === "prompt") state = (await this.dir.requestPermission?.(desc)) ?? "denied";
    if (state !== "granted") {
      throw new Error(
        `'${this.dir.name}' 폴더에 저장할 권한이 없습니다. 저장할 때 뜨는 창에서 [파일 수정] 또는 [허용]을 눌러 주세요.`,
      );
    }
  }
}

/** 이 브라우저가 폴더 직접 저장을 지원하는지 */
export function isFolderSupported(): boolean {
  return typeof window !== "undefined" && typeof (window as WindowWithPicker).showDirectoryPicker === "function";
}

/** 화면 안내·진단용 브라우저 이름 */
export function browserName(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): string {
  if (/Claude\//.test(ua)) return "Claude 앱 내장 브라우저";
  if (/Electron\//.test(ua)) return "앱 내장 브라우저";
  if (/Whale\//.test(ua)) return "웨일";
  if (/Edg\//.test(ua)) return "엣지";
  if (/Chrome\//.test(ua)) return "크롬";
  if (/Firefox\//.test(ua)) return "파이어폭스";
  if (/Safari\//.test(ua)) return "사파리";
  return "알 수 없는 브라우저";
}

/**
 * 다른 프로그램 안에 들어 있는 브라우저(예: Claude 앱의 미리보기 창)인지.
 * 이런 브라우저는 폴더 고르기 창은 열려도, 고른 폴더를 허락하는 장치가 없어 '취소'로 끝난다.
 */
export function isEmbeddedBrowser(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /Claude\/|Electron\//.test(ua);
}

const OPEN_IN_CHROME = "크롬이나 엣지를 열고 주소창에 지금 주소(예: http://localhost:3000)를 입력해 주세요.";

/**
 * 폴더 고르기 창을 띄운다. 열지 못하면 이유를 담은 오류를 던진다.
 *
 * 옵션을 하나도 넘기지 않는다 (11/30 확인):
 *   윈도우 크롬에서 { id, mode } 옵션을 넘기면 폴더를 골라도 'The user aborted a request'로 실패했고,
 *   옵션 없이 부르면 크롬·엣지 모두 정상이었다. 옵션이 없으면 보기 권한만 받는다 (수정 권한은 저장할 때).
 */
export async function pickFolder(): Promise<FolderStore> {
  const w = window as WindowWithPicker;
  if (typeof w.showDirectoryPicker !== "function") {
    throw new Error(`이 브라우저(${browserName()})는 폴더 직접 저장을 지원하지 않습니다. ${OPEN_IN_CHROME}`);
  }
  let dir: DirHandle;
  try {
    // window에서 바로 불러야 한다 (함수만 떼어 부르면 일부 브라우저에서 오류)
    dir = await w.showDirectoryPicker();
  } catch (e) {
    const diag = `(진단: ${browserName()}, ${describeError(e)})`;
    if (isEmbeddedBrowser()) {
      throw new Error(`이 창(${browserName()})에서는 폴더를 열 수 없습니다. ${OPEN_IN_CHROME} ${diag}`);
    }
    if (isNamedError(e, "AbortError")) {
      throw new Error(
        `폴더를 열지 못했습니다. 폴더 창에서 폴더를 고른 뒤 [폴더 선택]을 눌러 주세요. 그래도 안 되면 엣지에서 열거나, 아래 '폴더 열기가 안 될 때'의 [폴더 파일 불러오기]를 써 주세요. ${diag}`,
      );
    }
    if (isNamedError(e, "SecurityError")) {
      throw new Error(`브라우저가 폴더 열기를 막았습니다. 주소창이 http://localhost 또는 https:// 로 시작하는지 확인해 주세요. ${diag}`);
    }
    throw new Error(`폴더를 열지 못했습니다. ${diag}`);
  }
  await rememberFolder(dir);
  return new FolderStore(dir);
}

function describeError(e: unknown): string {
  if (typeof e === "object" && e !== null) {
    const { name, message } = e as { name?: unknown; message?: unknown };
    return `${String(name ?? "오류")}: ${String(message ?? "")}`;
  }
  return String(e);
}

function isNamedError(e: unknown, name: string): boolean {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === name;
}

/**
 * 지난번에 고른 폴더를 다시 연다. 버튼 클릭 안에서 불러야 권한 창이 뜬다.
 * 권한을 거절하면 null
 */
export async function reopenRememberedFolder(): Promise<FolderStore | null> {
  const dir = await getRememberedFolder();
  if (!dir) return null;
  // 다시 열 때도 보기 권한만 받는다 (수정 권한은 저장할 때)
  const desc: PermissionMode = { mode: "read" };
  let state = (await dir.queryPermission?.(desc)) ?? "granted";
  if (state !== "granted") state = (await dir.requestPermission?.(desc)) ?? "denied";
  return state === "granted" ? new FolderStore(dir) : null;
}

// ---- 고른 폴더 기억하기 (IndexedDB) ----
// 폴더 '이름표'만 이 브라우저에 남긴다. 파일 내용은 저장하지 않는다.

const DB_NAME = "timetable-helper";
const STORE_NAME = "handles";
const KEY = "dataFolder";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function rememberFolder(dir: DirHandle) {
  try {
    await idb("readwrite", (s) => s.put(dir, KEY));
  } catch {
    // 기억하지 못해도 이번 사용에는 지장이 없다
  }
}

export async function getRememberedFolder(): Promise<DirHandle | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    return (await idb<DirHandle | undefined>("readonly", (s) => s.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

export async function forgetFolder() {
  try {
    await idb("readwrite", (s) => s.delete(KEY));
  } catch {
    // 무시
  }
}
