import type { BoardZone, CardCategory, DetectedItem } from '../types';

export interface CanonicalCard {
  code: string;
  title: string;
  category: CardCategory;
  summary: string;
  /** Fixed canonical map coordinates for location_map tiles */
  map_row?: number;
  map_col?: number;
  /** Known spot numbers printed on location tiles */
  spots?: string;
}

/**
 * アドベンチャーゲーム：火山島（KOSMOS）
 * 実プレイ盤面写真から確認済みの公式カード辞書＆固定マップ配置。
 * Geminiがコード・枠・傾きだけを爆速で返し、クライアント側で即座に名称・マップ座標・説明を補完する。
 */
export const VOLCANO_ISLAND_CATALOG: Record<string, CanonicalCard> = {
  // === メイン場所タイル (A〜M) ===
  L: {
    code: 'L',
    title: '宮殿の中庭',
    category: 'location_map',
    summary: '回廊に囲まれた広い中庭',
    spots: '841, 842, 843, 844, 845',
    map_row: 0,
    map_col: 1,
  },
  K: {
    code: 'K',
    title: '案内板の広場',
    category: 'location_map',
    summary: '地図ボードと人物がいる公園入口',
    spots: '901, 902, 903, 905, 907, 908',
    map_row: 0,
    map_col: 2,
  },
  J: {
    code: 'J',
    title: '遺跡の丘',
    category: 'location_map',
    summary: '石垣と黒い服の人物がいる高台',
    spots: '801, 802, 803, 804, 805',
    map_row: 1,
    map_col: 1,
  },
  I: {
    code: 'I',
    title: '天文台',
    category: 'location_map',
    summary: '山頂付近の白いドーム施設',
    spots: '701, 704, 705, 706, 708, 709',
    map_row: 1,
    map_col: 2,
  },
  M: {
    code: 'M',
    title: 'キャンプ場・ワゴン',
    category: 'location_map',
    summary: '夜のキャンプ地と停まったバン',
    spots: '941, 942, 943',
    map_row: 2,
    map_col: 0,
  },
  G: {
    code: 'G',
    title: '海岸の崖',
    category: 'location_map',
    summary: '海を望む岩場と人物',
    spots: '601, 602, 603, 604, 605, 606, 607',
    map_row: 2,
    map_col: 1,
  },
  F: {
    code: 'F',
    title: '丘の村',
    category: 'location_map',
    summary: '赤い屋根の家と緑の丘陵',
    spots: '501, 502, 504, 505, 506, 508',
    map_row: 2,
    map_col: 2,
  },
  E: {
    code: 'E',
    title: '教会の広場',
    category: 'location_map',
    summary: '時計塔と人物が見える広場',
    spots: '171, 172, 173, 174, 175, 176',
    map_row: 3,
    map_col: 2,
  },
  C: {
    code: 'C',
    title: '森の洞窟入口',
    category: 'location_map',
    summary: '鬱蒼とした森の岩穴',
    spots: '301, 302, 303, 304, 305',
    map_row: 4,
    map_col: 1,
  },
  A: {
    code: 'A',
    title: '車とサボテンの道',
    category: 'location_map',
    summary: 'クラシックカーとサボテンのある道',
    spots: '201, 202, 203, 204, 205',
    map_row: 4,
    map_col: 2,
  },
  H: {
    code: 'H',
    title: '海へ抜ける洞窟',
    category: 'location_map',
    summary: '岩の裂け目から海が見える場所',
    spots: '',
    map_row: 5,
    map_col: 1,
  },

  // === サブ場所タイル ===
  b1: {
    code: 'b1',
    title: 'サブ場所 b1',
    category: 'sub_location',
    summary: 'タイルE付近の小場所',
    spots: '751, 752, 753',
  },
  b2: {
    code: 'b2',
    title: 'サブ場所山札 b2',
    category: 'deck',
    summary: 'b2場所デッキ',
  },
  b3: {
    code: 'b3',
    title: '海岸の小島 b3',
    category: 'sub_location',
    summary: 'タイルC左の浜辺・入り江',
    spots: '451, 452, 453',
  },
  b4: {
    code: 'b4',
    title: 'サブ場所 b4',
    category: 'sub_location',
    summary: 'タイルF付近の小道',
    spots: '051, 052, 053',
  },
  c1: {
    code: 'c1',
    title: '室内・書斎 c1',
    category: 'sub_location',
    summary: 'タイルL上の部屋',
    spots: '461, 462',
  },
  c3: {
    code: 'c3',
    title: 'サブ場所 c3',
    category: 'sub_location',
    summary: 'タイルK右の場所',
    spots: '654, 655, 656',
  },
  c4: {
    code: 'c4',
    title: '室内 c4',
    category: 'sub_location',
    summary: 'タイルL左の部屋',
    spots: '851, 852, 853',
  },

  // === アイテム / 手がかり / 人物 / タスク / 状況 ===
  '16': {
    code: '16',
    title: '火山島デッキ (16)',
    category: 'deck',
    summary: 'アドベンチャーカード山札',
  },
  '17': {
    code: '17',
    title: 'ヘアピン',
    category: 'item',
    summary: '細い金属製のヘアピン',
  },
  '18': {
    code: '18',
    title: '洞窟の壁画（手がかり）',
    category: 'clue',
    summary: '石板・壁画の絵が描かれた手がかり',
  },
  '19': {
    code: '19',
    title: '青い羽根（手がかり）',
    category: 'clue',
    summary: '鮮やかな青い鳥の羽根',
  },
  '20': {
    code: '20',
    title: '装飾つきの容器',
    category: 'item',
    summary: '模様のある容器アイテム',
  },
  '22': {
    code: '22',
    title: '破れた新聞記事（手がかり）',
    category: 'clue',
    summary: '号外・新聞の切れ端',
  },
  '24': {
    code: '24',
    title: 'タコスの屋台（手がかり）',
    category: 'clue',
    summary: '屋台の写真・手がかりカード',
  },
  '27': {
    code: '27',
    title: '風の被害',
    category: 'status',
    summary: '強風による影響・ルール変更',
  },
  '29': {
    code: '29',
    title: 'サンダル（手がかり）',
    category: 'clue',
    summary: '遺されたサンダルの手がかり',
  },
  '33': {
    code: '33',
    title: 'タスク：カギを探し出せ！',
    category: 'task',
    summary: 'カギの捜索タスク',
  },
  '36': {
    code: '36',
    title: '点滴チューブ',
    category: 'item',
    summary: '透明な医療用チューブ',
  },
  '37': {
    code: '37',
    title: '赤ワインの瓶',
    category: 'item',
    summary: '藁で包まれたワイン瓶',
  },
  '38': {
    code: '38',
    title: 'タスク：情報を集めろ',
    category: 'task',
    summary: '調査タスクカード',
  },
  '40': {
    code: '40',
    title: '紙の切れ端（▽）',
    category: 'clue',
    summary: '三角記号が描かれた黒い紙片',
  },
  '43': {
    code: '43',
    title: '1切れの菓子パン',
    category: 'item',
    summary: 'ちぎった菓子パン',
  },
  '44': {
    code: '44',
    title: '加熱調理装置',
    category: 'item',
    summary: '箱付近の装置カード',
  },
  '45': {
    code: '45',
    title: '風力タービン',
    category: 'item',
    summary: '青い羽根の小型タービン',
  },
  '47': {
    code: '47',
    title: '手紙（手がかり）',
    category: 'clue',
    summary: '運転学校などに関する手紙',
  },
  '48': {
    code: '48',
    title: 'ミズ・ウィンストン',
    category: 'item',
    summary: '黄色い顔の置物アイテム',
  },
  '51': {
    code: '51',
    title: 'ホセ',
    category: 'character',
    summary: '場所や他のカードとは組み合わせられない人物カード',
  },
  '53': {
    code: '53',
    title: 'ビートル 53',
    category: 'status',
    summary: 'ガソリン残量あり。2つの場所へ移動可能（燃料×2）',
  },
  '54': {
    code: '54',
    title: '紙の切れ端（7）',
    category: 'clue',
    summary: '数字「7」が描かれた黒い紙片',
  },
  '57': {
    code: '57',
    title: '状況の変化',
    category: 'status',
    summary: '場所A・F・G・E等の数字に+90、Cに+40を適用するルールカード',
  },
  '62': {
    code: '62',
    title: 'テレサのメモ',
    category: 'clue',
    summary: '1日目〜3日目の試験記録が書かれたメモ',
  },
  '68': {
    code: '68',
    title: 'ガラスのピラミッド',
    category: 'item',
    summary: '透明な四角錐の置物',
  },
  '70': {
    code: '70',
    title: '油差し',
    category: 'item',
    summary: '緑色のオイル差し',
  },
  '71': {
    code: '71',
    title: '小型懐中電灯',
    category: 'item',
    summary: '赤と白の懐中電灯',
  },
  '74': {
    code: '74',
    title: '貴重な像',
    category: 'item',
    summary: '黄金色の顔の像',
  },
  '75': {
    code: '75',
    title: '偽造貨幣を隠した本',
    category: 'item',
    summary: '中をくり抜いた古書',
  },
  '76': {
    code: '76',
    title: '金貨',
    category: 'item',
    summary: '模様が刻まれた金色の硬貨',
  },
  '78': {
    code: '78',
    title: 'バール',
    category: 'item',
    summary: '赤い金属のてこ棒',
  },
  '81': {
    code: '81',
    title: 'SETIの電波望遠鏡',
    category: 'task',
    summary: '電波望遠鏡のメッセージ記録',
  },
  '82': {
    code: '82',
    title: 'オフェリアのメモ',
    category: 'clue',
    summary: 'オフェリアが残したメモ',
  },
  M2: {
    code: 'M2',
    title: '第2章',
    category: 'task',
    summary: 'シナリオ第2章カード',
  },
  M3: {
    code: 'M3',
    title: '第3章',
    category: 'task',
    summary: 'マニュエルとオフェリアの跡を追い情報を集める章',
  },
  M4: {
    code: 'M4',
    title: '第4章デッキ (M4)',
    category: 'deck',
    summary: '章カード山札 M4',
  },
  T2: {
    code: 'T2',
    title: 'タスク山札 (T2)',
    category: 'deck',
    summary: 'タスクカード山札 T2',
  },
  T3: {
    code: 'T3',
    title: '疑惑レベル',
    category: 'status',
    summary: '時計デザインの警戒度カウンター（レベル1 / 0）',
  },
  d1: {
    code: 'd1',
    title: 'デッキ d1',
    category: 'deck',
    summary: 'カード山札 d1',
  },
  i: {
    code: 'i',
    title: '情報・イベント山札 (i)',
    category: 'deck',
    summary: 'インフォメーション山札',
  },
};

