import type { AspectRatioId, CaptionSegment, FramingMode, PlatformPreset, PlatformPresetId } from '../types';

export const PLATFORM_PRESETS: Record<PlatformPresetId, PlatformPreset> = {
  tiktok: {
    id: 'tiktok',
    label: 'TikTok Vertikal',
    shortLabel: 'TikTok 9:16',
    ratio: '9:16',
    width: 1080,
    height: 1920,
    maxRecommendedDuration: 60,
    description: 'Rasio penuh layar vertikal 9:16 optimal untuk FYP TikTok.',
  },
  reels: {
    id: 'reels',
    label: 'Instagram Reels',
    shortLabel: 'IG Reels 9:16',
    ratio: '9:16',
    width: 1080,
    height: 1920,
    maxRecommendedDuration: 90,
    description: 'Rasio vertikal 9:16 dengan panduan safe-zone UI Instagram Reels.',
  },
  ig_feed: {
    id: 'ig_feed',
    label: 'Instagram Feed Portrait',
    shortLabel: 'IG Feed 4:5',
    ratio: '4:5',
    width: 1080,
    height: 1350,
    maxRecommendedDuration: 60,
    description: 'Rasio potret 4:5 untuk cakupan maksimal di beranda Instagram.',
  },
  square: {
    id: 'square',
    label: 'Square Feed',
    shortLabel: 'Square 1:1',
    ratio: '1:1',
    width: 1080,
    height: 1080,
    maxRecommendedDuration: 60,
    description: 'Format persegi 1:1 serbaguna untuk carousel dan feed sosial.',
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube Widescreen',
    shortLabel: 'YouTube 16:9',
    ratio: '16:9',
    width: 1920,
    height: 1080,
    maxRecommendedDuration: 180,
    description: 'Rasio asli horizontal 16:9 untuk cuplikan YouTube standar.',
  },
};

export const QUICK_YOUTUBE_EXAMPLES = [
  {
    label: 'Big Buck Bunny 4K (Blender)',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    label: 'Tears of Steel Sci-Fi Short',
    url: 'https://www.youtube.com/watch?v=R6MlUcmOul8',
  },
];

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtContent(captions: CaptionSegment[]): string {
  return captions
    .map((cap, i) => {
      return `${i + 1}\n${formatSrtTime(cap.startOffset)} --> ${formatSrtTime(cap.endOffset)}\n${cap.text}\n`;
    })
    .join('\n');
}

export function getDimensionsForRatio(ratio: AspectRatioId): { width: number; height: number } {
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

export function buildLocalFfmpegCommand(params: {
  startTime: number;
  endTime: number;
  ratio: AspectRatioId;
  framing: FramingMode;
  focusX: number;
}): string {
  const duration = Math.max(2, params.endTime - params.startTime);
  const { width: W, height: H } = getDimensionsForRatio(params.ratio);
  const clampedFocus = Math.min(100, Math.max(0, params.focusX)) / 100;

  let vf = '';
  if (params.framing === 'blur_fill') {
    vf = `split=2[bg][fg];[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=25:5[bg2];[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2`;
  } else if (params.framing === 'fit_dark') {
    vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:#0B0F17`;
  } else {
    vf = `scale='if(gte(iw/ih,${W}/${H}),-2,${W})':'if(gte(iw/ih,${W}/${H}),${H},-2)',crop=${W}:${H}:'(iw-${W})*${clampedFocus.toFixed(3)}':'(ih-${H})/2'`;
  }

  return `ffmpeg -ss ${params.startTime} -i "video_sumber.mp4" -t ${duration} -vf "${vf}" -c:v libx264 -preset fast -crf 22 -c:a aac -movflags +faststart "klip_${params.ratio.replace(':', 'x')}.mp4"`;
}
