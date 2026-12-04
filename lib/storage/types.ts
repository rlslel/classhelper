/**
 * 데이터 저장소. 계산 로직은 이 인터페이스만 알고, 실제로 어디에 저장하는지는 모른다.
 * - folder: 학교 데이터 폴더 (크롬·엣지·웨일)
 * - download: 파일 불러오기 + 다운로드 (그 밖의 브라우저)
 * - memory: 체험 모드 (새로고침하면 사라짐)
 */
export interface DataStore {
  readonly kind: "folder" | "download" | "memory";
  /** 화면에 보여줄 저장 위치 이름 */
  readonly label: string;
  /** 파일이 없으면 null */
  read(fileName: string): Promise<unknown | null>;
  write(fileName: string, value: unknown): Promise<void>;
}
