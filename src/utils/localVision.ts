import type { DetectedItem } from '../types';

/**
 * ブラウザ内 5〜15ms で動作する軽量ハイブリッド画像解析エンジン (外部依存なし)
 * - 露出補正つき 12×8 ブロック差分検出
 * - ブレ・ピントぼけ（ラプラシアン勾配）ゲート
 * - 既存カードのパッチ指紋（移動・残存・撤去のローカル判定）
 * - 変化領域 (ROI) の切り出し座標変換
 */

const WORK_W = 192;
const WORK_H = 108;
const GRID_COLS = 12;
const GRID_ROWS = 8;
const CELL_W = WORK_W / GRID_COLS; // 16
const CELL_H = WORK_H / GRID_ROWS; // 13.5

export interface BlockStats {
  r: number;
  g: number;
  b: number;
  luma: number;
  edge: number;
}

export interface FrameAnalysisGrid {
  width: number;
  height: number;
  meanLuma: number;
  sharpness: number;
  blocks: BlockStats[];
  /** Raw small RGBA snapshot for fast patch checks */
  rgba: Uint8ClampedArray;
}

export interface RoiDetectionResult {
  hasMeaningfulChange: boolean;
  changedBlocks: number;
  changedRatio: number;
  /** Tight normalized [ymin, xmin, ymax, xmax] 0..1000 with padding */
  roiBox: [number, number, number, number] | null;
  changedIndices: number[];
}

export interface CardPatchFingerprint {
  itemKey: string;
  box2d: [number, number, number, number];
  /** 8x8 grayscale luminance normalized (zero-mean) for lighting-invariant match */
  lumaPatch: Float32Array;
  meanR: number;
  meanG: number;
  meanB: number;
  edgeDensity: number;
}

export interface BackgroundProfile {
  r: number;
  g: number;
  b: number;
  edgeThreshold: number;
}

let sharedCanvas: HTMLCanvasElement | null = null;
function getWorkCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = WORK_W;
    sharedCanvas.height = WORK_H;
  }
  const ctx = sharedCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  return { canvas: sharedCanvas, ctx };
}

/**
 * 動画/画像フレームから軽量統計グリッドと鮮明度スコアを計算する（約2〜5ms）
 */
export function computeFrameGrid(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
): FrameAnalysisGrid | null {
  const work = getWorkCanvas();
  if (!work) return null;
  const { ctx } = work;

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
  if (!srcW || !srcH) return null;

  ctx.drawImage(source, 0, 0, WORK_W, WORK_H);
  const imgData = ctx.getImageData(0, 0, WORK_W, WORK_H).data;
  const rgba = new Uint8ClampedArray(imgData);

  const lumaBuf = new Float32Array(WORK_W * WORK_H);
  let totalLuma = 0;
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    const l = rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
    lumaBuf[p] = l;
    totalLuma += l;
  }
  const meanLuma = totalLuma / (WORK_W * WORK_H);

  // Global sharpness approximation via horizontal + vertical gradient energy
  let gradSum = 0;
  let gradCount = 0;
  for (let y = 1; y < WORK_H - 1; y += 2) {
    for (let x = 1; x < WORK_W - 1; x += 2) {
      const idx = y * WORK_W + x;
      const gx = Math.abs(lumaBuf[idx + 1] - lumaBuf[idx - 1]);
      const gy = Math.abs(lumaBuf[idx + WORK_W] - lumaBuf[idx - WORK_W]);
      gradSum += gx + gy;
      gradCount++;
    }
  }
  const sharpness = gradCount > 0 ? gradSum / gradCount : 0;

  const blocks: BlockStats[] = [];
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    const y0 = Math.floor(gy * CELL_H);
    const y1 = Math.min(WORK_H - 1, Math.floor((gy + 1) * CELL_H));
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const x0 = Math.floor(gx * CELL_W);
      const x1 = Math.min(WORK_W - 1, Math.floor((gx + 1) * CELL_W));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sl = 0;
      let se = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = y * WORK_W + x;
          const i = p * 4;
          sr += rgba[i];
          sg += rgba[i + 1];
          sb += rgba[i + 2];
          sl += lumaBuf[p];
          if (x > 0 && y > 0 && x < WORK_W - 1 && y < WORK_H - 1) {
            se +=
              Math.abs(lumaBuf[p + 1] - lumaBuf[p - 1]) +
              Math.abs(lumaBuf[p + WORK_W] - lumaBuf[p - WORK_W]);
          }
          count++;
        }
      }
      const inv = count > 0 ? 1 / count : 1;
      blocks.push({
        r: sr * inv,
        g: sg * inv,
        b: sb * inv,
        luma: sl * inv,
        edge: se * inv,
      });
    }
  }

  return {
    width: srcW,
    height: srcH,
    meanLuma,
    sharpness,
    blocks,
    rgba,
  };
}