export const VOLCANO_CHARACTER_NAMES: Record<string, string> = {
  サトー: 'キャラクター（サトー）',
  ジェローム: 'キャラクター（ジェローム）',
  キャティア: 'キャラクター（キャティア）',
  アマーナ: 'キャラクター（アマーナ）',
};

export const CANONICAL_MAP_TILES = ['L', 'K', 'J', 'I', 'M', 'G', 'F', 'E', 'C', 'A', 'H'];

export function computeZoneFromBox(box2d: [number, number, number, number]): BoardZone {
  const [ymin, xmin, ymax, xmax] = box2d;
  const cx = (xmin + xmax) / 2;
  const cy = (ymin + ymax) / 2;
  if (cy < 300) {
    return cx < 340 ? 'top_left' : cx > 660 ? 'top_right' : 'top';
  }
  if (cy > 700) {
    return cx < 340 ? 'bottom_left' : cx > 660 ? 'bottom_right' : 'bottom';
  }
  return cx < 290 ? 'left' : cx > 710 ? 'right' : 'map_center';
}

export function normalizeCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-mA-M]$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[b-dB-D]\d$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^[mMtT]\d$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[iI]$/.test(trimmed)) return 'i';
  return trimmed;
}

export function lookupVolcanoCard(rawCode: string, rawTitle = ''): CanonicalCard | null {
  const code = normalizeCode(rawCode);
  if (code && VOLCANO_ISLAND_CATALOG[code]) {
    return VOLCANO_ISLAND_CATALOG[code];
  }
  // Check exact title match for known characters
  const titleKey = rawTitle.trim();
  if (titleKey && VOLCANO_CHARACTER_NAMES[titleKey]) {
    return {
      code: '',
      title: titleKey,
      category: 'character',
      summary: VOLCANO_CHARACTER_NAMES[titleKey],
    };
  }
  return null;
}

