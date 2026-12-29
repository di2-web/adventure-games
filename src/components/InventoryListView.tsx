import { useMemo, useState } from 'react';
import { Search, Copy, Check, Download, Image as ImageIcon } from 'lucide-react';
import {
  CATEGORY_META,
  ZONE_LABELS,
  type BoardAnalysis,
  type CardCategory,
  type DetectedItem,
} from '../types';
import { buildCsvExport, buildMarkdownExport } from '../utils/cropper';

interface InventoryListViewProps {
  analysis: BoardAnalysis;
  onSelectItem: (item: DetectedItem) => void;
}

export function InventoryListView({ analysis, onSelectItem }: InventoryListViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CardCategory | 'all'>('all');
  const [copied, setCopied] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return analysis.items.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.text.toLowerCase().includes(q) ||
        item.markers.join(' ').toLowerCase().includes(q) ||
        (item.memo || '').toLowerCase().includes(q)
      );
    });
  }, [analysis.items, query, category]);

  const handleCopyMd = async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdownExport(analysis));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleDownloadCsv = () => {
    const csv = '\uFEFF' + buildCsvExport(analysis);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${analysis.boardTitle || 'board-scan'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DFDDD5]">
        <div>
          <h2 className="text-[18px] font-bold text-[#1A1918]">
            カード・テキスト一覧
          </h2>
          <p className="text-[13px] text-[#625F58] mt-0.5 font-mono tabular-nums">
            表示 {filtered.length} / 全 {analysis.items.length} 件
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyMd}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium bg-white border border-[#D8D4CA] rounded-md hover:bg-[#EAE7DF] transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#1E5245]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'コピー済み' : 'Markdownコピー'}
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium bg-white border border-[#D8D4CA] rounded-md hover:bg-[#EAE7DF] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV保存
          </button>
        </div>
      </div>

      {/* Search & Category select */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8A857A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="コード・タイトル・本文・駒名で検索..."
            className="w-full pl-9 pr-3 py-2 text-[13px] bg-white border border-[#D8D4CA] rounded-md text-[#1A1918]"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as CardCategory | 'all')}
          className="px-3 py-2 text-[13px] bg-white border border-[#D8D4CA] rounded-md text-[#1A1918] sm:w-[180px]"
        >
          <option value="all">すべてのカテゴリ</option>
          {Object.entries(CATEGORY_META).map(([key, meta]) => (
            <option key={key} value={key}>
              {meta.label}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-[#DFDDD5] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DFDDD5] bg-[#FAF9F6] text-[12px] font-medium text-[#625F58]">
                <th className="py-2.5 px-3 w-[68px]">画像</th>
                <th className="py-2.5 px-3 w-[74px]">コード</th>
                <th className="py-2.5 px-3 min-w-[160px]">タイトル</th>
                <th className="py-2.5 px-3 w-[108px]">カテゴリ</th>
                <th className="py-2.5 px-3 w-[84px]">元位置</th>
                <th className="py-2.5 px-3 min-w-[240px]">本文・メモ</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[13px] text-[#625F58]">
                    一致するカードが見つかりませんでした。
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const meta = CATEGORY_META[item.category];
                  return (
                    <tr
                      key={item.id}
                      onClick={() => onSelectItem(item)}
                      className="border-b border-[#ECE9E1] last:border-b-0 hover:bg-[#F7F5EF] cursor-pointer transition-colors"
                    >
                      <td className="py-2 px-3">
                        <div className="w-12 h-12 rounded bg-[#EAE7DF] flex items-center justify-center overflow-hidden">
                          {item.cropUrl ? (
                            <img
                              src={item.cropUrl}
                              alt={item.title}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-[#8A857A]" />
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[12.5px] font-semibold text-[#1A1918]">
                        {item.code || '—'}
                      </td>
                      <td className="py-2 px-3 text-[13px] font-semibold text-[#1A1918]">
                        {item.title}
                        {item.count > 1 && (
                          <span className="ml-1.5 text-[11.5px] font-mono text-[#625F58]">
                            ×{item.count}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-[12px] font-medium" style={{ color: meta.color }}>
                        {meta.label}
                      </td>
                      <td className="py-2 px-3 text-[12px] text-[#625F58] whitespace-nowrap">
                        {ZONE_LABELS[item.zone]}
                      </td>
                      <td className="py-2 px-3 text-[12px] text-[#4C4943] leading-relaxed">
                        <div className="line-clamp-2">{item.text || '—'}</div>
                        {item.markers.length > 0 && (
                          <div className="text-[11px] text-[#1E5245] mt-0.5">
                            駒: {item.markers.join('・')}
                          </div>
                        )}
                        {item.memo && (
                          <div className="text-[11px] text-[#625F58] mt-0.5">
                            メモ: {item.memo}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
