import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Eye, EyeOff, Plus, MousePointer2 } from 'lucide-react';
import { CATEGORY_META, type DetectedItem } from '../types';

interface SourceOverlayViewProps {
  imageSrc: string;
  items: DetectedItem[];
  selectedId: string | null;
  onSelectItem: (item: DetectedItem) => void;
  onAddManualBox: (box2d: [number, number, number, number]) => void;
}

export function SourceOverlayView({
  imageSrc,
  items,
  selectedId,
  onSelectItem,
  onAddManualBox,
}: SourceOverlayViewProps) {
  const [showBoxes, setShowBoxes] = useState(true);
  const [drawMode, setDrawMode] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [draftBox, setDraftBox] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);

  const toNormalized = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    const x = Math.max(0, Math.min(1000, ((clientX - rect.left) / rect.width) * 1000));
    const y = Math.max(0, Math.min(1000, ((clientY - rect.top) / rect.height) * 1000));
    return { x, y };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawMode) return;
    const pt = toNormalized(e.clientX, e.clientY);
    if (!pt) return;
    setDraftBox({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawMode || !draftBox) return;
    const pt = toNormalized(e.clientX, e.clientY);
    if (!pt) return;
    setDraftBox((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawMode || !draftBox) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const xmin = Math.round(Math.min(draftBox.x0, draftBox.x1));
    const xmax = Math.round(Math.max(draftBox.x0, draftBox.x1));
    const ymin = Math.round(Math.min(draftBox.y0, draftBox.y1));
    const ymax = Math.round(Math.max(draftBox.y0, draftBox.y1));
    setDraftBox(null);

    if (xmax - xmin >= 18 && ymax - ymin >= 18) {
      setDrawMode(false);
      onAddManualBox([ymin, xmin, ymax, xmax]);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DFDDD5]">
        <div>
          <h2 className="text-[18px] font-bold text-[#1A1918]">
            元写真の検出枠
          </h2>
          <p className="text-[13px] text-[#625F58] mt-0.5">
            {drawMode
              ? '写真上をドラッグして、見逃したカードや駒の枠を追加してください。'
              : '枠をクリックすると、切り抜きイラストの傾き調整や文字の精密再読み取りができます。'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] rounded-md hover:bg-[#EAE7DF] transition-colors whitespace-nowrap shrink-0"
          >
            {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showBoxes ? '枠を隠す' : '枠を表示'}
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawMode((v) => !v);
              setShowBoxes(true);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              drawMode
                ? 'bg-[#1E5245] text-white'
                : 'bg-white text-[#1A1918] border border-[#D8D4CA] hover:bg-[#EAE7DF]'
            }`}
          >
            {drawMode ? (
              <>
                <MousePointer2 className="w-3.5 h-3.5" />
                追加モード終了
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                枠を手動追加
              </>
            )}
          </button>
        </div>
      </div>

      {/* Photo Stage */}
      <div className="bg-[#1E1D1B] rounded-xl p-2 sm:p-4 overflow-auto flex justify-center">
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`relative inline-block max-w-full select-none ${
            drawMode ? 'cursor-crosshair' : ''
          }`}
        >
          <img
            src={imageSrc}
            alt="解析元の盤面写真"
            draggable={false}
            referrerPolicy="no-referrer"
            className="block max-w-full max-h-[75vh] w-auto h-auto rounded"
          />

          {showBoxes &&
            items.map((item) => {
              const [ymin, xmin, ymax, xmax] = item.box_2d;
              const meta = CATEGORY_META[item.category];
              const isSelected = selectedId === item.id;
              const isHovered = hoveredId === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={drawMode}
                  onMouseEnter={() => setHoveredId(item.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectItem(item);
                  }}
                  style={{
                    top: `${ymin / 10}%`,
                    left: `${xmin / 10}%`,
                    width: `${(xmax - xmin) / 10}%`,
                    height: `${(ymax - ymin) / 10}%`,
                    borderColor: isSelected ? '#FFFFFF' : meta.color,
                    backgroundColor:
                      isSelected || isHovered ? `${meta.color}40` : `${meta.color}18`,
                  }}
                  className={`absolute border-2 rounded-sm transition-colors ${
                    drawMode ? 'pointer-events-none' : 'cursor-pointer'
                  } ${isSelected ? 'ring-2 ring-[#1E5245] z-20' : isHovered ? 'z-20' : 'z-10'}`}
                >
                  <span
                    style={{ backgroundColor: meta.color }}
                    className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-medium text-white rounded-sm whitespace-nowrap shadow-sm max-w-[160px] truncate leading-none"
                  >
                    {[item.code, item.title].filter(Boolean).join(' ')}
                  </span>
                </button>
              );
            })}

          {draftBox && (
            <div
              style={{
                top: `${Math.min(draftBox.y0, draftBox.y1) / 10}%`,
                left: `${Math.min(draftBox.x0, draftBox.x1) / 10}%`,
                width: `${Math.abs(draftBox.x1 - draftBox.x0) / 10}%`,
                height: `${Math.abs(draftBox.y1 - draftBox.y0) / 10}%`,
              }}
              className="absolute border-2 border-dashed border-white bg-[#1E5245]/30 pointer-events-none z-30"
            />
          )}
        </div>
      </div>

      {/* Category legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[#625F58]">
        {Object.entries(CATEGORY_META).map(([key, meta]) => {
          const count = items.filter((i) => i.category === key).length;
          if (!count) return null;
          return (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ backgroundColor: meta.color }}
              />
              <span>{meta.label}</span>
              <span className="font-mono tabular-nums text-[#8A857A]">{count}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
