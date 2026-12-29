export type CardCategory =
  | 'location_map'
  | 'sub_location'
  | 'item'
  | 'clue'
  | 'character'
  | 'task'
  | 'status'
  | 'deck'
  | 'token_cluster';

export type BoardZone =
  | 'map_center'
  | 'top_left'
  | 'top'
  | 'top_right'
  | 'left'
  | 'right'
  | 'bottom_left'
  | 'bottom'
  | 'bottom_right';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type AnalysisMode = 'turbo' | 'detailed';

export type AppView = 'board' | 'source' | 'list' | 'dex' | 'camera' | 'history';

export type BoardLayoutMode = 'spatial' | 'exact' | 'grouped';

export type CardDisplayMode = 'both' | 'image' | 'text';

export interface DetectedItem {
  id: string;
  code: string;
  title: string;
  category: CardCategory;
  text: string;
  zone: BoardZone;
  /** [ymin, xmin, ymax, xmax] normalized to 0..1000 in the original image */
  box_2d: [number, number, number, number];
  /** Current clockwise tilt in degrees from upright (-180..180) */
  rotation_deg: number;
  /** Optional relative grid row for location_map tiles (-1 if not on main map) */
  map_row: number;
  /** Optional relative grid col for location_map tiles (-1 if not on main map) */
  map_col: number;
  /** Optional tokens/pawns/numbers resting on this tile */
  markers: string[];
  /** Optional item/token count for stacks or clusters */
  count: number;
  confidence: ConfidenceLevel;
  /** Optional user-added personal memo */
  memo?: string;
  /** Optional custom exact position override (0..100% canvas) */
  customPos?: { x: number; y: number };
  /** True if manually drawn/added by user */
  manual?: boolean;
  /** Client-computed cropped original illustration (data URL) */
  cropUrl?: string;
}

export interface BoardAnalysis {
  boardTitle: string;
  boardSummary: string;
  orientationAngle: number;
  mapGridRows: number;
  mapGridCols: number;
  items: DetectedItem[];
  elapsedMs?: number;
}

export interface SavedSession {
  id: string;
  createdAt: number;
  sourceName: string;
  sourceType: 'upload' | 'sample' | 'camera' | 'video';
  /** Compressed full image data URL (or URL string for built-in samples) */
  imageSrc: string;
  imageWidth: number;
  imageHeight: number;
  analysis: BoardAnalysis;
  thumbnailUrl?: string;
}

export interface SamplePhoto {
  id: string;
  label: string;
  description: string;
  src: string;
}

export const SAMPLE_PHOTOS: SamplePhoto[] = [
  {
    id: 'sample-floor',
    label: 'フローリング俯瞰（拡張マップ）',
    description: '場所タイル A〜M、アイテム・メモ・山札が整列した全体写真',
    src: '/assets/aistudio/IMG_1614_d2fc150e.jpeg',
  },
  {
    id: 'sample-rug',
    label: 'ラグ盤面（斜め・逆さカード混在）',
    description: 'カードが上下左右に傾き、トークンも散らばった実プレイ写真',
    src: '/assets/aistudio/IMG_1618_4e330a43.jpeg',
  },
  {
    id: 'sample-table',
    label: '木目テーブル（斜め撮影・駒あり）',
    description: 'パース付きの写真。キャラクター駒や「疑惑レベル」付き',
    src: '/assets/aistudio/IMG_1616_6f9a29ed.jpeg',
  },
  {
    id: 'sample-messy',
    label: 'お菓子混在・遠景ショット',
    description: '袋や飲み物・人などの背景ノイズを除いて盤面だけ整理するテスト',
    src: '/assets/aistudio/IMG_1613_292460e9.jpeg',
  },
];

export const CATEGORY_META: Record<
  CardCategory,
  { label: string; color: string; bgSoft: string; border: string }
> = {
  location_map: {
    label: 'マップ場所',
    color: '#1E5245',
    bgSoft: '#EBF3F0',
    border: '#1E5245',
  },
  sub_location: {
    label: 'サブ場所',
    color: '#2B6170',
    bgSoft: '#ECF3F5',
    border: '#2B6170',
  },
  item: {
    label: 'アイテム',
    color: '#8B5E2A',
    bgSoft: '#F6F0E8',
    border: '#8B5E2A',
  },
  clue: {
    label: '手がかり',
    color: '#734B69',
    bgSoft: '#F3EDF2',
    border: '#734B69',
  },
  character: {
    label: '人物',
    color: '#2F4D7A',
    bgSoft: '#ECF0F6',
    border: '#2F4D7A',
  },
  task: {
    label: 'タスク・章',
    color: '#5C5449',
    bgSoft: '#F1EFEA',
    border: '#5C5449',
  },
  status: {
    label: '状況・ルール',
    color: '#9A3F32',
    bgSoft: '#F7ECEA',
    border: '#9A3F32',
  },
  deck: {
    label: '山札',
    color: '#3B3D42',
    bgSoft: '#ECECED',
    border: '#3B3D42',
  },
  token_cluster: {
    label: 'トークン',
    color: '#3E6E78',
    bgSoft: '#EDF4F5',
    border: '#3E6E78',
  },
};

export const ZONE_LABELS: Record<BoardZone, string> = {
  map_center: '中央マップ',
  top_left: '左上',
  top: '上',
  top_right: '右上',
  left: '左',
  right: '右',
  bottom_left: '左下',
  bottom: '下',
  bottom_right: '右下',
};
