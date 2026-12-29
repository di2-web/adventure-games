import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Grid3X3,
  LayoutGrid,
  Move,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  Copy,
  Check,
} from 'lucide-react';
import {
  CATEGORY_META,
  ZONE_LABELS,
  type BoardAnalysis,
  type BoardLayoutMode,
  type BoardZone,
  type CardCategory,
  type CardDisplayMode,
  type DetectedItem,
} from '../types';
import { BoardCard } from './BoardCard';
import { buildMarkdownExport, exportBoardAsPng } from '../utils/cropper';

interface OrganizedBoardViewProps {
  analysis: BoardAnalysis;
  selectedId: string | null;
  layoutMode: BoardLayoutMode;
  displayMode: CardDisplayMode;
  onLayoutModeChange: (mode: BoardLayoutMode) => void;
  onDisplayModeChange: (mode: CardDisplayMode) => void;
  onSelectItem: (item: DetectedItem) => void;
  onUpdateItemPos: (id: string, pos: { x: number; y: number }) => void;
  onResetPositions: () => void;
  imageWidth: number;
  imageHeight: number;
}

const CATEGORY_ORDER: CardCategory[] = [
  'location_map',
  'sub_location',
  'character',
  'item',
  'clue',
  'task',
  'status',
  'deck',
  'token_cluster',
];

const SURROUNDING_ZONES: BoardZone[] = [
  'top_left',
  'top',
  'top_right',
  'left',
  'right',
  'bottom_left',
  'bottom',
  'bottom_right',
];

function ZoneCluster({
  zone,
  items,
  displayMode,
  selectedId,
  onSelectItem,
  horizontal = false,
}: {
  zone: BoardZone;
  items: DetectedItem[];
  displayMode: CardDisplayMode;
  selectedId: string | null;
  onSelectItem: (item: DetectedItem) => void;
  horizontal?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5 min-w-0">
      <div className="flex items-center gap-2 text-[12px] text-[#625F58] px-0.5">
        <span className="font-semibold text-[#3C3934]">{ZONE_LABELS[zone]}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">{items.length}件</span>
      </div>
      <div
        className={
          horizontal
            ? 'flex flex-wrap gap-2.5'
            : 'grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-2 gap-2.5'
        }
      >
        {items.map((item) => (
          <BoardCard
            key={item.id}
            item={item}
            displayMode={displayMode}
            compact
            selected={selectedId === item.id}
            onSelect={onSelectItem}
          />
        ))}
      </div>
    </div>
  );
}

