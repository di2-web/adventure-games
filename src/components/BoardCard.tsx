import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  CATEGORY_META,
  type CardDisplayMode,
  type DetectedItem,
} from '../types';

interface BoardCardProps {
  item: DetectedItem;
  displayMode: CardDisplayMode;
  compact?: boolean;
  isMapTile?: boolean;
  selected?: boolean;
  onSelect: (item: DetectedItem) => void;
}

export function BoardCard({
  item,
  displayMode,
  compact = false,
  isMapTile = false,
  selected = false,
  onSelect,
}: BoardCardProps) {
  const [imgError, setImgError] = useState(false);
  const meta = CATEGORY_META[item.category];

  const showImage = displayMode !== 'text';
  const showText = displayMode !== 'image';

  if (isMapTile) {
    return (
      <button
        type="button"
        onClick={() => onSelect(item)}
        className={`group relative flex flex-col w-full h-full text-left bg-white rounded-md overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 border ${
          selected
            ? 'border-[#1E5245] ring-2 ring-[#1E5245]/30 z-10'
            : 'border-[#D8D4CA] hover:border-[#1E5245]/60'
        }`}
      >
        {showImage && (
          <div className="relative w-full aspect-[4/3] bg-[#EAE7DF] overflow-hidden">
            {item.cropUrl && !imgError ? (
              <img
                src={item.cropUrl}
                alt={item.title}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-[#8A857A] gap-1">
                <ImageIcon className="w-5 h-5" />
                <span className="text-[11px] font-mono">{item.code || 'MAP'}</span>
              </div>
            )}
            {item.code && (
              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-[#1A1918]/80 text-white rounded">
                {item.code}
              </span>
            )}
            {item.markers.length > 0 && (
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 text-[10px] bg-[#1E5245]/90 text-white rounded">
                駒 {item.markers.length}
              </span>
            )}
          </div>
        )}
        {showText && (
          <div className="px-2 py-1.5 bg-white flex-1 flex flex-col justify-between gap-0.5">
            <div className="flex items-baseline justify-between gap-1.5">
              <span className="text-[12px] font-semibold text-[#1A1918] leading-snug truncate">
                {!showImage && item.code ? `${item.code} ` : ''}
                {item.title}
              </span>
            </div>
            {(item.text || item.markers.length > 0) && (
              <p className="text-[10.5px] text-[#625F58] leading-snug line-clamp-2">
                {item.markers.length > 0 ? `駒: ${item.markers.join('・')} ` : ''}
                {item.text}
              </p>
            )}
          </div>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={`group flex flex-col text-left bg-white rounded-lg overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 border ${
        compact ? 'w-[128px] sm:w-[140px]' : 'w-full'
      } ${
        selected
          ? 'border-[#1E5245] ring-2 ring-[#1E5245]/30 z-10'
          : 'border-[#DFDDD5] hover:border-[#1E5245]/60'
      }`}
    >
      {showImage && (
        <div
          className={`relative w-full bg-[#EAE7DF] overflow-hidden flex items-center justify-center ${
            compact ? 'aspect-[3/3.4]' : 'aspect-[4/4.1]'
          }`}
        >
          {item.cropUrl && !imgError ? (
            <img
              src={item.cropUrl}
              alt={item.title}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-contain p-1 transition-transform duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-[#8A857A] gap-1">
              <ImageIcon className="w-5 h-5" />
              <span className="text-[11px] font-mono">{item.code || 'CARD'}</span>
            </div>
          )}
          {item.count > 1 && (
            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#1A1918]/80 text-white rounded">
              ×{item.count}
            </span>
          )}
        </div>
      )}

      {showText && (
        <div className={`flex flex-col gap-1 ${compact ? 'px-2.5 py-2' : 'px-3 py-2.5'}`}>
          <div className="flex items-center gap-1.5 text-[11px] leading-none min-w-0">
            {item.code && (
              <span className="font-mono font-semibold text-[#1A1918] tabular-nums shrink-0">
                {item.code}
              </span>
            )}
            {item.code && (
              <span className="text-[#BDB8AC]" aria-hidden="true">
                ·
              </span>
            )}
            <span
              className="truncate font-medium"
              style={{ color: meta.color }}
            >
              {meta.label}
            </span>
          </div>

          <h4
            className={`font-semibold text-[#1A1918] leading-snug ${
              compact ? 'text-[12px] line-clamp-2' : 'text-[13.5px] line-clamp-2'
            }`}
          >
            {item.title}
          </h4>

          {item.text && (
            <p
              className={`text-[#625F58] leading-relaxed ${
                compact
                  ? 'text-[10.5px] line-clamp-2'
                  : displayMode === 'text'
                    ? 'text-[12px] whitespace-pre-wrap line-clamp-6'
                    : 'text-[11.5px] line-clamp-3'
              }`}
            >
              {item.text}
            </p>
          )}

          {item.markers.length > 0 && (
            <p className="text-[10.5px] text-[#1E5245] font-medium truncate">
              駒: {item.markers.join('・')}
            </p>
          )}
        </div>
      )}
    </button>
  );
}
