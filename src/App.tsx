import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import {
  Camera,
  Loader2,
  RotateCw,
  Upload,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import {
  SAMPLE_PHOTOS,
  type AnalysisMode,
  type AppView,
  type BoardAnalysis,
  type BoardLayoutMode,
  type CardDisplayMode,
  type DetectedItem,
  type SamplePhoto,
  type SavedSession,
} from './types';
import {
  expandCompactItems,
  type CompactDetection,
} from './data/volcanoIsland';
import {
  attachCropsToItems,
  cropCardFromImage,
  fileToDataUrl,
  loadImage,
  resizeImageToDataUrl,
  urlToDataUrl,
} from './utils/cropper';
import {
  deleteSessionFromDb,
  loadAllSessionsFromDb,
  saveSessionToDb,
} from './utils/storage';
import { OrganizedBoardView } from './components/OrganizedBoardView';
import { SourceOverlayView } from './components/SourceOverlayView';
import { InventoryListView } from './components/InventoryListView';
import { VolcanoDexView } from './components/VolcanoDexView';
import { CameraLiveView } from './components/CameraLiveView';
import { HistoryView } from './components/HistoryView';
import { CardInspectorModal } from './components/CardInspectorModal';

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'board', label: '整理ボード' },
  { id: 'source', label: '元写真' },
  { id: 'dex', label: '図鑑' },
  { id: 'list', label: '一覧' },
  { id: 'camera', label: 'キャプチャ' },
  { id: 'history', label: '履歴' },
];