export function OrganizedBoardView({
  analysis,
  selectedId,
  layoutMode,
  displayMode,
  onLayoutModeChange,
  onDisplayModeChange,
  onSelectItem,
  onUpdateItemPos,
  onResetPositions,
  imageWidth,
  imageHeight,
}: OrganizedBoardViewProps) {
  const [zoom, setZoom] = useState(1);
  const [categoryFilter, setCategoryFilter] = useState<CardCategory | 'all'>('all');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragging, setDragging] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const exactCanvasRef = useRef<HTMLDivElement>(null);

  const filteredItems = useMemo(() => {
    if (categoryFilter === 'all') return analysis.items;
    return analysis.items.filter((i) => i.category === categoryFilter);
  }, [analysis.items, categoryFilter]);

  const { mapTiles, mapBounds, zoneBuckets } = useMemo(() => {
    const tiles = filteredItems.filter(
      (i) => i.category === 'location_map' && i.map_row >= 0 && i.map_col >= 0,
    );
    const others = filteredItems.filter(
      (i) => !(i.category === 'location_map' && i.map_row >= 0 && i.map_col >= 0),
    );

    let minR = 0;
    let maxR = 0;
    let minC = 0;
    let maxC = 0;
    if (tiles.length > 0) {
      minR = Math.min(...tiles.map((t) => t.map_row));
      maxR = Math.max(...tiles.map((t) => t.map_row));
      minC = Math.min(...tiles.map((t) => t.map_col));
      maxC = Math.max(...tiles.map((t) => t.map_col));
    }

    const buckets: Record<BoardZone, DetectedItem[]> = {
      map_center: [],
      top_left: [],
      top: [],
      top_right: [],
      left: [],
      right: [],
      bottom_left: [],
      bottom: [],
      bottom_right: [],
    };

    for (const item of others) {
      const z = buckets[item.zone] ? item.zone : 'bottom';
      buckets[z].push(item);
    }

    return {
      mapTiles: tiles,
      mapBounds: {
        minR,
        minC,
        rows: tiles.length > 0 ? maxR - minR + 1 : 0,
        cols: tiles.length > 0 ? maxC - minC + 1 : 0,
      },
      zoneBuckets: buckets,
    };
  }, [filteredItems]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<CardCategory, DetectedItem[]>();
    for (const cat of CATEGORY_ORDER) {
      const list = filteredItems.filter((i) => i.category === cat);
      if (list.length > 0) map.set(cat, list);
    }
    return map;
  }, [filteredItems]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<CardCategory, number>();
    for (const item of analysis.items) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    return counts;
  }, [analysis.items]);

  const exactAspect = useMemo(() => {
    if (!imageWidth || !imageHeight) return 4 / 3;
    const ratio = imageWidth / imageHeight;
    return Math.max(0.75, Math.min(1.85, ratio));
  }, [imageWidth, imageHeight]);

  const getItemExactCoords = (item: DetectedItem) => {
    if (item.customPos) {
      return item.customPos;
    }
    const [ymin, xmin, ymax, xmax] = item.box_2d;
    const cx = (xmin + xmax) / 20; // 0..100
    const cy = (ymin + ymax) / 20; // 0..100
    return {
      x: Math.max(5, Math.min(95, cx)),
      y: Math.max(6, Math.min(94, cy)),
    };
  };

  const handleExactPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    item: DetectedItem,
  ) => {
    e.stopPropagation();
    const coords = getItemExactCoords(item);
    setDragging({
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: coords.x,
      origY: coords.y,
      moved: false,
    });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleExactPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || !exactCanvasRef.current) return;
    const rect = exactCanvasRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = ((e.clientX - dragging.startX) / rect.width) * 100;
    const dy = ((e.clientY - dragging.startY) / rect.height) * 100;
    const moved = dragging.moved || Math.abs(e.clientX - dragging.startX) > 4 || Math.abs(e.clientY - dragging.startY) > 4;
    if (moved) {
      setDragging((prev) => (prev ? { ...prev, moved: true } : null));
      onUpdateItemPos(dragging.id, {
        x: Math.max(4, Math.min(96, dragging.origX + dx)),
        y: Math.max(5, Math.min(95, dragging.origY + dy)),
      });
    }
  };

  const handleExactPointerUp = (
    e: ReactPointerEvent<HTMLDivElement>,
    item: DetectedItem,
  ) => {
    if (!dragging) return;
    const wasMoved = dragging.moved;
    setDragging(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!wasMoved) {
      onSelectItem(item);
    }
  };

  const handleCopyMarkdown = async () => {
    try {
      const md = buildMarkdownExport(analysis);
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleExportPng = async () => {
    setExporting(true);
    try {
      const dataUrl = await exportBoardAsPng(analysis);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${analysis.boardTitle || 'board-scan'}.png`;
      a.click();
    } finally {
      setExporting(false);
    }
  };

  const hasCustomPositions = analysis.items.some((i) => Boolean(i.customPos));

  return (
    <div className="flex flex-col gap-4">
      {/* Board Summary + Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#DFDDD5]">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-[20px] font-bold tracking-tight text-[#1A1918] font-display">
              {analysis.boardTitle}
            </h2>
            <span className="text-[12.5px] text-[#625F58] font-mono tabular-nums">
              {analysis.items.length}件検出
              {typeof analysis.elapsedMs === 'number'
                ? ` · ${(analysis.elapsedMs / 1000).toFixed(2)}秒`
                : ''}
            </span>
          </div>
          {analysis.boardSummary && (
            <p className="text-[13px] text-[#625F58] mt-0.5 line-clamp-2">
              {analysis.boardSummary}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] rounded-md hover:bg-[#EAE7DF] transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#1E5245]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'コピー済み' : 'テキストコピー'}
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] rounded-md hover:bg-[#EAE7DF] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? '作成中...' : 'PNG書き出し'}
          </button>
        </div>
      </div>

      {/* Mode Switchers & Category Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Layout mode segmented control */}
          <div className="inline-flex items-center p-1 bg-[#E7E4DC] rounded-lg">
            <button
              type="button"
              onClick={() => onLayoutModeChange('spatial')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'spatial'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              配置のまま整理
            </button>
            <button
              type="button"
              onClick={() => onLayoutModeChange('exact')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'exact'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              位置を忠実再現
            </button>
            <button
              type="button"
              onClick={() => onLayoutModeChange('grouped')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'grouped'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              カテゴリ別
            </button>
          </div>

          {/* Display mode segmented control */}
          <div className="inline-flex items-center p-1 bg-[#E7E4DC] rounded-lg">
            <button
              type="button"
              onClick={() => onDisplayModeChange('both')}
              className={`px-2.5 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                displayMode === 'both'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              イラスト＋文字
            </button>
            <button
              type="button"
              onClick={() => onDisplayModeChange('image')}
              className={`px-2.5 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                displayMode === 'image'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              イラスト重視
            </button>
            <button
              type="button"
              onClick={() => onDisplayModeChange('text')}
              className={`px-2.5 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                displayMode === 'text'
                  ? 'bg-white text-[#1A1918] shadow-sm'
                  : 'text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              テキスト重視
            </button>
          </div>

          {layoutMode !== 'grouped' && (
            <div className="inline-flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                aria-label="縮小"
                className="p-1.5 text-[#625F58] hover:text-[#1A1918] hover:bg-[#E7E4DC] rounded-md transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-[12px] font-mono tabular-nums text-[#625F58] w-10 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
                aria-label="拡大"
                className="p-1.5 text-[#625F58] hover:text-[#1A1918] hover:bg-[#E7E4DC] rounded-md transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              {layoutMode === 'exact' && hasCustomPositions && (
                <button
                  type="button"
                  onClick={onResetPositions}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] text-[#625F58] hover:text-[#1A1918] hover:bg-[#E7E4DC] rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  位置を戻す
                </button>
              )}
            </div>
          )}
        </div>

        {/* Interactive Category Filter Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 xl:pb-0">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'all'
                ? 'bg-[#1E5245] text-white'
                : 'text-[#625F58] hover:bg-[#E7E4DC] hover:text-[#1A1918]'
            }`}
          >
            すべて ({analysis.items.length})
          </button>
          {CATEGORY_ORDER.filter((cat) => (categoryCounts.get(cat) || 0) > 0).map((cat) => {
            const count = categoryCounts.get(cat) || 0;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1E5245] text-white'
                    : 'text-[#625F58] hover:bg-[#E7E4DC] hover:text-[#1A1918]'
                }`}
              >
                {CATEGORY_META[cat].label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty filter guard */}
      {filteredItems.length === 0 ? (
        <div className="board-mat-surface rounded-xl border border-[#DFDDD5] p-12 text-center text-[#625F58] text-[14px]">
          選択したカテゴリのカードはありません。
        </div>
      ) : layoutMode === 'spatial' ? (
        /* Mode 1: Spatial Preserved Organized Table */
        <div className="board-mat-surface rounded-xl border border-[#DFDDD5] overflow-auto p-4 sm:p-6">
          <div
            className="flex flex-col gap-6 origin-top-left transition-transform duration-150"
            style={{
              transform: zoom !== 1 ? `scale(${zoom})` : undefined,
              width: zoom > 1 ? `${100 / zoom}%` : '100%',
            }}
          >
            {/* Top Row: Top-Left / Top / Top-Right */}
            {(zoneBuckets.top_left.length > 0 ||
              zoneBuckets.top.length > 0 ||
              zoneBuckets.top_right.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr_1fr] gap-5 items-start">
                <ZoneCluster
                  zone="top_left"
                  items={zoneBuckets.top_left}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                  horizontal
                />
                <ZoneCluster
                  zone="top"
                  items={zoneBuckets.top}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                  horizontal
                />
                <ZoneCluster
                  zone="top_right"
                  items={zoneBuckets.top_right}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                  horizontal
                />
              </div>
            )}

            {/* Middle Row: Left / Connected Map Grid / Right */}
            <div
              className={`grid grid-cols-1 gap-5 items-start ${
                zoneBuckets.left.length > 0 && zoneBuckets.right.length > 0
                  ? 'xl:grid-cols-[290px_minmax(0,1fr)_290px]'
                  : zoneBuckets.left.length > 0
                    ? 'xl:grid-cols-[290px_minmax(0,1fr)]'
                    : zoneBuckets.right.length > 0
                      ? 'xl:grid-cols-[minmax(0,1fr)_290px]'
                      : 'xl:grid-cols-1'
              }`}
            >
              {zoneBuckets.left.length > 0 && (
                <ZoneCluster
                  zone="left"
                  items={zoneBuckets.left}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                />
              )}

              {/* Center Connected Map */}
              {(mapTiles.length > 0 || zoneBuckets.map_center.length > 0) && (
                <div className="flex flex-col gap-3 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[12px] text-[#625F58] px-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#1E5245]">中央マップ（接続配置を再現）</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {mapTiles.length + zoneBuckets.map_center.length}枚
                      </span>
                    </div>
                  </div>

                  {mapTiles.length > 0 && (
                    <div
                      className="grid gap-1.5 p-2.5 bg-[#E4E1D7]/70 rounded-lg border border-[#D4D0C5]"
                      style={{
                        gridTemplateColumns: `repeat(${Math.max(1, mapBounds.cols)}, minmax(120px, 1fr))`,
                        gridTemplateRows: `repeat(${Math.max(1, mapBounds.rows)}, auto)`,
                      }}
                    >
                      {mapTiles.map((tile) => (
                        <div
                          key={tile.id}
                          style={{
                            gridRow: tile.map_row - mapBounds.minR + 1,
                            gridColumn: tile.map_col - mapBounds.minC + 1,
                          }}
                          className="min-w-0"
                        >
                          <BoardCard
                            item={tile}
                            displayMode={displayMode}
                            isMapTile
                            selected={selectedId === tile.id}
                            onSelect={onSelectItem}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {zoneBuckets.map_center.length > 0 && (
                    <div className="flex flex-wrap gap-2.5 pt-1">
                      {zoneBuckets.map_center.map((item) => (
                        <BoardCard
                          key={item.id}
                          item={item}
                          displayMode={displayMode}
                          compact
                          selected={selectedId === item.id}
                          onSelect={onSelectItem}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {zoneBuckets.right.length > 0 && (
                <ZoneCluster
                  zone="right"
                  items={zoneBuckets.right}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                />
              )}
            </div>

            {/* Bottom Row: Bottom-Left / Bottom / Bottom-Right */}
            {(zoneBuckets.bottom_left.length > 0 ||
              zoneBuckets.bottom.length > 0 ||
              zoneBuckets.bottom_right.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr_1fr] gap-5 items-start pt-2 border-t border-[#DCD8CD]/70">
                <ZoneCluster
                  zone="bottom_left"
                  items={zoneBuckets.bottom_left}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                  horizontal
                />
                <ZoneCluster
                  zone="bottom"
                  items={zoneBuckets.bottom}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                  horizontal
                />
                <ZoneCluster
                  zone="bottom_right"
                  items={zoneBuckets.bottom_right}
                  displayMode={displayMode}
                  selectedId={selectedId}
                  onSelectItem={onSelectItem}
                  horizontal
                />
              </div>
            )}

            {/* If no map tiles and all zones empty (safety fallback) */}
            {mapTiles.length === 0 &&
              zoneBuckets.map_center.length === 0 &&
              SURROUNDING_ZONES.every((z) => zoneBuckets[z].length === 0) && (
                <div className="text-center text-[#625F58] py-8">
                  検出されたカードを表示できませんでした。
                </div>
              )}
          </div>
        </div>
      ) : layoutMode === 'exact' ? (
        /* Mode 2: Exact Coordinate Tabletop Canvas (draggable) */
        <div className="board-mat-surface rounded-xl border border-[#DFDDD5] overflow-auto p-3 sm:p-5">
          <div className="text-[12px] text-[#625F58] mb-2.5 flex items-center justify-between gap-2">
            <span>元写真と同じ相対位置に正立させたカードを展開中（ドラッグで微調整・クリックで詳細）</span>
          </div>
          <div
            ref={exactCanvasRef}
            className="relative w-full min-w-[780px] bg-[#E8E5DC]/50 rounded-lg border border-dashed border-[#C7C2B5] overflow-hidden select-none"
            style={{
              aspectRatio: `${exactAspect}`,
              minHeight: '560px',
              transform: zoom !== 1 ? `scale(${zoom})` : undefined,
              transformOrigin: 'top left',
            }}
          >
            {filteredItems.map((item) => {
              const pos = getItemExactCoords(item);
              const isMap = item.category === 'location_map';
              const isDragging = dragging?.id === item.id;
              return (
                <div
                  key={item.id}
                  onPointerDown={(e) => handleExactPointerDown(e, item)}
                  onPointerMove={handleExactPointerMove}
                  onPointerUp={(e) => handleExactPointerUp(e, item)}
                  style={{
                    left: `${pos.x}%`,
                    top: `${pos.y}%`,
                    transform: 'translate(-50%, -50%)',
                    zIndex: isDragging ? 40 : selectedId === item.id ? 30 : isMap ? 10 : 20,
                    width: isMap ? 'clamp(112px, 12vw, 175px)' : 'clamp(82px, 8.6vw, 126px)',
                  }}
                  className="absolute cursor-grab active:cursor-grabbing"
                >
                  <div className="pointer-events-none">
                    <BoardCard
                      item={item}
                      displayMode={displayMode}
                      isMapTile={isMap}
                      compact={!isMap}
                      selected={selectedId === item.id}
                      onSelect={() => {}}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Mode 3: Grouped by Category Grid */
        <div className="flex flex-col gap-7">
          {Array.from(groupedByCategory.entries()).map(([cat, list]) => {
            const meta = CATEGORY_META[cat];
            const isMap = cat === 'location_map';
            return (
              <section key={cat} className="flex flex-col gap-3">
                <div className="flex items-baseline gap-2.5 pb-1.5 border-b border-[#DFDDD5]">
                  <h3
                    className="text-[15px] font-bold"
                    style={{ color: meta.color }}
                  >
                    {meta.label}
                  </h3>
                  <span className="text-[12px] font-mono tabular-nums text-[#625F58]">
                    {list.length}枚
                  </span>
                </div>
                <div
                  className={
                    isMap
                      ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3'
                      : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3'
                  }
                >
                  {list.map((item) => (
                    <BoardCard
                      key={item.id}
                      item={item}
                      displayMode={displayMode}
                      isMapTile={isMap}
                      selected={selectedId === item.id}
                      onSelect={onSelectItem}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