export interface CompactDetection {
  c: string;
  k?: CardCategory;
  b: [number, number, number, number];
  r?: number;
  t?: string;
  m?: string[];
  n?: number;
}

/**
 * 爆速レスポンス(最小JSON)をクライアント側で即座に火山島フルデータへ補完する。
 */
export function expandCompactItems(compactList: CompactDetection[]): DetectedItem[] {
  const seenIds = new Set<string>();
  return compactList.map((entry, idx) => {
    const code = normalizeCode(entry.c || '');
    const canon = lookupVolcanoCard(code, entry.t || '');
    const category: CardCategory = canon?.category || entry.k || 'item';
    const title = canon?.title || entry.t?.trim() || (code ? `カード ${code}` : '未識別カード');
    const text = canon
      ? [canon.spots ? `場所番号: ${canon.spots}` : '', canon.summary].filter(Boolean).join('\n')
      : entry.t?.trim() && entry.t !== title
        ? entry.t.trim()
        : '';
    const box = entry.b;
    const zone: BoardZone =
      category === 'location_map' ? 'map_center' : computeZoneFromBox(box);

    let id = code ? `vi-${code}` : `vi-item-${idx + 1}`;
    if (seenIds.has(id)) {
      id = `${id}-${idx + 1}`;
    }
    seenIds.add(id);

    return {
      id,
      code: canon?.code ?? code,
      title,
      category,
      text,
      zone,
      box_2d: box,
      rotation_deg: Math.round(Number(entry.r) || 0),
      map_row: typeof canon?.map_row === 'number' ? canon.map_row : -1,
      map_col: typeof canon?.map_col === 'number' ? canon.map_col : -1,
      markers: Array.isArray(entry.m) ? entry.m.filter(Boolean) : [],
      count: Number.isFinite(Number(entry.n)) && Number(entry.n) > 0 ? Math.round(Number(entry.n)) : 1,
      confidence: canon ? 'high' : 'medium',
    };
  });
}