/**
 * 2フレーム間の全体動き量 (0..100) — 手・カメラ揺れが止まったかの安定判定用
 */
export function computeMotionScore(
  prev: FrameAnalysisGrid | null,
  curr: FrameAnalysisGrid | null,
): number {
  if (!prev || !curr) return 100;
  const lumaOffset = curr.meanLuma - prev.meanLuma;
  let sum = 0;
  for (let i = 0; i < prev.blocks.length; i++) {
    const a = prev.blocks[i];
    const b = curr.blocks[i];
    sum += Math.abs(b.luma - a.luma - lumaOffset);
  }
  return (sum / (prev.blocks.length * 255)) * 100;
}

/**
 * 露出変化を自動補正しながら「どのブロックが本質的に変化したか」を検出し、
 * 変化領域だけをタイトに囲む ROI ボックスを返す。
 */
export function detectChangedRoi(
  baseline: FrameAnalysisGrid,
  current: FrameAnalysisGrid,
  lumaDiffThreshold = 13,
  edgeDiffThreshold = 10,
): RoiDetectionResult {
  const lumaOffset = current.meanLuma - baseline.meanLuma;
  const changedFlags = new Uint8Array(GRID_COLS * GRID_ROWS);
  const changedIndices: number[] = [];

  for (let i = 0; i < baseline.blocks.length; i++) {
    const a = baseline.blocks[i];
    const b = current.blocks[i];
    const dLuma = Math.abs(b.luma - a.luma - lumaOffset);
    const dColor =
      (Math.abs(b.r - a.r) + Math.abs(b.g - a.g) + Math.abs(b.b - a.b)) / 3;
    const dEdge = Math.abs(b.edge - a.edge);

    if (
      (dLuma > lumaDiffThreshold && dColor > lumaDiffThreshold * 0.85) ||
      dEdge > edgeDiffThreshold
    ) {
      changedFlags[i] = 1;
    }
  }

  // Filter isolated 1-block noise (keep block only if >=1 neighbor also changed OR strong edge shift)
  let minR = GRID_ROWS;
  let maxR = -1;
  let minC = GRID_COLS;
  let maxC = -1;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const idx = r * GRID_COLS + c;
      if (!changedFlags[idx]) continue;

      let neighborChanged = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < GRID_ROWS && nc >= 0 && nc < GRID_COLS) {
            neighborChanged += changedFlags[nr * GRID_COLS + nc];
          }
        }
      }
      const dEdge = Math.abs(current.blocks[idx].edge - baseline.blocks[idx].edge);
      if (neighborChanged >= 1 || dEdge > edgeDiffThreshold * 1.45) {
        changedIndices.push(idx);
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }

  const totalBlocks = GRID_COLS * GRID_ROWS;
  const changedRatio = changedIndices.length / totalBlocks;
  if (changedIndices.length === 0 || maxR < minR || maxC < minC) {
    return {
      hasMeaningfulChange: false,
      changedBlocks: 0,
      changedRatio: 0,
      roiBox: null,
      changedIndices: [],
    };
  }

  // Expand ROI by ~1 block on each side so partial card edges are never sliced off
  const padR = 1;
  const padC = 1;
  const r0 = Math.max(0, minR - padR);
  const r1 = Math.min(GRID_ROWS, maxR + 1 + padR);
  const c0 = Math.max(0, minC - padC);
  const c1 = Math.min(GRID_COLS, maxC + 1 + padC);

  const ymin = Math.round((r0 / GRID_ROWS) * 1000);
  const xmin = Math.round((c0 / GRID_COLS) * 1000);
  const ymax = Math.round((r1 / GRID_ROWS) * 1000);
  const xmax = Math.round((c1 / GRID_COLS) * 1000);

  return {
    hasMeaningfulChange: true,
    changedBlocks: changedIndices.length,
    changedRatio,
    roiBox: [ymin, xmin, ymax, xmax],
    changedIndices,
  };
}

/**
 * カード外のブロックからテーブル/床の平均背景色を推定する（AI不要の撤去検知用）
 */
