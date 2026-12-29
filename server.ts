import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 16 * 1024 * 1024;

const VALID_CATEGORIES = new Set([
  'location_map',
  'sub_location',
  'item',
  'clue',
  'character',
  'task',
  'status',
  'deck',
  'token_cluster',
]);

// Reuse a single Gemini client instance across requests for zero init overhead
let cachedClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY が設定されていません。Settings > Secrets を確認してください。');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function parseDataUrl(input: unknown): { mimeType: string; data: string } | null {
  if (typeof input !== 'string' || input.length < 20 || input.length > MAX_BASE64_LENGTH) {
    return null;
  }
  const match = input.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return null;
  }
  const mimeType = match[1];
  const data = match[2];
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return null;
  }
  return { mimeType, data };
}

function extractGeminiErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 500, message: raw };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'APIの利用上限に達しました。しばらく待ってから再度お試しください。',
    };
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'APIキーが無効または権限不足です。Settings > Secrets を確認してください。',
    };
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: '解析モデルが見つかりません。時間をおいて再度お試しください。',
    };
  }
  return { status: 500, message: `画像解析エラー: ${raw.slice(0, 180)}` };
}

function clamp(num: number, min: number, max: number): number {
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, num));
}

function sanitizeCompactItems(raw: any): any[] {
  const list = Array.isArray(raw?.items) ? raw.items : [];
  return list
    .map((entry: any) => {
      const boxRaw = Array.isArray(entry?.b) ? entry.b : null;
      if (!boxRaw || boxRaw.length !== 4) return null;

      let ymin = clamp(Number(boxRaw[0]), 0, 1000);
      let xmin = clamp(Number(boxRaw[1]), 0, 1000);
      let ymax = clamp(Number(boxRaw[2]), 0, 1000);
      let xmax = clamp(Number(boxRaw[3]), 0, 1000);
      if (ymax < ymin) [ymin, ymax] = [ymax, ymin];
      if (xmax < xmin) [xmin, xmax] = [xmax, xmin];
      if (ymax - ymin < 6 || xmax - xmin < 6) return null;

      const out: Record<string, unknown> = {
        c: typeof entry?.c === 'string' ? entry.c.trim().slice(0, 12) : '',
        b: [Math.round(ymin), Math.round(xmin), Math.round(ymax), Math.round(xmax)],
        r: Math.round(clamp(Number(entry?.r ?? 0), -180, 180)),
      };

      if (typeof entry?.k === 'string' && VALID_CATEGORIES.has(entry.k)) {
        out.k = entry.k;
      }
      if (typeof entry?.t === 'string' && entry.t.trim()) {
        out.t = entry.t.trim().slice(0, 48);
      }
      if (Array.isArray(entry?.m) && entry.m.length > 0) {
        const cleanM = entry.m
          .filter((v: unknown) => typeof v === 'string' && v.trim())
          .map((v: string) => v.trim().slice(0, 24))
          .slice(0, 8);
        if (cleanM.length > 0) out.m = cleanM;
      }
      if (Number.isFinite(Number(entry?.n)) && Number(entry.n) > 1) {
        out.n = Math.round(clamp(Number(entry.n), 2, 999));
      }
      return out;
    })
    .filter(Boolean);
}

/**
 * 超軽量JSONスキーマ（火山島専用）:
 * 既知の火山島カード辞書をクライアント側で補完するため、
 * Geminiはコード(c)・枠(b)・傾き(r)だけを最小トークンで返す → 3〜5倍高速化！
 */
const TURBO_VOLCANO_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          c: {
            type: 'string',
            description:
              'Printed code: A,C,E,F,G,H,I,J,K,L,M, b1,b2,b3,b4,c1,c3,c4,d1, M2,M3,M4,T2,T3,i, or card number 16..99. Empty if no code (e.g. character portrait).',
          },
          b: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Tight [ymin,xmin,ymax,xmax] 0..1000 in original photo.',
          },
          r: {
            type: 'integer',
            description:
              'Clockwise tilt degrees (-180..180) from upright (0=upright, 180=upside-down, 90=top points right, -90=top points left).',
          },
          k: {
            type: 'string',
            enum: [
              'location_map',
              'sub_location',
              'item',
              'clue',
              'character',
              'task',
              'status',
              'deck',
              'token_cluster',
            ],
            description: 'Optional: only needed if c is empty or unknown.',
          },
          t: {
            type: 'string',
            description:
              'Optional: short Japanese name ONLY for cards without code (サトー,ジェローム,キャティア,アマーナ,トークン群) or unseen card numbers.',
          },
          m: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional: short pawns/tokens resting on this tile (e.g. 青ポーン,×).',
          },
          n: {
            type: 'integer',
            description: 'Optional: count if stack/token cluster > 1.',
          },
        },
        required: ['c', 'b', 'r'],
      },
    },
  },
  required: ['items'],
};

