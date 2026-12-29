import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Camera,
  CameraOff,
  Crop,
  Film,
  Monitor,
  MonitorOff,
  Loader2,
  Pause,
  Play,
  Scan,
  ArrowRight,
  Image as ImageIcon,
  Layers,
  X,
  Zap,
} from 'lucide-react';
import {
  CATEGORY_META,
  type BoardAnalysis,
  type DetectedItem,
} from '../types';
import {
  diffVolcanoInventory,
  expandCompactItems,
  mergeVolcanoItems,
  type CompactDetection,
} from '../data/volcanoIsland';
import {
  attachCropsToItems,
  cropCardFromImage,
  loadImage,
  resizeImageToDataUrl,
} from '../utils/cropper';
import {
  boxesOverlap,
  buildCardFingerprints,
  computeFrameGrid,
  computeMotionScore,
  cropRoiToDataUrl,
  detectChangedRoi,
  detectLocalCardRemovals,
  estimateTableBackground,
  extractRegionCanvas,
  mapRoiBoxToFullFrame,
  type BackgroundProfile,
  type CardPatchFingerprint,
  type FrameAnalysisGrid,
} from '../utils/localVision';

const SCAN_AREA_STORAGE_KEY = 'banmen_scan_area_v1';

function loadSavedScanArea(): [number, number, number, number] | null {
  try {
    const raw = localStorage.getItem(SCAN_AREA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === 4 &&
      parsed.every((n) => Number.isFinite(Number(n)))
    ) {
      const [y0, x0, y1, x1] = parsed.map((n) => Math.max(0, Math.min(1000, Number(n))));
      if (y1 - y0 >= 40 && x1 - x0 >= 40) return [y0, x0, y1, x1];
    }
  } catch {
    // Ignore storage read error
  }
  return null;
}

function getContainedVideoRect(videoEl: HTMLVideoElement | null) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return null;
  const elW = videoEl.clientWidth;
  const elH = videoEl.clientHeight;
  if (!elW || !elH) return null;

  const videoAspect = videoEl.videoWidth / videoEl.videoHeight;
  const elAspect = elW / elH;

  let drawW = elW;
  let drawH = elH;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > elAspect) {
    drawH = elW / videoAspect;
    offsetY = (elH - drawH) / 2;
  } else {
    drawW = elH * videoAspect;
    offsetX = (elW - drawW) / 2;
  }

  return { offsetX, offsetY, drawW, drawH };
}

function projectSubBoxToParent(
  parentBox: [number, number, number, number] | null,
  subBox: [number, number, number, number],
): [number, number, number, number] {
  if (!parentBox) return subBox;
  return mapRoiBoxToFullFrame(parentBox, subBox);
}

interface CameraLiveViewProps {
  onFrameAnalyzed: (payload: {
    imageSrc: string;
    imageWidth: number;
    imageHeight: number;
    analysis: BoardAnalysis;
    sourceType: 'camera' | 'video';
    sourceName: string;
  }) => void;
  onOpenBoard: () => void;
}

interface HybridCounters {
  localSkipped: number;
  localRemoved: number;
  roiCalls: number;
  fullCalls: number;
}

