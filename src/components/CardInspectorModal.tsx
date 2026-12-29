import { useEffect, useState } from 'react';
import {
  X,
  RotateCcw,
  RotateCw,
  ScanText,
  Trash2,
  Loader2,
  Check,
} from 'lucide-react';
import {
  CATEGORY_META,
  ZONE_LABELS,
  type BoardZone,
  type CardCategory,
  type DetectedItem,
} from '../types';
import { cropCardFromImage, loadImage } from '../utils/cropper';

interface CardInspectorModalProps {
  item: DetectedItem;
  sourceImageSrc: string;
  onClose: () => void;
  onSave: (updated: DetectedItem) => void;
  onDelete: (id: string) => void;
}

export function CardInspectorModal({
  item,
  sourceImageSrc,
  onClose,
  onSave,
  onDelete,
}: CardInspectorModalProps) {
  const [draft, setDraft] = useState<DetectedItem>(item);
  const [padding, setPadding] = useState(0.04);
  const [markersText, setMarkersText] = useState(item.markers.join('、'));
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState('');
  const [refineDone, setRefineDone] = useState(false);
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    setDraft(item);
    setMarkersText(item.markers.join('、'));
    setRefineError('');
    setRefineDone(false);
  }, [item]);

  useEffect(() => {
    let active = true;
    loadImage(sourceImageSrc)
      .then((img) => {
        if (active) setSourceImg(img);
      })
      .catch(() => {
        // Ignore load error
      });
    return () => {
      active = false;
    };
  }, [sourceImageSrc]);

  useEffect(() => {
    if (!sourceImg) return;
    const nextCrop = cropCardFromImage(
      sourceImg,
      draft.box_2d,
      draft.rotation_deg,
      padding,
      true,
      640,
    );
    setDraft((prev) => (prev.cropUrl === nextCrop ? prev : { ...prev, cropUrl: nextCrop }));
  }, [sourceImg, draft.box_2d, draft.rotation_deg, padding]);

  const adjustRotation = (delta: number) => {
    setDraft((prev) => {
      let next = prev.rotation_deg + delta;
      while (next > 180) next -= 360;
      while (next < -180) next += 360;
      return { ...prev, rotation_deg: next };
    });
  };

  const handleRefineOcr = async () => {
    if (!draft.cropUrl || refining) return;
    setRefining(true);
    setRefineError('');
    setRefineDone(false);
    try {
      const res = await fetch('/api/refine-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: draft.cropUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || '文字の再読み取りに失敗しました。');
      }
      setDraft((prev) => ({
        ...prev,
        code: data.code || prev.code,
        title: data.title || prev.title,
        category: data.category || prev.category,
        text: data.text ?? prev.text,
        markers: Array.isArray(data.markers) && data.markers.length > 0 ? data.markers : prev.markers,
      }));
      if (Array.isArray(data.markers) && data.markers.length > 0) {
        setMarkersText(data.markers.join('、'));
      }
      setRefineDone(true);
    } catch (err) {
      setRefineError(err instanceof Error ? err.message : '読み取りエラーが発生しました。');
    } finally {
      setRefining(false);
    }
  };

  const handleCommit = () => {
    const parsedMarkers = markersText
      .split(/[、,・/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    onSave({
      ...draft,
      markers: parsedMarkers,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1A1918]/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl border border-[#DFDDD5] shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#DFDDD5]">
          <div className="flex items-baseline gap-2 min-w-0">
            <h3 className="text-[16px] font-bold text-[#1A1918] truncate">
              {draft.code ? `[${draft.code}] ` : ''}
              {draft.title}
            </h3>
            <span className="text-[12px] text-[#625F58] shrink-0">
              {CATEGORY_META[draft.category]?.label}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1.5 text-[#625F58] hover:text-[#1A1918] hover:bg-[#EAE7DF] rounded-md transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[290px_1fr] gap-6">
          {/* Left: Actual Cropped Illustration + Straighten Controls */}
          <div className="flex flex-col gap-3">
            <div className="bg-[#EAE7DF] rounded-lg border border-[#D8D4CA] aspect-[4/4.3] flex items-center justify-center overflow-hidden p-2">
              {draft.cropUrl ? (
                <img
                  src={draft.cropUrl}
                  alt={draft.title}
                  className="max-w-full max-h-full object-contain rounded-sm shadow-sm"
                />
              ) : (
                <span className="text-[12px] text-[#625F58]">切り抜き準備中...</span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => adjustRotation(-90)}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[12px] font-medium bg-[#F4F3EF] border border-[#D8D4CA] rounded-md hover:bg-[#E7E4DC] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                左90°
              </button>
              <button
                type="button"
                onClick={() => adjustRotation(90)}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[12px] font-medium bg-[#F4F3EF] border border-[#D8D4CA] rounded-md hover:bg-[#E7E4DC] transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5" />
                右90°
              </button>
            </div>

            <div className="flex flex-col gap-1.5 text-[12px]">
              <label className="flex items-center justify-between text-[#625F58]">
                <span>傾き補正</span>
                <span className="font-mono tabular-nums text-[#1A1918]">
                  {draft.rotation_deg}°
                </span>
              </label>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={draft.rotation_deg}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, rotation_deg: Number(e.target.value) }))
                }
                className="accent-[#1E5245] w-full"
              />
            </div>

            <div className="flex flex-col gap-1.5 text-[12px]">
              <label className="flex items-center justify-between text-[#625F58]">
                <span>切り抜き余白</span>
                <span className="font-mono tabular-nums text-[#1A1918]">
                  {Math.round(padding * 100)}%
                </span>
              </label>
              <input
                type="range"
                min={0}
                max={0.18}
                step={0.01}
                value={padding}
                onChange={(e) => setPadding(Number(e.target.value))}
                className="accent-[#1E5245] w-full"
              />
            </div>

            <button
              type="button"
              onClick={handleRefineOcr}
              disabled={refining || !draft.cropUrl}
              className="mt-1 inline-flex items-center justify-center gap-1.5 w-full py-2 px-3 text-[12.5px] font-medium text-white bg-[#1E5245] rounded-md hover:bg-[#174036] transition-colors disabled:opacity-60"
            >
              {refining ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  読み取り中...
                </>
              ) : refineDone ? (
                <>
                  <Check className="w-4 h-4" />
                  文字を再読み取り済み
                </>
              ) : (
                <>
                  <ScanText className="w-4 h-4" />
                  切り抜きから文字を精密OCR
                </>
              )}
            </button>

            {refineError && (
              <p className="text-[12px] text-[#9A3F32] leading-snug">{refineError}</p>
            )}
          </div>

          {/* Right: Editable Fields */}
          <div className="flex flex-col gap-3.5">
            <div className="grid grid-cols-[100px_1fr] gap-3">
              <label className="flex flex-col gap-1 text-[12px]">
                <span className="font-medium text-[#625F58]">コード/番号</span>
                <input
                  type="text"
                  value={draft.code}
                  onChange={(e) => setDraft((prev) => ({ ...prev, code: e.target.value }))}
                  placeholder="例: 51, A"
                  className="px-2.5 py-1.5 text-[13px] font-mono bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px]">
                <span className="font-medium text-[#625F58]">タイトル</span>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                  className="px-2.5 py-1.5 text-[13px] bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-[12px]">
                <span className="font-medium text-[#625F58]">カテゴリ</span>
                <select
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      category: e.target.value as CardCategory,
                    }))
                  }
                  className="px-2.5 py-1.5 text-[13px] bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                >
                  {Object.entries(CATEGORY_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[12px]">
                <span className="font-medium text-[#625F58]">配置ゾーン</span>
                <select
                  value={draft.zone}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      zone: e.target.value as BoardZone,
                    }))
                  }
                  className="px-2.5 py-1.5 text-[13px] bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                >
                  {Object.entries(ZONE_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {draft.category === 'location_map' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-[12px]">
                  <span className="font-medium text-[#625F58]">マップ行 (上=0)</span>
                  <input
                    type="number"
                    min={-1}
                    max={12}
                    value={draft.map_row}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, map_row: Number(e.target.value) }))
                    }
                    className="px-2.5 py-1.5 text-[13px] font-mono tabular-nums bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[12px]">
                  <span className="font-medium text-[#625F58]">マップ列 (左=0)</span>
                  <input
                    type="number"
                    min={-1}
                    max={12}
                    value={draft.map_col}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, map_col: Number(e.target.value) }))
                    }
                    className="px-2.5 py-1.5 text-[13px] font-mono tabular-nums bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                  />
                </label>
              </div>
            )}

            <label className="flex flex-col gap-1 text-[12px]">
              <span className="font-medium text-[#625F58]">カード本文・番号</span>
              <textarea
                rows={4}
                value={draft.text}
                onChange={(e) => setDraft((prev) => ({ ...prev, text: e.target.value }))}
                placeholder="カードに書かれたテキストや場所番号..."
                className="px-2.5 py-2 text-[13px] leading-relaxed bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918] resize-y"
              />
            </label>

            <div className="grid grid-cols-[1fr_90px] gap-3">
              <label className="flex flex-col gap-1 text-[12px]">
                <span className="font-medium text-[#625F58]">上の駒・マーカー（読点区切り）</span>
                <input
                  type="text"
                  value={markersText}
                  onChange={(e) => setMarkersText(e.target.value)}
                  placeholder="例: 青ポーン、×トークン"
                  className="px-2.5 py-1.5 text-[13px] bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px]">
                <span className="font-medium text-[#625F58]">数量</span>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={draft.count}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, count: Math.max(1, Number(e.target.value) || 1) }))
                  }
                  className="px-2.5 py-1.5 text-[13px] font-mono tabular-nums bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-[12px]">
              <span className="font-medium text-[#625F58]">個人メモ</span>
              <input
                type="text"
                value={draft.memo || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, memo: e.target.value }))}
                placeholder="攻略メモや次の候補など..."
                className="px-2.5 py-1.5 text-[13px] bg-[#FAF9F6] border border-[#D8D4CA] rounded-md text-[#1A1918]"
              />
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[#DFDDD5] bg-[#FAF9F6]">
          <button
            type="button"
            onClick={() => {
              onDelete(item.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#9A3F32] hover:bg-[#F7ECEA] rounded-md transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            削除
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-[12.5px] font-medium text-[#625F58] hover:text-[#1A1918] hover:bg-[#EAE7DF] rounded-md transition-colors whitespace-nowrap"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleCommit}
              className="px-4 py-1.5 text-[12.5px] font-medium text-white bg-[#1E5245] hover:bg-[#174036] rounded-md transition-colors whitespace-nowrap"
            >
              変更を保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