export default function App() {
  const [view, setView] = useState<AppView>('board');
  const [layoutMode, setLayoutMode] = useState<BoardLayoutMode>('spatial');
  const [displayMode, setDisplayMode] = useState<CardDisplayMode>('both');
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('turbo');

  const [sessions, setSessions] = useState<SavedSession[]>([]);
  const [activeSession, setActiveSession] = useState<SavedSession | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStage, setAnalyzeStage] = useState('');
  const [pendingPreviewSrc, setPendingPreviewSrc] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadAllSessionsFromDb()
      .then((rows) => {
        setSessions(rows);
      })
      .catch(() => {
        // Ignore IndexedDB unavailable edge cases
      });
  }, []);

  const persistSession = useCallback(async (session: SavedSession) => {
    setSessions((prev) => {
      const rest = prev.filter((s) => s.id !== session.id);
      return [session, ...rest];
    });
    try {
      await saveSessionToDb(session);
    } catch {
      // Non-fatal quota/storage error
    }
  }, []);

  const runAnalysisOnDataUrl = useCallback(
    async (
      originalSrc: string,
      sourceName: string,
      sourceType: SavedSession['sourceType'],
      overrideMode?: AnalysisMode,
    ) => {
      const mode = overrideMode || analysisMode;
      setAnalyzing(true);
      setErrorMsg('');
      setPendingPreviewSrc(originalSrc);
      setAnalyzeStage(
        mode === 'turbo' ? '火山島盤面を爆速スキャン中...' : '火山島盤面を精密スキャン中...',
      );
      const clientStart = performance.now();

      try {
        const img = await loadImage(originalSrc);
        // High-res image kept strictly client-side for razor-sharp original card crops
        const storedImageSrc = resizeImageToDataUrl(img, 1800, 0.88);
        // Lightweight upload payload for ultra-fast Gemini vision detection
        const apiImageSrc = resizeImageToDataUrl(
          img,
          mode === 'turbo' ? 1024 : 1440,
          mode === 'turbo' ? 0.72 : 0.82,
        );
        const thumbnailUrl = resizeImageToDataUrl(img, 420, 0.68);

        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageDataUrl: apiImageSrc,
            mode,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || '盤面解析に失敗しました。');
        }

        const expandedItems = expandCompactItems(
          (data.compactItems || []) as CompactDetection[],
        );
        setAnalyzeStage('元のイラストを正立切り抜き中...');

        const { items: croppedItems, width, height } = await attachCropsToItems(
          storedImageSrc,
          expandedItems,
          true,
        );

        const elapsedMs = Math.round(performance.now() - clientStart);
        const mapCount = croppedItems.filter((i) => i.category === 'location_map').length;

        const completedSession: SavedSession = {
          id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: Date.now(),
          sourceName,
          sourceType,
          imageSrc: storedImageSrc,
          imageWidth: width,
          imageHeight: height,
          thumbnailUrl,
          analysis: {
            boardTitle: 'アドベンチャーゲーム：火山島',
            boardSummary: `マップ ${mapCount}枚 · 検出合計 ${croppedItems.length}件`,
            orientationAngle: 0,
            mapGridRows: 6,
            mapGridCols: 3,
            items: croppedItems,
            elapsedMs,
          },
        };

        setActiveSession(completedSession);
        setSelectedItemId(null);
        setView('board');
        await persistSession(completedSession);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : '画像の解析中にエラーが発生しました。',
        );
      } finally {
        setAnalyzing(false);
        setAnalyzeStage('');
        setPendingPreviewSrc(null);
      }
    },
    [analysisMode, persistSession],
  );

  const handleFileSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('JPEG・PNG・WebP 形式の画像を選択してください。');
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      await runAnalysisOnDataUrl(dataUrl, file.name, 'upload');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。');
    }
  };

  const handleSampleClick = async (sample: SamplePhoto) => {
    try {
      const dataUrl = await urlToDataUrl(sample.src);
      await runAnalysisOnDataUrl(dataUrl, sample.label, 'sample');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'サンプル画像の読み込みに失敗しました。');
    }
  };

  // Global Ctrl+V / Cmd+V screenshot paste support anywhere in the app
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            const label = `スクショ貼り付け ${new Date().toLocaleTimeString('ja-JP')}`;
            void fileToDataUrl(new File([blob], label, { type: blob.type })).then((url) =>
              runAnalysisOnDataUrl(url, label, 'upload'),
            );
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [runAnalysisOnDataUrl]);

  const handleUpdateSessionItems = useCallback(
    (updater: (items: DetectedItem[]) => DetectedItem[]) => {
      setActiveSession((prev) => {
        if (!prev) return prev;
        const next: SavedSession = {
          ...prev,
          analysis: {
            ...prev.analysis,
            items: updater(prev.analysis.items),
          },
        };
        void persistSession(next);
        return next;
      });
    },
    [persistSession],
  );

  const handleSaveItem = (updated: DetectedItem) => {
    handleUpdateSessionItems((items) =>
      items.map((item) => (item.id === updated.id ? updated : item)),
    );
  };

  const handleDeleteItem = (id: string) => {
    handleUpdateSessionItems((items) => items.filter((item) => item.id !== id));
    if (selectedItemId === id) setSelectedItemId(null);
  };

  const handleUpdateItemPos = (id: string, pos: { x: number; y: number }) => {
    handleUpdateSessionItems((items) =>
      items.map((item) => (item.id === id ? { ...item, customPos: pos } : item)),
    );
  };

  const handleResetPositions = () => {
    handleUpdateSessionItems((items) =>
      items.map((item) => {
        const copy = { ...item };
        delete copy.customPos;
        return copy;
      }),
    );
  };

  const handleAddManualBox = async (box2d: [number, number, number, number]) => {
    if (!activeSession) return;
    try {
      const img = await loadImage(activeSession.imageSrc);
      const cropUrl = cropCardFromImage(img, box2d, 0, 0.03, true, 520);
      const [ymin, xmin, ymax, xmax] = box2d;
      const cx = (xmin + xmax) / 2;
      const cy = (ymin + ymax) / 2;

      let zone: DetectedItem['zone'] = 'bottom';
      if (cy < 330) {
        zone = cx < 330 ? 'top_left' : cx > 670 ? 'top_right' : 'top';
      } else if (cy > 670) {
        zone = cx < 330 ? 'bottom_left' : cx > 670 ? 'bottom_right' : 'bottom';
      } else {
        zone = cx < 330 ? 'left' : cx > 670 ? 'right' : 'map_center';
      }

      const newItem: DetectedItem = {
        id: `manual-${Date.now()}`,
        code: '',
        title: '手動追加カード',
        category: 'item',
        text: '',
        zone,
        box_2d: box2d,
        rotation_deg: 0,
        map_row: -1,
        map_col: -1,
        markers: [],
        count: 1,
        confidence: 'high',
        manual: true,
        cropUrl,
      };

      handleUpdateSessionItems((items) => [...items, newItem]);
      setSelectedItemId(newItem.id);
    } catch {
      setErrorMsg('手動枠からの切り抜きに失敗しました。');
    }
  };

  const handleCameraFrameAnalyzed = useCallback(
    (payload: {
      imageSrc: string;
      imageWidth: number;
      imageHeight: number;
      analysis: BoardAnalysis;
      sourceType: 'camera' | 'video';
      sourceName: string;
    }) => {
      const nextSession: SavedSession = {
        id: `live-${Date.now()}`,
        createdAt: Date.now(),
        sourceName: payload.sourceName,
        sourceType: payload.sourceType,
        imageSrc: payload.imageSrc,
        imageWidth: payload.imageWidth,
        imageHeight: payload.imageHeight,
        thumbnailUrl: payload.imageSrc,
        analysis: payload.analysis,
      };
      setActiveSession(nextSession);
      void persistSession(nextSession);
    },
    [persistSession],
  );

  const handleDeleteSession = async (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSession?.id === id) {
      setActiveSession(null);
      setSelectedItemId(null);
    }
    try {
      await deleteSessionFromDb(id);
    } catch {
      // Ignore
    }
  };

  const handleDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void handleFileSelected(file);
    }
  };

  const selectedItem =
    activeSession?.analysis.items.find((i) => i.id === selectedItemId) || null;

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F4F3EF] text-[#1A1918]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Hidden global file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleFileSelected(file);
          }
          e.target.value = '';
        }}
      />

      {/* Top Navigation Bar — strict 3-zone contract */}
      <header className="sticky top-0 z-30 bg-[#F4F3EF]/95 backdrop-blur-sm border-b border-[#DFDDD5]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark (single text element) */}
          <button
            type="button"
            onClick={() => setView('board')}
            className="font-display text-[18px] font-bold tracking-tight text-[#1A1918] whitespace-nowrap shrink-0"
          >
            盤面スキャン
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-[13.5px] font-medium">
            {NAV_ITEMS.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#1E5245] text-[#1A1918]'
                      : 'border-transparent text-[#625F58] hover:text-[#1A1918]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={analyzing}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-medium text-white bg-[#1E5245] hover:bg-[#174036] rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              写真を選ぶ
            </button>
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <nav className="flex md:hidden items-center gap-1 px-3 pb-2 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#1E5245] text-white'
                    : 'text-[#625F58] hover:bg-[#E7E4DC]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {errorMsg && (
          <div className="mb-5 flex items-start gap-2.5 px-4 py-3 rounded-lg bg-[#F7ECEA] border border-[#E5C5BF] text-[#9A3F32] text-[13.5px]">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="flex-1">{errorMsg}</div>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="text-[12px] font-medium underline shrink-0"
            >
              閉じる
            </button>
          </div>
        )}

        {/* Analyzing Progress Overlay Banner */}
        {analyzing && (
          <div className="bg-white rounded-xl border border-[#DFDDD5] p-6 sm:p-10 mb-6 flex flex-col md:flex-row items-center gap-6">
            {pendingPreviewSrc && (
              <div className="w-full md:w-[260px] aspect-[4/3] rounded-lg overflow-hidden bg-[#EAE7DF] shrink-0">
                <img
                  src={pendingPreviewSrc}
                  alt="解析中の写真"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="flex-1 flex flex-col gap-2 text-center md:text-left">
              <div className="inline-flex items-center justify-center md:justify-start gap-2 text-[#1E5245] font-semibold text-[15px]">
                <Loader2 className="w-5 h-5 animate-spin" />
                {analyzeStage || '盤面を解析しています...'}
              </div>
              <p className="text-[13.5px] text-[#625F58] leading-relaxed">
                場所タイル・カード・山札の位置と傾きを読み取り、元のイラストをそのまま正立させて整理ボードを作成しています。
              </p>
            </div>
          </div>
        )}

        {/* Routed Views */}
        {view === 'camera' ? (
          <CameraLiveView
            onFrameAnalyzed={handleCameraFrameAnalyzed}
            onOpenBoard={() => setView('board')}
          />
        ) : view === 'history' ? (
          <HistoryView
            sessions={sessions}
            activeSessionId={activeSession?.id || null}
            onSelectSession={(session) => {
              setActiveSession(session);
              setSelectedItemId(null);
              setView('board');
            }}
            onDeleteSession={handleDeleteSession}
          />
        ) : view === 'dex' ? (
          <VolcanoDexView
            detectedItems={activeSession?.analysis.items || []}
            onSelectItem={(item) => setSelectedItemId(item.id)}
          />
        ) : !activeSession && !analyzing ? (
          /* Clean First-Visit Landing / Upload Workspace */
          <div className="flex flex-col gap-10 py-2">
            <section className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-8 items-stretch">
              <div className="flex flex-col justify-center gap-5">
                <h1 className="font-display text-[32px] sm:text-[42px] font-bold tracking-tight leading-[1.2] text-[#1A1918] text-balance">
                  火山島の盤面を、
                  <br />
                  一瞬で整った地図と一覧に。
                </h1>
                <p className="text-[15.5px] text-[#4F4C46] leading-[1.7] max-w-[54ch]">
                  アドベンチャーゲーム「火山島」専用の高速スキャナーです。内蔵のカード辞書と固定マップ座標(A〜M)でコード番号だけを最小トークン解析し、元のイラストを切り抜いて即座に正立整理します。
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-[14px] font-medium text-white bg-[#1E5245] hover:bg-[#174036] rounded-md transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4" />
                    写真を爆速解析
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('camera')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-[14px] font-medium text-[#1A1918] bg-white border border-[#D8D4CA] hover:bg-[#EAE7DF] rounded-md transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    画面キャプチャ・カメラ
                  </button>
                  <div className="inline-flex items-center p-1 bg-[#E7E4DC] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setAnalysisMode('turbo')}
                      className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        analysisMode === 'turbo'
                          ? 'bg-white text-[#1A1918] shadow-sm'
                          : 'text-[#625F58] hover:text-[#1A1918]'
                      }`}
                    >
                      爆速モード
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalysisMode('detailed')}
                      className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        analysisMode === 'detailed'
                          ? 'bg-white text-[#1A1918] shadow-sm'
                          : 'text-[#625F58] hover:text-[#1A1918]'
                      }`}
                    >
                      精密モード
                    </button>
                  </div>
                </div>

                <p className="text-[12.5px] text-[#625F58]">
                  対応: JPEG / PNG / WebP · ドラッグ＆ドロップ · スクショ貼り付け（Ctrl+V / ⌘+V）· 画面共有
                </p>
              </div>

              {/* Drop Zone Card */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`board-mat-surface rounded-xl border-2 border-dashed p-6 sm:p-8 flex flex-col items-center justify-center gap-3 text-center transition-colors min-h-[260px] ${
                  dragOver
                    ? 'border-[#1E5245] bg-[#EBF3F0]'
                    : 'border-[#C7C2B5] hover:border-[#1E5245]/70'
                }`}
              >
                <div className="w-12 h-12 rounded-full bg-white border border-[#DFDDD5] flex items-center justify-center text-[#1E5245]">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="text-[15px] font-semibold text-[#1A1918]">
                  ここに盤面写真をドロップ
                </div>
                <p className="text-[13px] text-[#625F58] max-w-[30ch]">
                  斜め撮影・逆さ向きのカード・お菓子や手足が写ったままでも解析できます。
                </p>
              </button>
            </section>

            {/* Sample Photos from User's Uploaded Set */}
            <section className="flex flex-col gap-4 pt-6 border-t border-[#DFDDD5]">
              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <h2 className="text-[18px] font-bold text-[#1A1918]">
                    サンプル写真ですぐ試す
                  </h2>
                  <p className="text-[13px] text-[#625F58] mt-0.5">
                    クリックすると実際の画像を読み込み、そのまま配置・イラスト・テキストの解析を実行します。
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {SAMPLE_PHOTOS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleSampleClick(sample)}
                    className="group text-left bg-white rounded-xl border border-[#DFDDD5] hover:border-[#1E5245] overflow-hidden flex flex-col transition-colors"
                  >
                    <div className="aspect-[4/3] w-full bg-[#EAE7DF] overflow-hidden">
                      <img
                        src={sample.src}
                        alt={sample.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-3.5 flex flex-col gap-1 flex-1">
                      <h3 className="text-[13.5px] font-bold text-[#1A1918] leading-snug">
                        {sample.label}
                      </h3>
                      <p className="text-[12px] text-[#625F58] leading-relaxed">
                        {sample.description}
                      </p>
                      <div className="mt-auto pt-2 inline-flex items-center gap-1 text-[12px] font-medium text-[#1E5245]">
                        解析して整理
                        <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        ) : activeSession ? (
          <div className="flex flex-col gap-6">
            {view === 'board' && (
              <OrganizedBoardView
                analysis={activeSession.analysis}
                selectedId={selectedItemId}
                layoutMode={layoutMode}
                displayMode={displayMode}
                onLayoutModeChange={setLayoutMode}
                onDisplayModeChange={setDisplayMode}
                onSelectItem={(item) => setSelectedItemId(item.id)}
                onUpdateItemPos={handleUpdateItemPos}
                onResetPositions={handleResetPositions}
                imageWidth={activeSession.imageWidth}
                imageHeight={activeSession.imageHeight}
              />
            )}

            {view === 'source' && (
              <SourceOverlayView
                imageSrc={activeSession.imageSrc}
                items={activeSession.analysis.items}
                selectedId={selectedItemId}
                onSelectItem={(item) => setSelectedItemId(item.id)}
                onAddManualBox={handleAddManualBox}
              />
            )}

            {view === 'list' && (
              <InventoryListView
                analysis={activeSession.analysis}
                onSelectItem={(item) => setSelectedItemId(item.id)}
              />
            )}
          </div>
        ) : null}
      </main>

      {/* Quiet Footer with useful actions */}
      {activeSession && !analyzing && (
        <footer className="border-t border-[#DFDDD5] bg-[#FAF9F6]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#625F58]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="truncate font-medium text-[#3C3934]">
                {activeSession.sourceName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {new Date(activeSession.createdAt).toLocaleString('ja-JP')}
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void runAnalysisOnDataUrl(
                    activeSession.imageSrc,
                    activeSession.sourceName,
                    activeSession.sourceType,
                    'turbo',
                  )
                }
                className="inline-flex items-center gap-1 hover:text-[#1A1918] transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5" />
                爆速で再解析
              </button>
              <button
                type="button"
                onClick={() =>
                  void runAnalysisOnDataUrl(
                    activeSession.imageSrc,
                    activeSession.sourceName,
                    activeSession.sourceType,
                    'detailed',
                  )
                }
                className="hover:text-[#1A1918] transition-colors whitespace-nowrap"
              >
                精密で再解析
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSession(null);
                  setSelectedItemId(null);
                  setView('board');
                }}
                className="hover:text-[#1A1918] transition-colors whitespace-nowrap"
              >
                トップへ戻る
              </button>
            </div>
          </div>
        </footer>
      )}

      {/* Drag Overlay */}
      {dragOver && (
        <div className="fixed inset-0 z-50 bg-[#1E5245]/15 backdrop-blur-[1px] pointer-events-none flex items-center justify-center p-6">
          <div className="bg-white rounded-xl border-2 border-dashed border-[#1E5245] px-8 py-6 text-center shadow-lg">
            <p className="text-[16px] font-bold text-[#1E5245]">
              ドロップして盤面を解析
            </p>
          </div>
        </div>
      )}

      {/* Card Detail & Rotation/OCR Inspector Modal */}
      {selectedItem && activeSession && (
        <CardInspectorModal
          item={selectedItem}
          sourceImageSrc={activeSession.imageSrc}
          onClose={() => setSelectedItemId(null)}
          onSave={handleSaveItem}
          onDelete={handleDeleteItem}
        />
      )}
    </div>
  );
}