export function CameraLiveView({
  onFrameAnalyzed,
  onOpenBoard,
}: CameraLiveViewProps) {
  const [sourceMode, setSourceMode] = useState<'camera' | 'screen' | 'video'>('screen');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [hybridMode, setHybridMode] = useState(true);
  const [mergeMode, setMergeMode] = useState(false);
  const [changeOnly, setChangeOnly] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusLabel, setStatusLabel] = useState('待機中');
  const [diffSummary, setDiffSummary] = useState<string>('');
  const [lastRoiBox, setLastRoiBox] = useState<[number, number, number, number] | null>(null);
  const [counters, setCounters] = useState<HybridCounters>({
    localSkipped: 0,
    localRemoved: 0,
    roiCalls: 0,
    fullCalls: 0,
  });
  const [analysisError, setAnalysisError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [liveAnalysis, setLiveAnalysis] = useState<BoardAnalysis | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoName, setVideoName] = useState('');
  const [scanArea, setScanArea] = useState<[number, number, number, number] | null>(() =>
    loadSavedScanArea(),
  );
  const [selectingArea, setSelectingArea] = useState(false);
  const [draftArea, setDraftArea] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [videoRect, setVideoRect] = useState<{
    offsetX: number;
    offsetY: number;
    drawW: number;
    drawH: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inFlightRef = useRef(false);

  // Local CV state refs (zero React re-render overhead!)
  const baselineGridRef = useRef<FrameAnalysisGrid | null>(null);
  const lastTickGridRef = useRef<FrameAnalysisGrid | null>(null);
  const fingerprintsRef = useRef<CardPatchFingerprint[]>([]);
  const bgProfileRef = useRef<BackgroundProfile | null>(null);
  const pendingRemovalKeyRef = useRef<string>('');
  const pendingRemovalStreakRef = useRef(0);
  const accumulatedItemsRef = useRef<DetectedItem[]>([]);
  const lastFullFrameSrcRef = useRef<string>('');
  const lastFrameSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const lastAiCheckAtRef = useRef(0);

  const resetCvState = () => {
    baselineGridRef.current = null;
    lastTickGridRef.current = null;
    fingerprintsRef.current = [];
    bgProfileRef.current = null;
    pendingRemovalKeyRef.current = '';
    pendingRemovalStreakRef.current = 0;
    setLastRoiBox(null);
  };

  const syncVideoRect = useCallback(() => {
    setVideoRect(getContainedVideoRect(videoRef.current));
  }, []);

  useEffect(() => {
    window.addEventListener('resize', syncVideoRect);
    return () => window.removeEventListener('resize', syncVideoRect);
  }, [syncVideoRect]);

  const updateScanArea = (next: [number, number, number, number] | null) => {
    setScanArea(next);
    resetCvState();
    accumulatedItemsRef.current = [];
    setLiveAnalysis(null);
    setDiffSummary(next ? '指定エリアのみ監視します' : '画面全体を監視します');
    try {
      if (next) {
        localStorage.setItem(SCAN_AREA_STORAGE_KEY, JSON.stringify(next));
      } else {
        localStorage.removeItem(SCAN_AREA_STORAGE_KEY);
      }
    } catch {
      // Ignore storage write error
    }
  };

  const toVideoNormalized = (clientX: number, clientY: number) => {
    const videoEl = videoRef.current;
    if (!videoEl) return null;
    const elRect = videoEl.getBoundingClientRect();
    const contained = getContainedVideoRect(videoEl);
    if (!contained) return null;
    const rx = clientX - (elRect.left + contained.offsetX);
    const ry = clientY - (elRect.top + contained.offsetY);
    const x = Math.max(0, Math.min(1000, (rx / contained.drawW) * 1000));
    const y = Math.max(0, Math.min(1000, (ry / contained.drawH) * 1000));
    return { x, y };
  };

  const handleAreaPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!selectingArea) return;
    const pt = toVideoNormalized(e.clientX, e.clientY);
    if (!pt) return;
    syncVideoRect();
    setDraftArea({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleAreaPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!selectingArea || !draftArea) return;
    const pt = toVideoNormalized(e.clientX, e.clientY);
    if (!pt) return;
    setDraftArea((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null));
  };

  const handleAreaPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!selectingArea || !draftArea) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const xmin = Math.round(Math.min(draftArea.x0, draftArea.x1));
    const xmax = Math.round(Math.max(draftArea.x0, draftArea.x1));
    const ymin = Math.round(Math.min(draftArea.y0, draftArea.y1));
    const ymax = Math.round(Math.max(draftArea.y0, draftArea.y1));
    setDraftArea(null);
    if (xmax - xmin >= 50 && ymax - ymin >= 50) {
      setSelectingArea(false);
      updateScanArea([ymin, xmin, ymax, xmax]);
    }
  };

  const stopStream = useCallback(() => {
    setAutoRunning(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current && sourceMode !== 'video') {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setStatusLabel('停止中');
  }, [sourceMode]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  const startCamera = async () => {
    stopStream();
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.addEventListener('ended', () => {
          setAutoRunning(false);
          setCameraActive(false);
          setStatusLabel('停止中');
        });
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      resetCvState();
      setCameraActive(true);
      setStatusLabel('準備完了');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCameraError(
        `カメラを起動できませんでした（${msg.slice(0, 80)}）。ブラウザのカメラ許可を確認するか、画面キャプチャ・Ctrl+V 貼り付けをご利用ください。`,
      );
    }
  };

  const startScreenCapture = async () => {
    stopStream();
    setCameraError('');
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setCameraError(
        'この環境ではライブ画面共有が利用できません。スクリーンショットをコピーして Ctrl+V / ⌘+V で貼り付けると即座に解析できます。',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.addEventListener('ended', () => {
          setAutoRunning(false);
          setCameraActive(false);
          streamRef.current = null;
          setStatusLabel('共有終了');
        });
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      resetCvState();
      setCameraActive(true);
      setStatusLabel('画面共有中・準備完了');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError') {
        setCameraError(
          '画面共有がキャンセルまたは制限されています。埋め込みプレビュー内ではブラウザの制限で拒否される場合があります。スクリーンショットを Ctrl+V / ⌘+V で貼り付けるか、別タブで開いてお試しください。',
        );
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setCameraError(
          `画面キャプチャを開始できませんでした（${msg.slice(0, 80)}）。スクリーンショットの Ctrl+V / ⌘+V 貼り付けもそのまま使えます。`,
        );
      }
    }
  };

  const commitBoardUpdate = useCallback(
    (
      nextItems: DetectedItem[],
      frameDataUrl: string,
      width: number,
      height: number,
      elapsedMs: number,
      summary: string,
      gridForBaseline: FrameAnalysisGrid | null,
    ) => {
      accumulatedItemsRef.current = nextItems;
      lastFullFrameSrcRef.current = frameDataUrl;
      lastFrameSizeRef.current = { width, height };

      if (gridForBaseline) {
        baselineGridRef.current = gridForBaseline;
        bgProfileRef.current = estimateTableBackground(gridForBaseline, nextItems);
        fingerprintsRef.current = buildCardFingerprints(gridForBaseline, nextItems);
      }

      const mapCount = nextItems.filter((i) => i.category === 'location_map').length;
      const completedAnalysis: BoardAnalysis = {
        boardTitle: 'アドベンチャーゲーム：火山島',
        boardSummary: `マップ ${mapCount}枚 · 検出合計 ${nextItems.length}件`,
        orientationAngle: 0,
        mapGridRows: 6,
        mapGridCols: 3,
        items: nextItems,
        elapsedMs,
      };

      setLastElapsedMs(elapsedMs);
      setDiffSummary(summary);
      setLiveAnalysis(completedAnalysis);
      setLastUpdated(new Date().toLocaleTimeString('ja-JP'));
      onFrameAnalyzed({
        imageSrc: frameDataUrl,
        imageWidth: width,
        imageHeight: height,
        analysis: completedAnalysis,
        sourceType: sourceMode === 'video' ? 'video' : 'camera',
        sourceName:
          sourceMode === 'screen'
            ? `画面キャプチャ ${new Date().toLocaleTimeString('ja-JP')}`
            : sourceMode === 'camera'
              ? `ライブカメラ ${new Date().toLocaleTimeString('ja-JP')}`
              : videoName || '動画フレーム',
      });
    },
    [onFrameAnalyzed, sourceMode, videoName],
  );

  const runHybridTick = useCallback(
    async (forceFull = false) => {
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.readyState < 2 || inFlightRef.current) return;

      // ビデオ通話画面など周囲のノイズ(参加者の顔・チャット等)を完全に切り除いた盤面Canvasだけを使う
      const regionCanvas = extractRegionCanvas(videoEl, scanArea);
      if (!regionCanvas) return;

      const localStart = performance.now();
      const currGrid = computeFrameGrid(regionCanvas);
      if (!currGrid) return;

      const prevItems = accumulatedItemsRef.current;
      const baselineGrid = baselineGridRef.current;

      // ─── Step 1 & 2: AI 不要のローカル高速判定 (5〜15ms) ───
      if (!forceFull && hybridMode && baselineGrid && prevItems.length > 0) {
        // 1a. ブレ・ピントぼけフレームは即スキップ
        if (baselineGrid.sharpness > 4 && currGrid.sharpness < baselineGrid.sharpness * 0.52) {
          setStatusLabel('手ブレ待機（AIスキップ）');
          setCounters((c) => ({ ...c, localSkipped: c.localSkipped + 1 }));
          lastTickGridRef.current = currGrid;
          return;
        }

        // 1b. 直前ティックからの動きが大きい間は手が映っている可能性が高いので安定待ち
        const motionScore = computeMotionScore(lastTickGridRef.current, currGrid);
        lastTickGridRef.current = currGrid;
        if (motionScore > 2.4) {
          setStatusLabel('動きが止まるのを待機中...');
          setCounters((c) => ({ ...c, localSkipped: c.localSkipped + 1 }));
          return;
        }

        // 1c. 露出補正つき 12×8 ブロック差分検出
        const roi = detectChangedRoi(baselineGrid, currGrid);
        if (!roi.hasMeaningfulChange || !roi.roiBox) {
          setStatusLabel('変化なし（AIスキップ）');
          setLastRoiBox(null);
          pendingRemovalStreakRef.current = 0;
          setCounters((c) => ({ ...c, localSkipped: c.localSkipped + 1 }));
          return;
        }

        // 1d. 「カードが撤去されて背景だけになった」ケースを AI なしで即確定（2回連続確認）
        if (bgProfileRef.current && !mergeMode) {
          const removal = detectLocalCardRemovals(
            currGrid,
            fingerprintsRef.current,
            bgProfileRef.current,
            roi.roiBox,
          );
          if (removal.allChangesExplainedByRemovals) {
            const key = [...removal.removedKeys].sort().join(',');
            if (pendingRemovalKeyRef.current === key) {
              pendingRemovalStreakRef.current += 1;
            } else {
              pendingRemovalKeyRef.current = key;
              pendingRemovalStreakRef.current = 1;
            }

            if (pendingRemovalStreakRef.current >= 2) {
              const removedSet = new Set(removal.removedKeys);
              const nextItems = prevItems.filter((item) => {
                const itemKey = item.code ? `code:${item.code}` : item.id;
                return !removedSet.has(itemKey);
              });
              const localMs = Math.max(1, Math.round(performance.now() - localStart));
              const removedNames = prevItems
                .filter((item) => removedSet.has(item.code ? `code:${item.code}` : item.id))
                .map((i) => (i.code ? `${i.code} ${i.title}` : i.title));

              pendingRemovalStreakRef.current = 0;
              pendingRemovalKeyRef.current = '';
              setLastRoiBox(roi.roiBox);
              setCounters((c) => ({ ...c, localRemoved: c.localRemoved + 1 }));
              setStatusLabel(`ローカル判定で削除反映 (${localMs}ms・AI不要)`);

              const frameDataUrl = resizeImageToDataUrl(regionCanvas, 1440, 0.84);
              commitBoardUpdate(
                nextItems,
                frameDataUrl,
                currGrid.width,
                currGrid.height,
                localMs,
                `AI不要: -${removedNames.length}枚 (${removedNames.slice(0, 2).join(', ')})`,
                currGrid,
              );
              return;
            } else {
              setStatusLabel('カード撤去を確認中...');
              return;
            }
          }
        }
        pendingRemovalStreakRef.current = 0;

        // Avoid firing AI calls too densely on slow connections
        if (Date.now() - lastAiCheckAtRef.current < 900) {
          return;
        }

        // ─── Step 3: 局所変化だけを高解像度 ROI 切り抜きして超高速 AI 判定 ───
        if (roi.changedRatio <= 0.42) {
          inFlightRef.current = true;
          lastAiCheckAtRef.current = Date.now();
          setAnalyzing(true);
          setAnalysisError('');
          setLastRoiBox(roi.roiBox);
          setStatusLabel('変化領域のみ高速解析中...');

          try {
            const roiDataUrl = cropRoiToDataUrl(regionCanvas, roi.roiBox, 768, 0.78);
            const res = await fetch('/api/analyze', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                imageDataUrl: roiDataUrl,
                mode: 'roi',
              }),
            });
            const data = await res.json();
            if (!res.ok) {
              throw new Error(data?.error || '局所解析に失敗しました。');
            }

            setCounters((c) => ({ ...c, roiCalls: c.roiCalls + 1 }));
            const mappedCompact = ((data.compactItems || []) as CompactDetection[]).map((entry) => ({
              ...entry,
              b: mapRoiBoxToFullFrame(roi.roiBox!, entry.b),
            }));
            const roiExpanded = expandCompactItems(mappedCompact);

            // Keep untouched cards (and their already-cropped images!) outside ROI completely intact
            const untouchedItems = mergeMode
              ? prevItems
              : prevItems.filter((item) => !boxesOverlap(item.box_2d, roi.roiBox!));

            const frameDataUrl = resizeImageToDataUrl(regionCanvas, 1440, 0.84);
            const loadedFrame = await loadImage(frameDataUrl);
            const roiCropped = roiExpanded.map((item) => ({
              ...item,
              cropUrl: cropCardFromImage(loadedFrame, item.box_2d, item.rotation_deg, 0.04, true),
            }));

            const mergedCandidates = mergeMode
              ? mergeVolcanoItems(prevItems, roiCropped)
              : [...untouchedItems, ...roiCropped];

            const diff = diffVolcanoInventory(prevItems, mergedCandidates, mergeMode);
            const elapsedMs = Math.round(performance.now() - localStart);
            setLastElapsedMs(elapsedMs);

            if (changeOnly && !diff.hasChange) {
              baselineGridRef.current = currGrid;
              bgProfileRef.current = estimateTableBackground(currGrid, prevItems);
              fingerprintsRef.current = buildCardFingerprints(currGrid, prevItems);
              setStatusLabel(`増減なし（移動のみ無視 · ${(elapsedMs / 1000).toFixed(2)}秒）`);
              setDiffSummary('増減なし（部分AIで移動のみ確認）');
              return;
            }

            const parts: string[] = ['部分AI'];
            if (diff.added.length > 0) parts.push(`+${diff.added.length}枚 (${diff.added.slice(0, 2).join(', ')})`);
            if (diff.removed.length > 0) parts.push(`-${diff.removed.length}枚 (${diff.removed.slice(0, 2).join(', ')})`);
            if (diff.changed.length > 0) parts.push(`駒/数変更 ${diff.changed.length}件`);

            setStatusLabel(`部分AI更新完了 (${(elapsedMs / 1000).toFixed(2)}秒)`);
            commitBoardUpdate(
              mergedCandidates,
              frameDataUrl,
              loadedFrame.naturalWidth,
              loadedFrame.naturalHeight,
              elapsedMs,
              parts.join(' '),
              currGrid,
            );
            return;
          } catch (err) {
            setAnalysisError(err instanceof Error ? err.message : '部分解析エラーが発生しました。');
            return;
          } finally {
            inFlightRef.current = false;
            setAnalyzing(false);
          }
        }
      }

      // ─── Step 4: 初回スキャン / 大きくカメラが動いた時のみ全体高速 AI 解析 ───
      inFlightRef.current = true;
      lastAiCheckAtRef.current = Date.now();
      lastTickGridRef.current = currGrid;
      setAnalyzing(true);
      setAnalysisError('');
      setLastRoiBox(null);
      setStatusLabel(prevItems.length === 0 ? '初回全体スキャン中...' : '盤面が大きく変化：全体再解析中...');

      try {
        const frameDataUrl = resizeImageToDataUrl(regionCanvas, 1440, 0.85);
        const apiDataUrl = resizeImageToDataUrl(regionCanvas, 960, 0.68);

        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: apiDataUrl,
            mode: 'turbo',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || '全体解析に失敗しました。');
        }

        setCounters((c) => ({ ...c, fullCalls: c.fullCalls + 1 }));
        const expanded = expandCompactItems((data.compactItems || []) as CompactDetection[]);
        const diff = diffVolcanoInventory(prevItems, expanded, mergeMode);
        const elapsedMs = Math.round(performance.now() - localStart);
        setLastElapsedMs(elapsedMs);

        if (!forceFull && changeOnly && prevItems.length > 0 && !diff.hasChange) {
          baselineGridRef.current = currGrid;
          bgProfileRef.current = estimateTableBackground(currGrid, prevItems);
          fingerprintsRef.current = buildCardFingerprints(currGrid, prevItems);
          setStatusLabel(`増減なし（移動のみ無視 · ${(elapsedMs / 1000).toFixed(2)}秒）`);
          setDiffSummary('増減なし（全体確認済み）');
          return;
        }

        const { items: croppedItems, width, height } = await attachCropsToItems(
          frameDataUrl,
          expanded,
          true,
        );
        const finalItems = mergeMode
          ? mergeVolcanoItems(prevItems, croppedItems)
          : croppedItems;

        const parts: string[] = [];
        if (prevItems.length > 0) {
          if (diff.added.length > 0) parts.push(`+${diff.added.length}枚 (${diff.added.slice(0, 2).join(', ')})`);
          if (diff.removed.length > 0) parts.push(`-${diff.removed.length}枚 (${diff.removed.slice(0, 2).join(', ')})`);
          if (diff.changed.length > 0) parts.push(`駒/数変更 ${diff.changed.length}件`);
        }

        setStatusLabel(`全体スキャン完了 (${(elapsedMs / 1000).toFixed(2)}秒)`);
        commitBoardUpdate(
          finalItems,
          frameDataUrl,
          width,
          height,
          elapsedMs,
          parts.length > 0 ? parts.join(' / ') : `初回登録 ${finalItems.length}件`,
          currGrid,
        );
      } catch (err) {
        setAnalysisError(err instanceof Error ? err.message : '解析エラーが発生しました。');
      } finally {
        inFlightRef.current = false;
        setAnalyzing(false);
      }
    },
    [changeOnly, commitBoardUpdate, hybridMode, mergeMode, scanArea],
  );

  // Fast 650ms local CV polling loop (0 network cost when nothing changed!)
  useEffect(() => {
    if (!autoRunning) return;
    const isReady = sourceMode === 'video' ? Boolean(videoUrl) : cameraActive;
    if (!isReady) return;

    if (accumulatedItemsRef.current.length === 0) {
      void runHybridTick(true);
    }

    const pollMs = hybridMode ? 650 : 2500;
    const timer = window.setInterval(() => {
      void runHybridTick(false);
    }, pollMs);

    return () => window.clearInterval(timer);
  }, [autoRunning, hybridMode, sourceMode, cameraActive, videoUrl, runHybridTick]);

  const handleVideoUpload = (file: File) => {
    stopStream();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const nextUrl = URL.createObjectURL(file);
    setVideoUrl(nextUrl);
    setVideoName(file.name);
    setSourceMode('video');
    setAnalysisError('');
    resetCvState();
  };

  const isSourceReady = sourceMode === 'video' ? Boolean(videoUrl) : cameraActive;

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Source Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DFDDD5]">
        <div>
          <h2 className="text-[18px] font-bold text-[#1A1918]">
            火山島 画面キャプチャ・カメラ・動画スキャン
          </h2>
          <p className="text-[13px] text-[#625F58] mt-0.5">
            タブ・ウィンドウ・画面全体をそのまま共有して増減時だけ高速更新できます。スクショの Ctrl+V / ⌘+V 貼り付けにも常時対応。
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#E7E4DC] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => {
              stopStream();
              setSourceMode('screen');
              setCameraError('');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
              sourceMode === 'screen'
                ? 'bg-white text-[#1A1918] shadow-sm'
                : 'text-[#625F58] hover:text-[#1A1918]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            画面キャプチャ
          </button>
          <button
            type="button"
            onClick={() => {
              stopStream();
              setSourceMode('camera');
              setCameraError('');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
              sourceMode === 'camera'
                ? 'bg-white text-[#1A1918] shadow-sm'
                : 'text-[#625F58] hover:text-[#1A1918]'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            カメラ
          </button>
          <button
            type="button"
            onClick={() => {
              stopStream();
              setSourceMode('video');
              setCameraError('');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
              sourceMode === 'video'
                ? 'bg-white text-[#1A1918] shadow-sm'
                : 'text-[#625F58] hover:text-[#1A1918]'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            動画ファイル
          </button>
        </div>
      </div>

      {/* Main Split: Video Stage + Live Detected Tray */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_330px] gap-5 items-start">
        <div className="flex flex-col gap-3">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center gap-2">
            {sourceMode === 'screen' ? (
              !cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startScreenCapture()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#1E5245] hover:bg-[#174036] rounded-md transition-colors whitespace-nowrap"
                >
                  <Monitor className="w-4 h-4" />
                  画面を選択して開始
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopStream}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] hover:bg-[#EAE7DF] rounded-md transition-colors whitespace-nowrap"
                >
                  <MonitorOff className="w-4 h-4" />
                  画面共有を停止
                </button>
              )
            ) : sourceMode === 'camera' ? (
              !cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#1E5245] hover:bg-[#174036] rounded-md transition-colors whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" />
                  カメラを起動
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopStream}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] hover:bg-[#EAE7DF] rounded-md transition-colors whitespace-nowrap"
                >
                  <CameraOff className="w-4 h-4" />
                  カメラ停止
                </button>
              )
            ) : (
              <label className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-[#1E5245] hover:bg-[#174036] rounded-md cursor-pointer transition-colors whitespace-nowrap">
                <Film className="w-4 h-4" />
                動画を選択
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleVideoUpload(file);
                  }}
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => void runHybridTick(true)}
              disabled={analyzing || !isSourceReady}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] hover:bg-[#EAE7DF] rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Scan className="w-4 h-4" />
              )}
              今すぐ全体スキャン
            </button>

            <button
              type="button"
              onClick={() => setAutoRunning((v) => !v)}
              disabled={!isSourceReady}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-50 ${
                autoRunning
                  ? 'bg-[#9A3F32] text-white hover:bg-[#7f3328]'
                  : 'bg-[#E7E4DC] text-[#1A1918] hover:bg-[#DAD6CC]'
              }`}
            >
              {autoRunning ? (
                <>
                  <Pause className="w-4 h-4" />
                  自動停止
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  自動監視開始
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                syncVideoRect();
                setSelectingArea((v) => !v);
              }}
              disabled={!isSourceReady}
              className={`inline-flex items-center gap-1 px-2.5 py-2 text-[12px] font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-50 ${
                selectingArea
                  ? 'bg-[#1E5245] border-[#1E5245] text-white'
                  : scanArea
                    ? 'bg-[#EBF3F0] border-[#1E5245] text-[#1E5245]'
                    : 'bg-white border-[#D8D4CA] text-[#625F58] hover:text-[#1A1918]'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              {selectingArea
                ? 'ドラッグで範囲選択中'
                : scanArea
                  ? '盤面エリアを変更'
                  : '盤面エリアを指定'}
            </button>

            {scanArea && !selectingArea && (
              <button
                type="button"
                onClick={() => updateScanArea(null)}
                className="inline-flex items-center gap-1 px-2 py-2 text-[12px] text-[#625F58] hover:text-[#9A3F32] transition-colors whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                全体に戻す
              </button>
            )}

            <button
              type="button"
              onClick={() => setHybridMode((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-2 text-[12px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                hybridMode
                  ? 'bg-[#EBF3F0] border-[#1E5245] text-[#1E5245]'
                  : 'bg-white border-[#D8D4CA] text-[#625F58]'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              {hybridMode ? '高速ハイブリッド ON' : '通常スキャン'}
            </button>

            <button
              type="button"
              onClick={() => setChangeOnly((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-2 text-[12px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                changeOnly
                  ? 'bg-[#EBF3F0] border-[#1E5245] text-[#1E5245]'
                  : 'bg-white border-[#D8D4CA] text-[#625F58]'
              }`}
            >
              {changeOnly ? '増減時のみ更新' : '毎回更新'}
            </button>

            <button
              type="button"
              onClick={() => setMergeMode((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-2 text-[12px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                mergeMode
                  ? 'bg-[#EBF3F0] border-[#1E5245] text-[#1E5245]'
                  : 'bg-white border-[#D8D4CA] text-[#625F58]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {mergeMode ? '累積追加' : '現在画面の増減'}
            </button>
          </div>

          {selectingArea && (
            <p className="text-[12.5px] text-[#1E5245] bg-[#EBF3F0] border border-[#BFD7CE] rounded-md px-3.5 py-2">
              映像上の<strong>盤面が写っている範囲</strong>をドラッグで囲んでください。通話相手の顔やチャット欄・UIバーを除外すると、誤検知ゼロで解析速度と精度が大きく向上します。
            </p>
          )}

          {cameraError && (
            <p className="text-[13px] text-[#9A3F32] bg-[#F7ECEA] border border-[#E5C5BF] rounded-md px-3.5 py-2.5">
              {cameraError}
            </p>
          )}
          {analysisError && (
            <p className="text-[13px] text-[#9A3F32] bg-[#F7ECEA] border border-[#E5C5BF] rounded-md px-3.5 py-2.5">
              {analysisError}
            </p>
          )}

          {/* Video Viewport with Board Crop Scrim + Live Bounding Boxes + Active ROI Box */}
          <div
            ref={stageRef}
            onPointerDown={handleAreaPointerDown}
            onPointerMove={handleAreaPointerMove}
            onPointerUp={handleAreaPointerUp}
            className={`relative bg-[#1A1918] rounded-xl overflow-hidden min-h-[360px] flex items-center justify-center select-none ${
              selectingArea ? 'cursor-crosshair' : ''
            }`}
          >
            <video
              ref={videoRef}
              src={sourceMode === 'video' ? videoUrl || undefined : undefined}
              controls={sourceMode === 'video' && Boolean(videoUrl) && !selectingArea}
              playsInline
              muted={sourceMode !== 'video'}
              onLoadedMetadata={syncVideoRect}
              onPlay={syncVideoRect}
              className={`w-full max-h-[65vh] object-contain ${
                !isSourceReady ? 'hidden' : 'block'
              }`}
            />

            {/* Accurate overlay mapped strictly to the rendered video rectangle */}
            {isSourceReady && videoRect && (
              <div
                style={{
                  left: `${videoRect.offsetX}px`,
                  top: `${videoRect.offsetY}px`,
                  width: `${videoRect.drawW}px`,
                  height: `${videoRect.drawH}px`,
                }}
                className="absolute pointer-events-none overflow-hidden"
              >
                {/* Selected Board Area Scrim (dims Zoom/Discord UI & faces outside!) */}
                {scanArea && !draftArea && (
                  <div
                    style={{
                      top: `${scanArea[0] / 10}%`,
                      left: `${scanArea[1] / 10}%`,
                      width: `${(scanArea[3] - scanArea[1]) / 10}%`,
                      height: `${(scanArea[2] - scanArea[0]) / 10}%`,
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
                    }}
                    className="absolute border-2 border-[#68D391] rounded-sm"
                  >
                    <span className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-medium bg-[#1E5245] text-white rounded-sm whitespace-nowrap leading-none">
                      監視エリア（ここだけ解析）
                    </span>
                  </div>
                )}

                {/* Draft area while dragging */}
                {draftArea && (
                  <div
                    style={{
                      top: `${Math.min(draftArea.y0, draftArea.y1) / 10}%`,
                      left: `${Math.min(draftArea.x0, draftArea.x1) / 10}%`,
                      width: `${Math.abs(draftArea.x1 - draftArea.x0) / 10}%`,
                      height: `${Math.abs(draftArea.y1 - draftArea.y0) / 10}%`,
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
                    }}
                    className="absolute border-2 border-dashed border-white rounded-sm"
                  />
                )}

                {lastRoiBox && (() => {
                  const fullRoi = projectSubBoxToParent(scanArea, lastRoiBox);
                  return (
                    <div
                      style={{
                        top: `${fullRoi[0] / 10}%`,
                        left: `${fullRoi[1] / 10}%`,
                        width: `${(fullRoi[3] - fullRoi[1]) / 10}%`,
                        height: `${(fullRoi[2] - fullRoi[0]) / 10}%`,
                      }}
                      className="absolute border-2 border-dashed border-[#F5C542] bg-[#F5C542]/10 rounded"
                    >
                      <span className="absolute -bottom-5 right-0 px-1.5 py-0.5 text-[10px] font-medium bg-[#1A1918]/85 text-[#F5C542] rounded-sm whitespace-nowrap leading-none">
                        検出した変化領域 (ROI)
                      </span>
                    </div>
                  );
                })()}

                {liveAnalysis?.items.map((item) => {
                  const fullBox = projectSubBoxToParent(scanArea, item.box_2d);
                  const [ymin, xmin, ymax, xmax] = fullBox;
                  const meta = CATEGORY_META[item.category];
                  return (
                    <div
                      key={item.id}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        width: `${(xmax - xmin) / 10}%`,
                        height: `${(ymax - ymin) / 10}%`,
                        borderColor: meta.color,
                      }}
                      className="absolute border-2 rounded-sm"
                    >
                      <span
                        style={{ backgroundColor: meta.color }}
                        className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] text-white rounded-sm whitespace-nowrap leading-none"
                      >
                        {[item.code, item.title].filter(Boolean).join(' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Idle Placeholder */}
            {sourceMode === 'screen' && !cameraActive && (
              <div className="text-center px-6 py-12 text-[#D5D1C8] flex flex-col items-center gap-3">
                <Monitor className="w-9 h-9 text-[#8A857A]" />
                <p className="text-[14px] max-w-[40ch] leading-relaxed">
                  「画面を選択して開始」を押すと、YouTube・Zoom・OBS・写真ウィンドウなど好きな画面をそのまま取り込んで解析できます。
                </p>
                <p className="text-[12px] text-[#9E9A90]">
                  ※ スクリーンショットをコピーして Ctrl+V / ⌘+V で貼り付けるだけでも即解析できます
                </p>
              </div>
            )}
            {sourceMode === 'camera' && !cameraActive && (
              <div className="text-center px-6 py-12 text-[#D5D1C8] flex flex-col items-center gap-3">
                <Camera className="w-9 h-9 text-[#8A857A]" />
                <p className="text-[14px]">
                  「カメラを起動」→「自動監視開始」で、必要な部分だけ超高速にAI解析します。
                </p>
              </div>
            )}
            {sourceMode === 'video' && !videoUrl && (
              <div className="text-center px-6 py-12 text-[#D5D1C8] flex flex-col items-center gap-3">
                <Film className="w-9 h-9 text-[#8A857A]" />
                <p className="text-[14px]">
                  動画ファイル（MP4 / WebM / MOV）を選んで、高速ハイブリッド解析できます。
                </p>
              </div>
            )}

            {/* Live streaming state */}
            {(analyzing || autoRunning) && (
              <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1A1918]/85 text-white text-[12px]">
                {analyzing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <span className="w-2 h-2 rounded-full bg-[#68D391] animate-pulse" />
                )}
                {statusLabel}
              </div>
            )}
          </div>

          {/* Quiet real execution breakdown */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#625F58] font-mono tabular-nums">
            <span>AI不要スキップ {counters.localSkipped}</span>
            <span aria-hidden="true">·</span>
            <span>AI不要削除 {counters.localRemoved}</span>
            <span aria-hidden="true">·</span>
            <span>局所ROI AI {counters.roiCalls}</span>
            <span aria-hidden="true">·</span>
            <span>全体AI {counters.fullCalls}</span>
          </div>
        </div>

        {/* Side Live Organized Tray */}
        <div className="bg-white rounded-xl border border-[#DFDDD5] p-4 flex flex-col gap-3 max-h-[68vh]">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#ECE9E1]">
            <div className="min-w-0">
              <h3 className="text-[14px] font-bold text-[#1A1918]">
                最新の認識結果
              </h3>
              <p className="text-[11.5px] text-[#625F58] font-mono tabular-nums">
                {lastUpdated
                  ? `${lastElapsedMs !== null ? `${lastElapsedMs < 1000 ? `${lastElapsedMs}ms` : `${(lastElapsedMs / 1000).toFixed(2)}秒`} · ` : ''}${liveAnalysis?.items.length || 0}件`
                  : 'まだ解析されていません'}
              </p>
              {diffSummary && (
                <p className="text-[11px] text-[#1E5245] truncate mt-0.5">
                  {diffSummary}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {liveAnalysis && (
                <button
                  type="button"
                  onClick={() => {
                    accumulatedItemsRef.current = [];
                    resetCvState();
                    setLiveAnalysis(null);
                    setDiffSummary('');
                    setStatusLabel('待機中');
                    setCounters({ localSkipped: 0, localRemoved: 0, roiCalls: 0, fullCalls: 0 });
                  }}
                  className="px-2 py-1 text-[11px] text-[#625F58] hover:text-[#9A3F32] transition-colors whitespace-nowrap"
                >
                  クリア
                </button>
              )}
              {liveAnalysis && (
                <button
                  type="button"
                  onClick={onOpenBoard}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium text-[#1E5245] hover:bg-[#EBF3F0] rounded-md transition-colors whitespace-nowrap"
                >
                  ボードへ
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {!liveAnalysis ? (
            <div className="py-10 text-center text-[12.5px] text-[#625F58] leading-relaxed">
              初回だけ全体をスキャンし、以降はブラウザ内CVで変化した場所だけを高速に解析します。
            </div>
          ) : (
            <div className="overflow-y-auto flex flex-col gap-2 pr-1">
              {liveAnalysis.items.map((item: DetectedItem) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2.5 p-1.5 rounded-lg bg-[#FAF9F6] border border-[#ECE9E1]"
                >
                  <div className="w-11 h-11 rounded bg-[#EAE7DF] flex items-center justify-center overflow-hidden shrink-0">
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
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] leading-none">
                      {item.code && (
                        <span className="font-mono font-semibold text-[#1A1918]">
                          {item.code}
                        </span>
                      )}
                      <span style={{ color: CATEGORY_META[item.category].color }}>
                        {CATEGORY_META[item.category].label}
                      </span>
                    </div>
                    <div className="text-[12.5px] font-semibold text-[#1A1918] truncate mt-0.5">
                      {item.title}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
