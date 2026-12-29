import {
  CATEGORY_META,
  ZONE_LABELS,
  type BoardAnalysis,
  type DetectedItem,
} from '../types';

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像の読み込みに失敗しました。'));
    img.src = src;
  });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('ファイルの読み込みに失敗しました。'));
      }
    };
    reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました。'));
    reader.readAsDataURL(file);
  });
}

export async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('サンプル画像の取得に失敗しました。');
  }
  const blob = await res.blob();
  return fileToDataUrl(new File([blob], 'sample.jpg', { type: blob.type || 'image/jpeg' }));
}

export function resizeImageToDataUrl(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  maxEdge: number,
  quality = 0.88,
): string {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH) {
    throw new Error('画像サイズが取得できません。');
  }

  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvasコンテキストの作成に失敗しました。');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Crops the exact illustration of a card/tile from the original image,
 * automatically counter-rotating by `-rotation_deg` so tilted or upside-down
 * cards appear crisp and upright.
 */
export function cropCardFromImage(
  img: HTMLImageElement | HTMLCanvasElement,
  box2d: [number, number, number, number],
  rotationDeg = 0,
  paddingRatio = 0.035,
  straighten = true,
  maxOutputEdge = 520,
): string {
  const imgW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const imgH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;

  if (!imgW || !imgH) return '';

  const [ymin, xmin, ymax, xmax] = box2d;
  const rawX = (xmin / 1000) * imgW;
  const rawY = (ymin / 1000) * imgH;
  const rawW = Math.max(8, ((xmax - xmin) / 1000) * imgW);
  const rawH = Math.max(8, ((ymax - ymin) / 1000) * imgH);

  const cx = rawX + rawW / 2;
  const cy = rawY + rawH / 2;

  const angleRad = straighten ? (-rotationDeg * Math.PI) / 180 : 0;
  const absCos = Math.abs(Math.cos(angleRad));
  const absSin = Math.abs(Math.sin(angleRad));

  // Add slight padding so card edges and corner numbers stay intact
  const paddedW = rawW * (1 + paddingRatio * 2);
  const paddedH = rawH * (1 + paddingRatio * 2);

  // Estimate tight upright card dimensions from the axis-aligned bounding box
  // For near-90deg rotations this naturally swaps width and height.
  const denom = Math.abs(absCos * absCos - absSin * absSin);
  let targetW = paddedW;
  let targetH = paddedH;

  if (straighten && Math.abs(rotationDeg) > 6) {
    if (denom > 0.28) {
      const estW = (paddedW * absCos - paddedH * absSin) / denom;
      const estH = (paddedH * absCos - paddedW * absSin) / denom;
      if (estW > rawW * 0.25 && estH > rawH * 0.25 && estW < rawW * 1.4 && estH < rawH * 1.4) {
        targetW = estW;
        targetH = estH;
      } else {
        targetW = absCos >= absSin ? paddedW : paddedH;
        targetH = absCos >= absSin ? paddedH : paddedW;
      }
    } else {
      // Near 45deg: keep full rotated square so nothing is clipped
      targetW = Math.min(paddedW, paddedH) * 1.05;
      targetH = Math.min(paddedW, paddedH) * 1.05;
    }
  }

  // Clamp padding slightly larger to avoid losing card corners on slight perspective skew
  const outScale = Math.min(1, maxOutputEdge / Math.max(targetW, targetH));
  const outW = Math.max(24, Math.round(targetW * outScale));
  const outH = Math.max(24, Math.round(targetH * outScale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#EAE7DF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.scale(outScale, outScale);
  ctx.rotate(angleRad);
  ctx.drawImage(img, -cx, -cy);
  ctx.restore();

  return canvas.toDataURL('image/jpeg', 0.9);
}

export async function attachCropsToItems(
  imageSrc: string,
  items: DetectedItem[],
  straighten = true,
): Promise<{ items: DetectedItem[]; width: number; height: number }> {
  const img = await loadImage(imageSrc);
  const cropped = items.map((item) => ({
    ...item,
    cropUrl: cropCardFromImage(img, item.box_2d, item.rotation_deg, 0.04, straighten),
  }));
  return {
    items: cropped,
    width: img.naturalWidth,
    height: img.naturalHeight,
  };
}

/**
 * Generates a neat Markdown summary of the organized board.
 */
export function buildMarkdownExport(analysis: BoardAnalysis): string {
  const lines: string[] = [];
  lines.push(`# ${analysis.boardTitle}`);
  if (analysis.boardSummary) {
    lines.push(analysis.boardSummary);
  }
  lines.push('');

  const byCategory = new Map<string, DetectedItem[]>();
  for (const item of analysis.items) {
    const key = CATEGORY_META[item.category]?.label || item.category;
    const list = byCategory.get(key) || [];
    list.push(item);
    byCategory.set(key, list);
  }

  for (const [label, list] of byCategory.entries()) {
    lines.push(`## ${label} (${list.length})`);
    for (const item of list) {
      const codePrefix = item.code ? `[${item.code}] ` : '';
      const zoneSuffix = `（位置: ${ZONE_LABELS[item.zone] || item.zone}）`;
      const markerText = item.markers.length ? ` / 駒: ${item.markers.join(', ')}` : '';
      lines.push(`- **${codePrefix}${item.title}** ${zoneSuffix}${markerText}`);
      if (item.text) {
        lines.push(`  - ${item.text.replace(/\n+/g, ' ')}`);
      }
      if (item.memo) {
        lines.push(`  - メモ: ${item.memo}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function buildCsvExport(analysis: BoardAnalysis): string {
  const escape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = ['コード', 'タイトル', 'カテゴリ', 'ゾーン', '本文', 'マーカー', '数量', 'メモ'];
  const rows = analysis.items.map((item) => [
    escape(item.code),
    escape(item.title),
    escape(CATEGORY_META[item.category]?.label || item.category),
    escape(ZONE_LABELS[item.zone] || item.zone),
    escape(item.text.replace(/\n+/g, ' ')),
    escape(item.markers.join(' / ')),
    String(item.count || 1),
    escape(item.memo || ''),
  ]);
  return [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Exports a clean organized board summary PNG showing cropped illustrations + text.
 */
export async function exportBoardAsPng(analysis: BoardAnalysis): Promise<string> {
  const cols = 4;
  const cardW = 280;
  const cardH = 310;
  const gap = 20;
  const pad = 40;
  const headerH = 96;

  const items = analysis.items;
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const width = pad * 2 + cols * cardW + (cols - 1) * gap;
  const height = pad * 2 + headerH + rows * cardH + (rows - 1) * gap;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PNG書き出しに失敗しました。');

  // Drafting mat background
  ctx.fillStyle = '#F4F3EF';
  ctx.fillRect(0, 0, width, height);

  // Subtle dots
  ctx.fillStyle = '#D7D4C9';
  for (let y = 24; y < height; y += 24) {
    for (let x = 24; x < width; x += 24) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Title
  ctx.fillStyle = '#1A1918';
  ctx.font = 'bold 28px "Noto Sans JP", sans-serif';
  ctx.fillText(analysis.boardTitle, pad, pad + 34);
  ctx.fillStyle = '#625F58';
  ctx.font = '15px "Noto Sans JP", sans-serif';
  const summary = analysis.boardSummary || `検出カード ${items.length} 件`;
  ctx.fillText(summary.slice(0, 80), pad, pad + 64);

  // Divider
  ctx.fillStyle = '#DFDDD5';
  ctx.fillRect(pad, pad + headerH - 16, width - pad * 2, 1);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cardW + gap);
    const y = pad + headerH + row * (cardH + gap);

    // Card surface
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#DFDDD5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    // Crop image box
    const imgBoxX = x + 12;
    const imgBoxY = y + 12;
    const imgBoxW = cardW - 24;
    const imgBoxH = 180;
    ctx.fillStyle = '#EFEDE6';
    ctx.fillRect(imgBoxX, imgBoxY, imgBoxW, imgBoxH);

    if (item.cropUrl) {
      try {
        const cropImg = await loadImage(item.cropUrl);
        const scale = Math.min(imgBoxW / cropImg.width, imgBoxH / cropImg.height);
        const dw = cropImg.width * scale;
        const dh = cropImg.height * scale;
        ctx.drawImage(
          cropImg,
          imgBoxX + (imgBoxW - dw) / 2,
          imgBoxY + (imgBoxH - dh) / 2,
          dw,
          dh,
        );
      } catch {
        // Ignore single broken crop
      }
    }

    // Metadata
    const meta = CATEGORY_META[item.category]?.label || item.category;
    ctx.fillStyle = CATEGORY_META[item.category]?.color || '#625F58';
    ctx.font = '500 12px "Noto Sans JP", sans-serif';
    ctx.fillText(
      [item.code, meta].filter(Boolean).join(' · '),
      x + 14,
      imgBoxY + imgBoxH + 24,
    );

    // Title
    ctx.fillStyle = '#1A1918';
    ctx.font = 'bold 16px "Noto Sans JP", sans-serif';
    ctx.fillText(item.title.slice(0, 15), x + 14, imgBoxY + imgBoxH + 48);

    // Body snippet
    ctx.fillStyle = '#625F58';
    ctx.font = '12px "Noto Sans JP", sans-serif';
    const text = (item.text || '').replace(/\s+/g, ' ');
    ctx.fillText(text.slice(0, 22), x + 14, imgBoxY + imgBoxH + 72);
    if (text.length > 22) {
      ctx.fillText(text.slice(22, 44), x + 14, imgBoxY + imgBoxH + 90);
    }
  }

  return canvas.toDataURL('image/png');
}