const VOLCANO_SYSTEM_INSTRUCTION = `ボードゲーム「アドベンチャーゲーム：火山島」専用の超高速カード検出器。
出力は最小JSONのみ。カード説明文や長文書き起こしは絶対に生成しないこと（クライアント側で公式辞書補完する）。

対象コード:
- 場所タイル: A,C,E,F,G,H,I,J,K,L,M (大判)
- サブ場所: b1,b2,b3,b4,c1,c3,c4
- 山札: 16,M4,T2,d1,i,b2
- 章・状況: M2,M3,T3(疑惑レベル),27,53,57
- 数字カード: 17,18,19,20,22,24,29,33,36,37,38,40,43,44,45,47,48,51,54,62,68,70,71,74,75,76,78,81,82 ほか
- 番号なし人物: c="" として t に「サトー」「ジェローム」「キャティア」「アマーナ」など
- トークン群: c="" として k="token_cluster", t="トークン群", n=個数目安

ルール:
- お菓子・袋・ゴミ・手足・スマホ・箱など非ゲーム物は無視。
- b は元画像座標のタイトな [ymin,xmin,ymax,xmax] (0..1000)。
- r は正立から時計回りの角度 (-180..180)。上下逆=180、右向き=90、左向き=-90。
- 駒が乗っているタイルだけ m を付ける。`;

const REFINE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    code: { type: 'string' },
    title: { type: 'string' },
    category: {
      type: 'string',
      enum: [
        'location_map',
        'sub_location',
        'item',
        'clue',
        'character',
        'task',
        'status',
        'deck',
        'token_cluster',
      ],
    },
    text: { type: 'string' },
    markers: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['code', 'title', 'category', 'text', 'markers'],
};

const app = express();
app.use(express.json({ limit: '16mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, game: 'volcano-island' });
});

app.post('/api/analyze', async (req, res) => {
  const startedAt = Date.now();
  try {
    const parsed = parseDataUrl(req.body?.imageDataUrl);
    if (!parsed) {
      res.status(400).json({ error: '有効な画像データ (JPEG / PNG / WebP) を送信してください。' });
      return;
    }

    const mode =
      req.body?.mode === 'detailed'
        ? 'detailed'
        : req.body?.mode === 'roi'
          ? 'roi'
          : 'turbo';
    const ai = getGeminiClient();

    const promptText =
      mode === 'roi'
        ? '盤面のうち変化があった局所拡大領域です。この領域内に写っている火山島カード・タイル・山札（端が切れていても判別できるものを含む）だけを c, b, r (必要なら k, t, m, n) で最小JSONで返してください。背景の床や机だけなら items: [] を返してください。'
        : mode === 'detailed'
          ? '写っている火山島の全カード・場所タイル・山札・トークンを漏れなく c, b, r (必要に応じて k, t, m, n) で返してください。'
          : '火山島の主要カード・場所タイル・山札の c, b, r を高速に返してください。';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: VOLCANO_SYSTEM_INSTRUCTION,
      input: [
        {
          type: 'image',
          mime_type: parsed.mimeType,
          data: parsed.data,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      generation_config: {
        // Turbo and ROI modes use minimal thinking for lowest latency; detailed uses low
        thinking_level: mode === 'detailed' ? 'low' : 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: TURBO_VOLCANO_SCHEMA,
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      res.status(502).json({ error: '解析結果が空でした。もう一度お試しください。' });
      return;
    }

    let rawResult: unknown;
    try {
      rawResult = JSON.parse(jsonText);
    } catch {
      res.status(502).json({ error: '解析結果のJSON読み取りに失敗しました。再度お試しください。' });
      return;
    }

    const compactItems = sanitizeCompactItems(rawResult);
    res.json({
      compactItems,
      elapsedMs: Date.now() - startedAt,
      mode,
    });
  } catch (err) {
    console.error('[api/analyze]', err);
    const { status, message } = extractGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/refine-card', async (req, res) => {
  try {
    const parsed = parseDataUrl(req.body?.imageDataUrl);
    if (!parsed) {
      res.status(400).json({ error: '有効な切り抜き画像データを送信してください。' });
      return;
    }

    const ai = getGeminiClient();

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        '「アドベンチャーゲーム：火山島」のカード1枚を精密にOCRするアシスタントです。見えているカード番号/コード、日本語タイトル、カテゴリ、本文テキスト、上の駒を正確にJSONで返してください。読めない文字は推測しないでください。',
      input: [
        {
          type: 'image',
          mime_type: parsed.mimeType,
          data: parsed.data,
        },
        {
          type: 'text',
          text: 'この火山島カード1枚の詳細を読み取ってください。',
        },
      ],
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: REFINE_RESPONSE_SCHEMA,
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      res.status(502).json({ error: '読み取り結果が空でした。' });
      return;
    }

    const raw = JSON.parse(jsonText);
    res.json({
      code: typeof raw?.code === 'string' ? raw.code.trim().slice(0, 16) : '',
      title: typeof raw?.title === 'string' ? raw.title.trim().slice(0, 80) : '',
      category: VALID_CATEGORIES.has(raw?.category) ? raw.category : 'item',
      text: typeof raw?.text === 'string' ? raw.text.trim().slice(0, 600) : '',
      markers: Array.isArray(raw?.markers)
        ? raw.markers
            .filter((m: unknown) => typeof m === 'string' && m.trim())
            .map((m: string) => m.trim().slice(0, 40))
        : [],
    });
  } catch (err) {
    console.error('[api/refine-card]', err);
    const { status, message } = extractGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const assetsDir = path.resolve(__dirname, 'public');
    if (fs.existsSync(assetsDir)) {
      app.use(express.static(assetsDir));
    }
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`火山島スキャン server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