export function estimateTableBackground(
  grid: FrameAnalysisGrid,
  items: DetectedItem[],
): BackgroundProfile {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const edges: number[] = [];

  for (let r = 0; r < GRID_ROWS; r++) {
    const cy = ((r + 0.5) / GRID_ROWS) * 1000;
    for (let c = 0; c < GRID_COLS; c++) {
      const cx = ((c + 0.5) / GRID_COLS) * 1000;
      const insideCard = items.some((it) => {
        const [y0, x0, y1, x1] = it.box_2d;
        return cy >= y0 - 20 && cy <= y1 + 20 && cx >= x0 - 20 && cx <= x1 + 20;
      });
      if (!insideCard) {
        const blk = grid.blocks[r * GRID_COLS + c];
        rs.push(blk.r);
        gs.push(blk.g);
        bs.push(blk.b);
        edges.push(blk.edge);
      }
    }
  }

  if (rs.length < 4) {
    // Fallback if cards cover almost entire frame
    return { r: 120, g: 100, b: 80, edgeThreshold: 22 };
  }

  const median = (arr: number[]) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  return {
    r: median(rs),
    g: median(gs),
    b: median(bs),
    edgeThreshold: Math.max(16, median(edges) + 8),
  };
}

function samplePatchStats(
  grid: FrameAnalysisGrid,
  box2d: [number, number, number, number],
): {
  lumaPatch: Float32Array;
  meanR: number;
  meanG: number;
  meanB: number;
  edgeDensity: number;
} {
  const [ymin, xmin, ymax, xmax] = box2d;
  const x0 = Math.max(0, Math.floor((xmin / 1000) * WORK_W));
  const y0 = Math.max(0, Math.floor((ymin / 1000) * WORK_H));
  const x1 = Math.min(WORK_W - 1, Math.ceil((xmax / 1000) * WORK_W));
  const y1 = Math.min(WORK_H - 1, Math.ceil((ymax / 1000) * WORK_H));

  const pw = 8;
  const ph = 8;
  const lumaPatch = new Float32Array(pw * ph);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let se = 0;
  let count = 0;

  for (let py = 0; py < ph; py++) {
    const sy = Math.min(WORK_H - 1, Math.floor(y0 + ((py + 0.5) / ph) * Math.max(1, y1 - y0)));
    for (let px = 0; px < pw; px++) {
      const sx = Math.min(WORK_W - 1, Math.floor(x0 + ((px + 0.5) / pw) * Math.max(1, x1 - x0)));
      const i = (sy * WORK_W + sx) * 4;
      const r = grid.rgba[i];
      const g = grid.rgba[i + 1];
      const b = grid.rgba[i + 2];
      const l = r * 0.299 + g * 0.587 + b * 0.114;
      lumaPatch[py * pw + px] = l;
      sr += r;
      sg += g;
      sb += b;
      if (px > 0) {
        se += Math.abs(l - lumaPatch[py * pw + (px - 1)]);
      }
      if (py > 0) {
        se += Math.abs(l - lumaPatch[(py - 1) * pw + px]);
      }
      count++;
    }
  }

  let meanL = 0;
  for (let i = 0; i < lumaPatch.length; i++) meanL += lumaPatch[i];
  meanL /= lumaPatch.length;
  for (let i = 0; i < lumaPatch.length; i++) lumaPatch[i] -= meanL;

  const inv = count > 0 ? 1 / count : 1;
  return {
    lumaPatch,
    meanR: sr * inv,
    meanG: sg * inv,
    meanB: sb * inv,
    edgeDensity: se * inv,
  };
}

function patchCorrelation(a: Float32Array, b: Float32Array): number {
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += a[i] * b[i];
    da += a[i] * a[i];
    db += b[i] * b[i];
  }
  const denom = Math.sqrt(da * db);
  if (denom < 1e-3) return 0;
  return num / denom;
}

export function buildCardFingerprints(
  grid: FrameAnalysisGrid,
  items: DetectedItem[],
): CardPatchFingerprint[] {
  return items.map((item) => {
    const stats = samplePatchStats(grid, item.box_2d);
    return {
      itemKey: item.code ? `code:${item.code}` : item.id,
      box2d: item.box_2d,
      ...stats,
    };
  });
}

/**
 * 変化した領域内だけをチェックし、
 * 「カードが取り除かれて床・テーブルの色だけになった」ケースを AI なしで即座に判定する。
 */