/**
 * ライブカメラのパン・差分スキャン時に既存カードと新規検出カードをマージする。
 */
export function mergeVolcanoItems(
  prevItems: DetectedItem[],
  nextItems: DetectedItem[],
): DetectedItem[] {
  const byKey = new Map<string, DetectedItem>();
  for (const p of prevItems) {
    const key = p.code ? `code:${p.code}` : `id:${p.id}`;
    byKey.set(key, p);
  }
  for (const n of nextItems) {
    const key = n.code ? `code:${n.code}` : `id:${n.id}`;
    const existing = byKey.get(key);
    byKey.set(key, {
      ...n,
      memo: existing?.memo,
      customPos: existing?.customPos,
    });
  }
  return Array.from(byKey.values());
}

export interface InventoryDiff {
  hasChange: boolean;
  added: string[];
  removed: string[];
  changed: string[];
}

function getInventoryKey(item: DetectedItem): string {
  if (item.code) return `code:${normalizeCode(item.code)}`;
  return `title:${item.title.trim()}`;
}

function getDisplayLabel(item: DetectedItem): string {
  return item.code ? `${item.code} ${item.title}` : item.title;
}

/**
 * カードの位置・傾き(box_2d, rotation_deg)は無視し、
 * 「カードの増減」「数量(count)」「上の駒・マーカー(markers)」の変化だけを判定する。
 */
export function diffVolcanoInventory(
  prevItems: DetectedItem[],
  nextItems: DetectedItem[],
  cumulativeMerge = false,
): InventoryDiff {
  const prevMap = new Map<string, { label: string; count: number; markers: string }>();
  for (const item of prevItems) {
    const key = getInventoryKey(item);
    const existing = prevMap.get(key);
    const markers = [...item.markers].sort().join(',');
    if (existing) {
      prevMap.set(key, {
        label: existing.label,
        count: existing.count + (item.count || 1),
        markers: existing.markers || markers,
      });
    } else {
      prevMap.set(key, {
        label: getDisplayLabel(item),
        count: item.count || 1,
        markers,
      });
    }
  }

  const nextMap = new Map<string, { label: string; count: number; markers: string }>();
  for (const item of nextItems) {
    const key = getInventoryKey(item);
    const existing = nextMap.get(key);
    const markers = [...item.markers].sort().join(',');
    if (existing) {
      nextMap.set(key, {
        label: existing.label,
        count: existing.count + (item.count || 1),
        markers: existing.markers || markers,
      });
    } else {
      nextMap.set(key, {
        label: getDisplayLabel(item),
        count: item.count || 1,
        markers,
      });
    }
  }

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const [key, nextVal] of nextMap.entries()) {
    const prevVal = prevMap.get(key);
    if (!prevVal) {
      added.push(nextVal.label);
    } else if (prevVal.count !== nextVal.count || prevVal.markers !== nextVal.markers) {
      changed.push(nextVal.label);
    }
  }

  if (!cumulativeMerge) {
    for (const [key, prevVal] of prevMap.entries()) {
      if (!nextMap.has(key)) {
        removed.push(prevVal.label);
      }
    }
  }

  return {
    hasChange: added.length > 0 || removed.length > 0 || changed.length > 0,
    added,
    removed,
    changed,
  };
}

