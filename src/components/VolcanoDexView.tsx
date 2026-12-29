import { useMemo, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  CANONICAL_MAP_TILES,
  VOLCANO_ISLAND_CATALOG,
} from '../data/volcanoIsland';
import { CATEGORY_META, type CardCategory, type DetectedItem } from '../types';

interface VolcanoDexViewProps {
  detectedItems: DetectedItem[];
  onSelectItem: (item: DetectedItem) => void;
}

export function VolcanoDexView({
  detectedItems,
  onSelectItem,
}: VolcanoDexViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'found' | 'missing'>('all');
  const [categoryFilter, setCategoryFilter] = useState<CardCategory | 'all'>('all');

  const detectedByCode = useMemo(() => {
    const map = new Map<string, DetectedItem>();
    for (const item of detectedItems) {
      if (item.code) {
        map.set(item.code.toUpperCase(), item);
        map.set(item.code.toLowerCase(), item);
        map.set(item.code, item);
      }
    }
    return map;
  }, [detectedItems]);

  const allCatalogEntries = useMemo(() => {
    return Object.values(VOLCANO_ISLAND_CATALOG);
  }, []);

  const foundCount = useMemo(() => {
    return allCatalogEntries.filter((c) => detectedByCode.has(c.code)).length;
  }, [allCatalogEntries, detectedByCode]);

  const filteredEntries = useMemo(() => {
    return allCatalogEntries.filter((entry) => {
      const found = detectedByCode.has(entry.code);
      if (filterMode === 'found' && !found) return false;
      if (filterMode === 'missing' && found) return false;
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      return true;
    });
  }, [allCatalogEntries, detectedByCode, filterMode, categoryFilter]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-[#DFDDD5]">
        <div>
          <h2 className="text-[19px] font-bold text-[#1A1918] font-display">
            火山島 登録カード図鑑
          </h2>
          <p className="text-[13px] text-[#625F58] mt-0.5 font-mono tabular-nums">
            盤面で検出中 {foundCount} / 辞書登録 {allCatalogEntries.length} 種
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#E7E4DC] rounded-lg">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap ${
                filterMode === 'all'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              すべて ({allCatalogEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('found')}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap ${
                filterMode === 'found'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              盤面にあり ({foundCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('missing')}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap ${
                filterMode === 'missing'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              未検出 ({allCatalogEntries.length - foundCount})
            </button>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as CardCategory | 'all')}
            aria-label="カテゴリ絞り込み"
            className="px-2.5 py-1.5 text-[12.5px] bg-white border border-[#D8D4CA] rounded-md text-[#1A1918]"
          >
            <option value="all">全カテゴリ</option>
            {Object.entries(CATEGORY_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Canonical Volcano Island Map Overview */}
      <section className="flex flex-col gap-2.5">
        <div className="text-[12.5px] font-semibold text-[#1E5245]">
          公式マップ接続レイアウト（A〜M）
        </div>
        <div
          className="board-mat-surface rounded-xl border border-[#DFDDD5] p-3 grid gap-2 overflow-x-auto"
          style={{
            gridTemplateColumns: 'repeat(3, minmax(110px, 1fr))',
            gridTemplateRows: 'repeat(6, auto)',
          }}
        >
          {CANONICAL_MAP_TILES.map((code) => {
            const tile = VOLCANO_ISLAND_CATALOG[code];
            const found = detectedByCode.get(code);
            return (
              <button
                key={code}
                type="button"
                disabled={!found}
                onClick={() => found && onSelectItem(found)}
                style={{
                  gridRow: (tile.map_row ?? 0) + 1,
                  gridColumn: (tile.map_col ?? 0) + 1,
                }}
                className={`text-left rounded-lg border p-2 flex items-center gap-2.5 transition-colors ${
                  found
                    ? 'bg-white border-[#1E5245]/60 hover:border-[#1E5245] cursor-pointer'
                    : 'bg-[#E9E6DD]/70 border-dashed border-[#C7C2B5] text-[#8A857A] cursor-default'
                }`}
              >
                <div className="w-12 h-10 rounded bg-[#EAE7DF] overflow-hidden flex items-center justify-center shrink-0">
                  {found?.cropUrl ? (
                    <img
                      src={found.cropUrl}
                      alt={tile.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-mono text-[12px] font-semibold">
                      {code}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] leading-none">
                    <span className="font-mono font-bold text-[#1A1918]">{code}</span>
                    {found && <span className="text-[#1E5245] font-medium">検出済</span>}
                  </div>
                  <div className="text-[12px] font-semibold truncate mt-0.5 text-[#1A1918]">
                    {tile.title}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Card Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
        {filteredEntries.map((entry) => {
          const found = detectedByCode.get(entry.code);
          const meta = CATEGORY_META[entry.category];
          return (
            <button
              key={entry.code}
              type="button"
              disabled={!found}
              onClick={() => found && onSelectItem(found)}
              className={`text-left rounded-lg border overflow-hidden flex flex-col transition-colors ${
                found
                  ? 'bg-white border-[#DFDDD5] hover:border-[#1E5245] cursor-pointer'
                  : 'bg-[#FAF9F6] border-[#E7E4DC] opacity-65 cursor-default'
              }`}
            >
              <div className="aspect-[4/3.6] w-full bg-[#EAE7DF] flex items-center justify-center overflow-hidden p-1">
                {found?.cropUrl ? (
                  <img
                    src={found.cropUrl}
                    alt={entry.title}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1 text-[#8A857A]">
                    <ImageIcon className="w-4 h-4" />
                    <span className="font-mono text-[12px] font-semibold">{entry.code}</span>
                  </div>
                )}
              </div>
              <div className="p-2.5 flex flex-col gap-0.5">
                <div className="flex items-center gap-1.5 text-[11px] leading-none">
                  <span className="font-mono font-bold text-[#1A1918]">{entry.code}</span>
                  <span aria-hidden="true" className="text-[#BDB8AC]">·</span>
                  <span className="truncate font-medium" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                </div>
                <div className="text-[12.5px] font-semibold text-[#1A1918] line-clamp-1 mt-0.5">
                  {entry.title}
                </div>
                <div className="text-[10.5px] text-[#625F58] line-clamp-2 leading-snug">
                  {entry.summary}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
