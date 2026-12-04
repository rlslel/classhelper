"use client";

// 교육청 + 학교 이름으로 나이스에서 학교 찾기 (회원가입 때 학교 고르기처럼)
import { useState } from "react";
import { OFFICES, searchSchools, type SchoolHit } from "@/lib/neis";

export function SchoolSearch({
  selected,
  onSelect,
  apiKey,
}: {
  selected: SchoolHit | null;
  onSelect: (hit: SchoolHit | null) => void;
  apiKey?: string;
}) {
  const [office, setOffice] = useState("I10");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SchoolHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    setSearching(true);
    setError(null);
    try {
      setHits(await searchSchools(office, query, apiKey));
    } catch (e) {
      setError(e instanceof Error ? e.message : "검색하지 못했습니다.");
      setHits(null);
    } finally {
      setSearching(false);
    }
  }

  if (selected) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-green-50 p-3 text-sm">
        <span>
          ✅ <b>{selected.name}</b> <span className="text-gray-600">({selected.officeName} · {selected.address})</span>
        </span>
        <button type="button" onClick={() => onSelect(null)} className="text-gray-500 underline">
          다시 고르기
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-2">
        <select value={office} onChange={(e) => setOffice(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-2">
          {OFFICES.map((o) => (
            <option key={o.code} value={o.code}>
              {o.name}
            </option>
          ))}
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              search();
            }
          }}
          placeholder="학교 이름 (예: 한빛초)"
          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2"
        />
        <button
          type="button"
          onClick={search}
          disabled={searching || !query.trim()}
          className="rounded-lg bg-gray-800 px-4 py-2 font-medium text-white disabled:opacity-50"
        >
          {searching ? "찾는 중…" : "학교 찾기"}
        </button>
      </div>
      {error && <p className="text-red-600">{error}</p>}
      {hits && hits.length === 0 && <p className="text-gray-600">찾는 학교가 없습니다. 이름을 줄여서 다시 찾아보세요. (예: &lsquo;한빛&rsquo;)</p>}
      {hits && hits.length > 0 && (
        <ul className="divide-y rounded-lg border border-gray-200">
          {hits.map((h) => (
            <li key={h.schoolCode}>
              <button type="button" onClick={() => onSelect(h)} className="w-full px-3 py-2 text-left hover:bg-blue-50">
                <b>{h.name}</b> <span className="text-xs text-gray-500">{h.address}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-gray-500">
        나이스 교육정보 개방 포털에서 공개된 학교 정보를 찾습니다. 학교 이름(검색어)만 보내고, 학교 업무 데이터는 보내지 않습니다.
      </p>
    </div>
  );
}
