import { describe, expect, it } from "vitest";
import { generateDemoSchool } from "@/fixtures/demoSchool";
import {
  canWrite,
  createDemoStore,
  createSchool,
  DownloadStore,
  FILES,
  FolderStore,
  loadSchool,
  MemoryStore,
  unwrapEnvelope,
  wrapEnvelope,
  writeFile,
  type DirHandle,
  type Role,
} from "@/lib/storage";

const admin: Role = { kind: "admin" };
const grade6: Role = { kind: "grade", grade: 6 };
const viewer: Role = { kind: "viewer" };

describe("역할별 저장 권한", () => {
  it("교감은 학교설정·기초시간표·보결만 저장한다", () => {
    expect(canWrite(admin, FILES.settings)).toBe(true);
    expect(canWrite(admin, FILES.substitute)).toBe(true);
    expect(canWrite(admin, FILES.grade(6))).toBe(false);
  });

  it("학년 부장은 자기 학년 파일만 저장한다", () => {
    expect(canWrite(grade6, FILES.grade(6))).toBe(true);
    expect(canWrite(grade6, FILES.grade(5))).toBe(false);
    expect(canWrite(grade6, FILES.settings)).toBe(false);
  });

  it("열람은 아무것도 저장하지 못한다", async () => {
    expect(canWrite(viewer, FILES.settings)).toBe(false);
    await expect(writeFile(new MemoryStore(), viewer, FILES.settings, {})).rejects.toThrow("저장할 수 없습니다");
  });
});

describe("파일 겉봉투", () => {
  it("저장한 역할과 시각을 남기고 그대로 되돌린다", () => {
    const env = wrapEnvelope(FILES.grade(6), grade6, { a: 1 }, new Date("2026-11-26T00:00:00Z"));
    expect(env.savedBy).toBe("6학년 부장");
    expect(unwrapEnvelope(env, FILES.grade(6)).data).toEqual({ a: 1 });
  });

  it("다른 프로그램의 JSON은 거부한다", () => {
    expect(() => unwrapEnvelope({ hello: 1 }, "x.json")).toThrow("데이터 파일이 아닙니다");
    expect(() => unwrapEnvelope(null, "x.json")).toThrow();
  });

  it("더 새 버전 파일은 새로고침을 안내한다", () => {
    const env = { ...wrapEnvelope("x.json", admin, {}), version: 999 };
    expect(() => unwrapEnvelope(env, "x.json")).toThrow("새로고침");
  });
});

describe("학교 데이터 읽기·저장", () => {
  it("빈 저장소에서는 null, 학교를 만들면 읽힌다", async () => {
    const store = new MemoryStore();
    expect(await loadSchool(store)).toBeNull();
    await createSchool(store, admin, { name: "새학교", schoolYear: 2026, semester: 2, maxPeriods: 6 });
    const loaded = await loadSchool(store);
    expect(loaded?.data.school.name).toBe("새학교");
    expect(loaded?.data.baseTimetable).toEqual([]);
    expect(loaded?.savedInfo[FILES.settings].savedBy).toBe("교감");
  });

  it("체험 모드 저장소는 가상 학교를 그대로 돌려준다", async () => {
    const demo = generateDemoSchool();
    const loaded = await loadSchool(await createDemoStore(demo));
    expect(loaded?.data).toEqual(demo);
  });
});

describe("폴더 저장소 (가짜 폴더로 확인)", () => {
  function fakeDir(): DirHandle & { files: Map<string, string> } {
    const files = new Map<string, string>();
    return {
      kind: "directory",
      name: "가짜폴더",
      files,
      async getFileHandle(name, options) {
        if (!files.has(name) && !options?.create) {
          throw Object.assign(new Error("없음"), { name: "NotFoundError" });
        }
        return {
          getFile: async () => ({ text: async () => files.get(name) ?? "" }),
          createWritable: async () => {
            let buf = "";
            return {
              write: async (d: string) => void (buf += d),
              close: async () => void files.set(name, buf),
            };
          },
        };
      },
    };
  }

  it("파일을 쓰고 다시 읽는다, 없는 파일은 null", async () => {
    const dir = fakeDir();
    const store = new FolderStore(dir);
    expect(await store.read("없음.json")).toBeNull();
    await store.write("a.json", { x: 1 });
    expect(await store.read("a.json")).toEqual({ x: 1 });
    expect(store.label).toBe("가짜폴더");
  });

  it("저장할 때 수정 권한을 요청하고, 거절하면 알기 쉬운 오류", async () => {
    const asked: string[] = [];
    const make = (answer: PermissionState) =>
      Object.assign(fakeDir(), {
        queryPermission: async () => "prompt" as PermissionState,
        requestPermission: async (d: { mode: string }) => (asked.push(d.mode), answer),
      });
    await new FolderStore(make("granted")).write("a.json", {});
    expect(asked).toEqual(["readwrite"]);
    await expect(new FolderStore(make("denied")).write("a.json", {})).rejects.toThrow("저장할 권한이 없습니다");
  });

  it("깨진 파일은 복원 방법을 안내한다", async () => {
    const dir = fakeDir();
    dir.files.set("a.json", "{깨짐");
    await expect(new FolderStore(dir).read("a.json")).rejects.toThrow("이전 버전을 복원");
  });
});

describe("다운로드 저장소", () => {
  it("불러온 JSON 파일만 읽는다", async () => {
    const env = wrapEnvelope(FILES.settings, admin, { school: { name: "A" }, teachers: [], classes: [] });
    const store = await DownloadStore.fromFiles([
      { name: FILES.settings, text: async () => JSON.stringify(env) },
      { name: "메모.txt", text: async () => "무시" },
    ]);
    expect(store.fileNames).toEqual([FILES.settings]);
    expect((await loadSchool(store))?.data.school.name).toBe("A");
  });

  it("폴더째 고르면 맨 위 JSON만 읽고, 빈 폴더에서도 새 학교를 만들 수 있다", async () => {
    const store = await DownloadStore.fromFiles([
      { name: "메모.json", webkitRelativePath: "학교폴더/백업/메모.json", text: async () => "{}" },
    ]);
    expect(store.fileNames).toEqual([]);
    await createSchool(store, admin, { name: "새학교", schoolYear: 2026, semester: 2, maxPeriods: 6 });
    expect((await loadSchool(store))?.data.school.name).toBe("새학교");
  });
});
