import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 3000);
const UPLOAD_DIR = '/tmp/kliprasio_uploads';
const EXPORT_DIR = '/tmp/kliprasio_exports';

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(EXPORT_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const id = crypto.randomUUID();
    const ext = path.extname(file.originalname) || '.mp4';
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 250 * 1024 * 1024 },
});

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING: Kunci API Gemini belum tersedia di environment server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractYoutubeId(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
        const candidate = parts[1];
        return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

const clipAnalysisSchema = {
  type: Type.OBJECT,
  properties: {
    estimatedDuration: {
      type: Type.NUMBER,
      description: 'Total video duration in seconds.',
    },
    clips: {
      type: Type.ARRAY,
      description: '4 to 6 best short-form clip segments extracted from the video.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Short, punchy Indonesian clip title (max 60 chars).',
          },
          hookQuote: {
            type: Type.STRING,
            description: 'Opening hook sentence or main quote for the clip.',
          },
          startTime: {
            type: Type.NUMBER,
            description: 'Clip start timestamp in seconds.',
          },
          endTime: {
            type: Type.NUMBER,
            description: 'Clip end timestamp in seconds.',
          },
          recommendedPlatform: {
            type: Type.STRING,
            description: 'One of: tiktok, reels, ig_feed, square, youtube',
          },
          recommendedRatio: {
            type: Type.STRING,
            description: 'One of: 9:16, 4:5, 1:1, 16:9',
          },
          recommendedFraming: {
            type: Type.STRING,
            description: 'One of: smart_crop, blur_fill, fit_dark',
          },
          focusX: {
            type: Type.NUMBER,
            description: 'Horizontal subject focus percentage from 0 (left) to 100 (right), typically 50.',
          },
          summary: {
            type: Type.STRING,
            description: 'Why this segment works well for short-form retention, in Indonesian (1 sentence).',
          },
          captions: {
            type: Type.ARRAY,
            description: 'Synchronized caption segments relative to clip startTime (offset 0 to clip duration).',
            items: {
              type: Type.OBJECT,
              properties: {
                startOffset: { type: Type.NUMBER },
                endOffset: { type: Type.NUMBER },
                text: { type: Type.STRING },
              },
              required: ['startOffset', 'endOffset', 'text'],
            },
          },
        },
        required: [
          'title',
          'hookQuote',
          'startTime',
          'endTime',
          'recommendedPlatform',
          'recommendedRatio',
          'recommendedFraming',
          'focusX',
          'summary',
          'captions',
        ],
      },
    },
  },
  required: ['estimatedDuration', 'clips'],
};

interface RawClip {
  title?: string;
  hookQuote?: string;
  startTime?: number;
  endTime?: number;
  recommendedPlatform?: string;
  recommendedRatio?: string;
  recommendedFraming?: string;
  focusX?: number;
  summary?: string;
  captions?: Array<{ startOffset?: number; endOffset?: number; text?: string }>;
}

