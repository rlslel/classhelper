import { afterEach, describe, expect, it, vi } from "vitest";
import { browserName, isEmbeddedBrowser, pickFolder } from "@/lib/storage";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const EDGE = `${CHROME} Edg/142.0.0.0`;
const CLAUDE_APP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/6.28899.6 Chrome/156.0.8078.100 Safari/537.36 MSIX";

describe("브라우저 구별", () => {
  it("크롬·엣지·Claude 앱 내장 브라우저를 구별한다", () => {
    expect(browserName(CHROME)).toBe("크롬");
    expect(browserName(EDGE)).toBe("엣지");
    expect(browserName(CLAUDE_APP)).toBe("Claude 앱 내장 브라우저");
    expect(isEmbeddedBrowser(CLAUDE_APP)).toBe(true);
    expect(isEmbeddedBrowser(CHROME)).toBe(false);
  });
});

describe("폴더 고르기 실패 안내", () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(ua: string, picker: () => Promise<unknown>) {
    vi.stubGlobal("navigator", { userAgent: ua });
    vi.stubGlobal("window", { showDirectoryPicker: picker });
  }
  const abort = async () => {
    throw Object.assign(new Error("The user aborted a request."), { name: "AbortError" });
  };

  it("앱 내장 브라우저에서는 크롬·엣지로 열라고 안내하고 진단을 붙인다", async () => {
    setup(CLAUDE_APP, abort);
    await expect(pickFolder()).rejects.toThrow(/이 창\(Claude 앱 내장 브라우저\)에서는 폴더를 열 수 없습니다.*진단: .*AbortError/);
  });

  it("크롬에서 실패하면 엣지·대체 방법을 안내하고 원래 오류를 붙인다", async () => {
    setup(CHROME, abort);
    await expect(pickFolder()).rejects.toThrow(/엣지.*폴더 열기가 안 될 때.*진단: 크롬, AbortError: The user aborted a request\./);
  });

  it("폴더 창은 옵션 없이 연다 (크롬에서 id·mode 옵션을 넘기면 실패했다)", async () => {
    const calls: unknown[][] = [];
    setup(CHROME, async (...args: unknown[]) => {
      calls.push(args);
      return { kind: "directory", name: "새 폴더", getFileHandle: async () => ({}) };
    });
    vi.stubGlobal("indexedDB", undefined);
    const store = await pickFolder();
    expect(calls).toEqual([[]]);
    expect(store.label).toBe("새 폴더");
  });

  it("폴더 고르기를 지원하지 않으면 그렇게 알린다", async () => {
    vi.stubGlobal("navigator", { userAgent: CHROME });
    vi.stubGlobal("window", {});
    await expect(pickFolder()).rejects.toThrow("지원하지 않습니다");
  });
});