export function detectLocalCardRemovals(
  currGrid: FrameAnalysisGrid,
  fingerprints: CardPatchFingerprint[],
  bg: BackgroundProfile,
  roiBox: [number, number, number, number],
): {
  removedKeys: string[];
  allChangesExplainedByRemovals: boolean;
} {
  const [ry0, rx0, ry1, rx1] = roiBox;
  const removedKeys: string[] = [];
  let touchedCards = 0;

  for (const fp of fingerprints) {
    const [y0, x0, y1, x1] = fp.box2d;
    const overlaps = !(y1 < ry0 || y0 > ry1 || x1 < rx0 || x0 > rx1);
    if (!overlaps) continue;
    touchedCards++;

    const now = samplePatchStats(currGrid, fp.box2d);
    const corr = patchCorrelation(fp.lumaPatch, now.lumaPatch);
    const bgColorDist =
      (Math.abs(now.meanR - bg.r) +
        Math.abs(now.meanG - bg.g) +
        Math.abs(now.meanB - bg.b)) /
      3;

    // カードの模様が消え、背景色に近くエッジが平坦になった => 撤去された
    if (corr < 0.35 && bgColorDist < 28 && now.edgeDensity < bg.edgeThreshold) {
      removedKeys.push(fp.itemKey);
    }
  }

  return {
    removedKeys,
    allChangesExplainedByRemovals: removedKeys.length > 0 && removedKeys.length === touchedCards,
  };
}

/**
 * ROI 画像の領域だけを切り出して軽量 dataURL を作成する（AIトークン＆通信量大幅削減）
 */
export function cropRoiToDataUrl(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  roiBox: [number, number, number, number],
  maxEdge = 768,
  quality = 0.78,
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

  const [ymin, xmin, ymax, xmax] = roiBox;
  const sx = Math.max(0, Math.floor((xmin / 1000) * srcW));
  const sy = Math.max(0, Math.floor((ymin / 1000) * srcH));
  const sw = Math.max(32, Math.ceil(((xmax - xmin) / 1000) * srcW));
  const sh = Math.max(32, Math.ceil(((ymax - ymin) / 1000) * srcH));

  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const dw = Math.max(32, Math.round(sw * scale));
  const dh = Math.max(32, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * ROI 内座標 (0..1000) を全体フレーム座標 (0..1000) へ戻す
 */
export function mapRoiBoxToFullFrame(
  roiBox: [number, number, number, number],
  localBox: [number, number, number, number],
): [number, number, number, number] {
  const [ry0, rx0, ry1, rx1] = roiBox;
  const rh = ry1 - ry0;
  const rw = rx1 - rx0;
  return [
    Math.round(ry0 + (localBox[0] / 1000) * rh),
    Math.round(rx0 + (localBox[1] / 1000) * rw),
    Math.round(ry0 + (localBox[2] / 1000) * rh),
    Math.round(rx0 + (localBox[3] / 1000) * rw),
  ];
}

export function boxesOverlap(
  a: [number, number, number, number],
  b: [number, number, number, number],
): boolean {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

/**
 * 画面共有・ビデオ通話映像から「指定された盤面エリア」だけを切り出した Canvas を返す。
 * これにより、通話相手の顔・チャット・UIバーのノイズを完全除去し、
 * ローカルCVもAI解析も純粋な盤面だけを対象に高速・高精度処理できる。
 */
let regionCanvasCache: HTMLCanvasElement | null = null;
export function extractRegionCanvas(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  regionBox: [number, number, number, number] | null,
): HTMLCanvasElement | null {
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
  if (!srcW || !srcH) return null;

  const [ymin, xmin, ymax, xmax] = regionBox || [0, 0, 1000, 1000];
  const sx = Math.max(0, Math.floor((xmin / 1000) * srcW));
  const sy = Math.max(0, Math.floor((ymin / 1000) * srcH));
  const sw = Math.max(32, Math.min(srcW - sx, Math.ceil(((xmax - xmin) / 1000) * srcW)));
  const sh = Math.max(32, Math.min(srcH - sy, Math.ceil(((ymax - ymin) / 1000) * srcH)));

  if (!regionCanvasCache) {
    regionCanvasCache = document.createElement('canvas');
  }
  if (regionCanvasCache.width !== sw) regionCanvasCache.width = sw;
  if (regionCanvasCache.height !== sh) regionCanvasCache.height = sh;

  const ctx = regionCanvasCache.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  return regionCanvasCache;
}