function normalizeClips(rawClips: RawClip[], maxDuration: number, defaultPlatform: string) {
  const safeDuration = Math.max(30, maxDuration || 180);
  const validPlatforms = new Set(['tiktok', 'reels', 'ig_feed', 'square', 'youtube']);
  const validRatios = new Set(['9:16', '4:5', '1:1', '16:9']);
  const validFramings = new Set(['smart_crop', 'blur_fill', 'fit_dark']);

  return (rawClips || []).slice(0, 8).map((c, idx) => {
    let start = Math.max(0, Number(c.startTime ?? idx * 25));
    let end = Number(c.endTime ?? start + 30);
    if (start >= safeDuration - 5) {
      start = Math.max(0, safeDuration - 35);
    }
    if (end <= start + 5) {
      end = Math.min(safeDuration, start + 30);
    }
    if (end > safeDuration) {
      end = safeDuration;
    }
    const clipLen = Math.max(5, end - start);

    const platform = validPlatforms.has(String(c.recommendedPlatform))
      ? String(c.recommendedPlatform)
      : defaultPlatform;

    const ratio = validRatios.has(String(c.recommendedRatio))
      ? String(c.recommendedRatio)
      : platform === 'ig_feed'
        ? '4:5'
        : platform === 'square'
          ? '1:1'
          : platform === 'youtube'
            ? '16:9'
            : '9:16';

    const framing = validFramings.has(String(c.recommendedFraming))
      ? String(c.recommendedFraming)
      : 'smart_crop';

    const focusX = Math.min(100, Math.max(0, Number(c.focusX ?? 50)));

    const captions = (c.captions || [])
      .filter((cap) => cap && typeof cap.text === 'string' && cap.text.trim().length > 0)
      .map((cap, capIdx) => {
        const sOff = Math.max(0, Math.min(clipLen - 0.5, Number(cap.startOffset ?? capIdx * 3)));
        const eOff = Math.max(sOff + 0.5, Math.min(clipLen, Number(cap.endOffset ?? sOff + 3)));
        return {
          id: `cap-${idx}-${capIdx}-${crypto.randomUUID().slice(0, 6)}`,
          startOffset: Number(sOff.toFixed(1)),
          endOffset: Number(eOff.toFixed(1)),
          text: String(cap.text).trim(),
        };
      });

    if (captions.length === 0) {
      captions.push({
        id: `cap-${idx}-0`,
        startOffset: 0,
        endOffset: Math.min(4, clipLen),
        text: String(c.hookQuote || c.title || 'Momen utama klip'),
      });
    }

    return {
      id: `clip-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      title: String(c.title || `Klip #${idx + 1}`).slice(0, 90),
      hookQuote: String(c.hookQuote || ''),
      startTime: Math.round(start),
      endTime: Math.round(end),
      recommendedPlatform: platform,
      recommendedRatio: ratio,
      recommendedFraming: framing,
      focusX: Math.round(focusX),
      summary: String(c.summary || 'Segmen potensial dengan alur pembuka yang kuat.'),
      captions,
    };
  });
}

function getRatioDimensions(ratio: string): { width: number; height: number } {
  switch (ratio) {
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '9:16':
    default:
      return { width: 1080, height: 1920 };
  }
}

function buildFfmpegVideoFilter(
  ratio: string,
  framingMode: string,
  focusX: number,
  assPath?: string
): string {
  const { width: W, height: H } = getRatioDimensions(ratio);
  const clampedFocus = Math.min(100, Math.max(0, focusX)) / 100;

  let baseFilter = '';
  if (framingMode === 'blur_fill') {
    baseFilter =
      `split=2[bg][fg];` +
      `[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=25:5[bg2];` +
      `[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg2];` +
      `[bg2][fg2]overlay=(W-w)/2:(H-h)/2`;
  } else if (framingMode === 'fit_dark') {
    baseFilter = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:#0B0F17`;
  } else {
    // smart_crop: scale up to cover WxH, then crop horizontally at focusX
    const ratioExpr = `${W}/${H}`;
    baseFilter =
      `scale='if(gte(iw/ih,${ratioExpr}),-2,${W})':'if(gte(iw/ih,${ratioExpr}),${H},-2)',` +
      `crop=${W}:${H}:'(iw-${W})*${clampedFocus.toFixed(3)}':'(ih-${H})/2'`;
  }

  if (assPath) {
    const escapedPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    if (framingMode === 'blur_fill') {
      return `${baseFilter},ass='${escapedPath}'`;
    }
    return `${baseFilter},ass='${escapedPath}'`;
  }

  return baseFilter;
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function createAssSubtitleFile(
  captions: Array<{ startOffset: number; endOffset: number; text: string }>,
  ratio: string,
  captionStyle: string
): string {
  const { width, height } = getRatioDimensions(ratio);
  const fontSize = ratio === '16:9' ? 42 : 52;
  const marginV = ratio === '9:16' ? 320 : 120;
  const primaryColor = captionStyle === 'highlight' ? '&H0015CCFA' : '&H00FFFFFF';
  const backColor = captionStyle === 'boxed' ? '&HCC111827' : '&H80000000';
  const borderStyle = captionStyle === 'boxed' ? 3 : 1;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${fontSize},${primaryColor},&H000000FF,&H00000000,${backColor},1,0,0,0,100,100,0,0,${borderStyle},3,0,2,60,60,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events = captions
    .map((cap) => {
      const text = cap.text.replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
      return `Dialogue: 0,${formatAssTime(cap.startOffset)},${formatAssTime(cap.endOffset)},Default,,0,0,0,,${text}`;
    })
    .join('\n');

  const assPath = path.join(EXPORT_DIR, `${crypto.randomUUID()}.ass`);
  fs.writeFileSync(assPath, header + events, 'utf8');
  return assPath;
}

function findUploadedFile(fileId: string): string | null {
  if (!fileId || !/^[a-zA-Z0-9-]+$/.test(fileId)) return null;
  const files = fs.readdirSync(UPLOAD_DIR);
  const match = files.find((f) => f.startsWith(`${fileId}.`) && !f.endsWith('.jpg') && !f.endsWith('.mp3'));
  return match ? path.join(UPLOAD_DIR, match) : null;
}

async function probeMedia(filePath: string): Promise<{ duration: number; width: number; height: number; hasAudio: boolean }> {
  const { stdout } = await execFileAsync('/usr/bin/ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const info = JSON.parse(stdout);
  const videoStream = (info.streams || []).find((s: { codec_type?: string }) => s.codec_type === 'video');
  const audioStream = (info.streams || []).find((s: { codec_type?: string }) => s.codec_type === 'audio');
  const duration = Math.max(1, Math.round(Number(info.format?.duration || videoStream?.duration || 30)));
  const width = Number(videoStream?.width || 1920);
  const height = Number(videoStream?.height || 1080);
  return { duration, width, height, hasAudio: Boolean(audioStream) };
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY_MISSING')) {
    return {
      status: 500,
      message: 'Kunci API Gemini belum dikonfigurasi di Settings > Secrets.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Kunci API Gemini tidak valid atau ditolak. Periksa pengaturan di Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Batas kuota Gemini API tercapai (429). Coba lagi sebentar atau periksa tier kunci API.',
    };
  }
  return { status: 500, message: `Gagal menganalisis video dengan AI: ${raw}` };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/youtube-meta', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '');
    const youtubeId = extractYoutubeId(rawUrl);
    if (!youtubeId) {
      res.status(400).json({ error: 'URL YouTube tidak valid.' });
      return;
    }
    const canonicalUrl = `https://www.youtube.com/watch?v=${youtubeId}`;
    let title = `Video YouTube (${youtubeId})`;
    let author = 'Kreator YouTube';
    let thumbnailUrl = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        if (meta.title) title = meta.title;
        if (meta.author_name) author = meta.author_name;
        if (meta.thumbnail_url) thumbnailUrl = meta.thumbnail_url;
      }
    } catch {
      // keep defaults
    }
    res.json({ youtubeId, youtubeUrl: canonicalUrl, title, author, thumbnailUrl });
  });

  app.post('/api/analyze-youtube', async (req: Request, res: Response) => {
    try {
      const { url, targetPlatform = 'tiktok', clipDurationPref = 'medium' } = req.body || {};
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Masukkan URL video YouTube yang valid.' });
        return;
      }

      const youtubeId = extractYoutubeId(url);
      if (!youtubeId) {
        res.status(400).json({ error: 'Format URL YouTube tidak dikenali. Gunakan tautan youtube.com atau youtu.be.' });
        return;
      }

      const canonicalUrl = `https://www.youtube.com/watch?v=${youtubeId}`;

      // 1. Fetch official oEmbed metadata
      let title = `Video YouTube (${youtubeId})`;
      let author = 'Kreator YouTube';
      let thumbnailUrl = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
      let width = 1920;
      let height = 1080;

      try {
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
          { signal: AbortSignal.timeout(6000) }
        );
        if (oembedRes.ok) {
          const meta = (await oembedRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
            width?: number;
            height?: number;
          };
          if (meta.title) title = meta.title;
          if (meta.author_name) author = meta.author_name;
          if (meta.thumbnail_url) thumbnailUrl = meta.thumbnail_url;
          if (meta.width && meta.height) {
            width = meta.width >= meta.height ? 1920 : 1080;
            height = meta.width >= meta.height ? 1080 : 1920;
          }
        }
      } catch {
        // Proceed with defaults if oEmbed times out
      }

      // 2. Attempt optional duration/transcript lookup via youtubei.js
      let knownDuration = 0;
      let transcriptText = '';
      try {
        const { Innertube } = await import('youtubei.js');
        const yt = await Innertube.create({ retrieve_player: false });
        const info = await Promise.race([
          yt.getBasicInfo(youtubeId),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
        ]);
        if (info?.basic_info?.duration) {
          knownDuration = Number(info.basic_info.duration);
        }
        if (info?.basic_info?.title) {
          title = info.basic_info.title;
        }
        if (info?.basic_info?.author) {
          author = info.basic_info.author;
        }
      } catch {
        // Cloud IP may restrict Innertube; Gemini handles video/URL analysis directly
      }

      const durationTargetNote =
        clipDurationPref === 'short'
          ? '15 hingga 28 detik per klip'
          : clipDurationPref === 'long'
            ? '45 hingga 60 detik per klip'
            : '25 hingga 45 detik per klip';

      const targetRatio =
        targetPlatform === 'ig_feed'
          ? '4:5'
          : targetPlatform === 'square'
            ? '1:1'
            : targetPlatform === 'youtube'
              ? '16:9'
              : '9:16';

      const promptText = `Analisis video YouTube ini dan buat daftar klip pendek vertikal otomatis untuk ${targetPlatform.toUpperCase()} (rasio target ${targetRatio}).
Judul Video: "${title}"
Kreator: "${author}"
${knownDuration > 0 ? `Durasi Diketahui: ${knownDuration} detik.` : ''}
${transcriptText ? `Transkrip:\n${transcriptText.slice(0, 6000)}` : ''}

Instruksi:
1. Pilih 4 sampai 6 segmen momen paling menarik, informatif, atau punya hook pembuka kuat dengan panjang sekitar ${durationTargetNote}.
2. Pastikan startTime dan endTime realistis berada dalam durasi video yang sebenarnya.
3. Tentukan recommendedFraming ("smart_crop" untuk pembicara/aksi tunggal, "blur_fill" untuk presentasi/layar penuh/multi-subjek, atau "fit_dark") serta focusX (0-100) untuk posisi crop horizontal terbaik.
4. Untuk setiap klip, buat captions berurutan (startOffset dan endOffset relatif terhadap awal klip dalam detik) berisi transkrip ringkas / teks subtitle siap tayang dalam Bahasa Indonesia yang natural.`;

      const ai = getAiClient();
      let analysisJsonText = '';

      // Primary path: Gemini native YouTube fileData understanding
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  fileData: {
                    fileUri: canonicalUrl,
                  },
                },
                { text: promptText },
              ],
            },
          ],
          config: {
            systemInstruction:
              'Kamu adalah editor video profesional spesialis konten pendek TikTok dan Instagram Reels. Selalu kembalikan JSON valid sesuai skema.',
            responseMimeType: 'application/json',
            responseSchema: clipAnalysisSchema,
          },
        });
        analysisJsonText = response.text ?? '';
      } catch (primaryErr) {
        const mapped = mapGeminiError(primaryErr);
        // Propagate key/auth errors immediately
        if (mapped.status === 403 || mapped.message.includes('GEMINI_API_KEY')) {
          res.status(mapped.status).json({ error: mapped.message });
          return;
        }

        // Secondary path: Use Google Search + URL Context grounding to inspect public video context, then structure JSON
        const groundedRes = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Tonton/telusuri informasi isi dan struktur waktu dari video YouTube ${canonicalUrl} ("${title}" oleh ${author}).\n\n${promptText}`,
          config: {
            tools: [{ urlContext: {} }, { googleSearch: {} }],
            systemInstruction:
              'Kamu adalah editor video profesional spesialis konten pendek TikTok dan Instagram Reels.',
          },
        });

        const structuredRes = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Konversi hasil analisis video berikut menjadi JSON terstruktur sesuai skema. Pastikan semua timestamp akurat dan captions terisi.\n\nAnalisis:\n${groundedRes.text ?? title}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: clipAnalysisSchema,
          },
        });
        analysisJsonText = structuredRes.text ?? '';
      }

      const parsed = JSON.parse(analysisJsonText || '{}') as {
        estimatedDuration?: number;
        clips?: RawClip[];
      };

      const maxClipEnd = (parsed.clips || []).reduce((acc, c) => Math.max(acc, Number(c.endTime || 0)), 0);
      const finalDuration = Math.max(
        knownDuration || 0,
        Number(parsed.estimatedDuration || 0),
        maxClipEnd,
        60
      );

      const clips = normalizeClips(parsed.clips || [], finalDuration, targetPlatform);

      res.json({
        id: crypto.randomUUID(),
        sourceType: 'youtube',
        youtubeUrl: canonicalUrl,
        youtubeId,
        title,
        author,
        thumbnailUrl,
        duration: Math.round(finalDuration),
        width,
        height,
        createdAt: Date.now(),
        clips,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/upload-video', upload.single('video'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Tidak ada file video yang diunggah.' });
        return;
      }

      const targetPlatform = String(req.body?.targetPlatform || 'tiktok');
      const clipDurationPref = String(req.body?.clipDurationPref || 'medium');
      const filePath = req.file.path;
      const filename = path.basename(filePath);
      const fileId = filename.slice(0, filename.lastIndexOf('.')) || filename;

      const media = await probeMedia(filePath);

      // Generate real video thumbnail using ffmpeg
      const thumbPath = path.join(UPLOAD_DIR, `${fileId}.jpg`);
      try {
        const seekThumb = Math.min(2, Math.max(0, Math.floor(media.duration / 4)));
        await execFileAsync('/usr/bin/ffmpeg', [
          '-y',
          '-ss',
          String(seekThumb),
          '-i',
          filePath,
          '-vframes',
          '1',
          '-vf',
          'scale=640:-2',
          thumbPath,
        ]);
      } catch {
        // Thumbnail optional
      }

      // Extract compact audio for Gemini multimodal speech/content analysis
      let audioBase64: string | null = null;
      if (media.hasAudio) {
        const audioPath = path.join(UPLOAD_DIR, `${fileId}.mp3`);
        try {
          await execFileAsync('/usr/bin/ffmpeg', [
            '-y',
            '-i',
            filePath,
            '-vn',
            '-ar',
            '16000',
            '-ac',
            '1',
            '-b:a',
            '32k',
            '-t',
            '600',
            audioPath,
          ]);
          const stat = fs.statSync(audioPath);
          if (stat.size > 0 && stat.size < 14 * 1024 * 1024) {
            audioBase64 = fs.readFileSync(audioPath).toString('base64');
          }
          fs.unlinkSync(audioPath);
        } catch {
          // Proceed without audio if extraction fails
        }
      }

      const ai = getAiClient();
      const durationTargetNote =
        clipDurationPref === 'short'
          ? '15 hingga 25 detik per klip'
          : clipDurationPref === 'long'
            ? '35 hingga 60 detik per klip'
            : '20 hingga 40 detik per klip';

      const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];
      if (audioBase64) {
        parts.push({
          inlineData: {
            mimeType: 'audio/mp3',
            data: audioBase64,
          },
        });
      }
      parts.push({
        text: `Analisis rekaman video lokal ini (nama file: "${req.file.originalname}", durasi tepat: ${media.duration} detik, resolusi: ${media.width}x${media.height}) dan pilih 3 sampai 5 segmen klip terbaik untuk ${targetPlatform.toUpperCase()} dengan durasi ${durationTargetNote} (atau maksimal sepanjang durasi video ${media.duration} detik).
Buat judul singkat, hookQuote, startTime & endTime yang berada dalam rentang 0..${media.duration}, rekomendasi framing ("smart_crop" atau "blur_fill"), focusX (0-100), dan captions berurutan dari audio/topik video.`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'Kamu adalah editor video pendek TikTok & Instagram Reels. Kembalikan JSON valid sesuai skema dan pastikan startTime serta endTime tidak melebihi durasi video.',
          responseMimeType: 'application/json',
          responseSchema: clipAnalysisSchema,
        },
      });

      const parsed = JSON.parse(response.text || '{}') as { clips?: RawClip[] };
      const clips = normalizeClips(parsed.clips || [], media.duration, targetPlatform);

      res.json({
        id: crypto.randomUUID(),
        sourceType: 'upload',
        uploadedFileId: fileId,
        uploadedVideoUrl: `/api/media/${fileId}`,
        title: req.file.originalname.replace(/\.[^/.]+$/, ''),
        author: 'Video Lokal',
        thumbnailUrl: fs.existsSync(thumbPath) ? `/api/media/${fileId}/thumb` : '',
        duration: media.duration,
        width: media.width,
        height: media.height,
        createdAt: Date.now(),
        clips,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.get('/api/media/:fileId/thumb', (req: Request, res: Response) => {
    const fileId = req.params.fileId;
    if (!/^[a-zA-Z0-9-]+$/.test(fileId)) {
      res.status(400).end();
      return;
    }
    const thumbPath = path.join(UPLOAD_DIR, `${fileId}.jpg`);
    if (!fs.existsSync(thumbPath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(thumbPath);
  });

  app.get('/api/media/:fileId', (req: Request, res: Response) => {
    const filePath = findUploadedFile(req.params.fileId);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File video tidak ditemukan.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;
    const ext = path.extname(filePath).toLowerCase();
    const contentType =
      ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunksize = end - start + 1;
      const file = fs.createReadStream(filePath, { start, end });
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      });
      file.pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  app.post('/api/export-clip', async (req: Request, res: Response) => {
    const tempFiles: string[] = [];
    try {
      const {
        sourceType,
        uploadedFileId,
        youtubeId,
        startTime = 0,
        endTime = 30,
        aspectRatio = '9:16',
        framingMode = 'smart_crop',
        focusX = 50,
        captions = [],
        burnCaptions = false,
        captionStyle = 'boxed',
        clipTitle = 'klip-vertikal',
      } = req.body || {};

      const safeStart = Math.max(0, Number(startTime));
      const safeDuration = Math.max(2, Math.min(180, Number(endTime) - safeStart));
      const { width: W, height: H } = getRatioDimensions(aspectRatio);

      let inputSourcePath: string | null = null;

      if (sourceType === 'upload' && uploadedFileId) {
        inputSourcePath = findUploadedFile(String(uploadedFileId));
        if (!inputSourcePath) {
          res.status(404).json({ error: 'File video sumber tidak ditemukan di server. Silakan unggah ulang.' });
          return;
        }
      } else if (sourceType === 'youtube' && youtubeId) {
        // Attempt direct YouTube stream resolution via youtubei.js
        try {
          const { Innertube } = await import('youtubei.js');
          const yt = await Innertube.create();
          const info = await yt.getInfo(String(youtubeId));
          const format = info.chooseFormat({ type: 'video+audio', quality: 'best' });
          const streamUrl = format ? await format.decipher(yt.session.player) : null;
          if (streamUrl) {
            inputSourcePath = streamUrl;
          }
        } catch {
          inputSourcePath = null;
        }

        if (!inputSourcePath) {
          const previewFilter = buildFfmpegVideoFilter(aspectRatio, framingMode, Number(focusX));
          const ffmpegCommand = `ffmpeg -ss ${safeStart} -i "video_sumber.mp4" -t ${safeDuration} -vf "${previewFilter}" -c:v libx264 -preset fast -crf 22 -c:a aac -movflags +faststart "klip_${aspectRatio.replace(':', 'x')}.mp4"`;
          res.status(422).json({
            code: 'YOUTUBE_STREAM_RESTRICTED',
            message:
              'YouTube membatasi pengunduhan stream video langsung dari server cloud. Untuk merender MP4 1080p langsung di browser ini, unggah file MP4 lokal video tersebut atau gunakan perintah FFmpeg di bawah.',
            ffmpegCommand,
          });
          return;
        }
      } else {
        res.status(400).json({ error: 'Sumber video tidak valid untuk ekspor.' });
        return;
      }

      let assPath: string | undefined;
      if (burnCaptions && Array.isArray(captions) && captions.length > 0) {
        assPath = createAssSubtitleFile(captions, aspectRatio, captionStyle);
        tempFiles.push(assPath);
      }

      const vf = buildFfmpegVideoFilter(aspectRatio, framingMode, Number(focusX), assPath);
      const outPath = path.join(EXPORT_DIR, `${crypto.randomUUID()}.mp4`);
      tempFiles.push(outPath);

      await execFileAsync(
        '/usr/bin/ffmpeg',
        [
          '-y',
          '-ss',
          String(safeStart),
          '-i',
          inputSourcePath,
          '-t',
          String(safeDuration),
          '-vf',
          vf,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '23',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          outPath,
        ],
        { timeout: 120000 }
      );

      const safeName = String(clipTitle)
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'klip';
      const downloadFilename = `${safeName}-${W}x${H}.mp4`;

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);

      const stream = fs.createReadStream(outPath);
      stream.on('close', () => {
        for (const tf of tempFiles) {
          if (fs.existsSync(tf)) {
            fs.unlink(tf, () => {});
          }
        }
      });
      stream.pipe(res);
    } catch (err) {
      for (const tf of tempFiles) {
        if (fs.existsSync(tf)) {
          fs.unlink(tf, () => {});
        }
      }
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Gagal merender klip MP4: ${msg}` });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KlipRasio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
