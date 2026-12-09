export type PlatformPresetId = 'tiktok' | 'reels' | 'ig_feed' | 'square' | 'youtube';
export type AspectRatioId = '9:16' | '4:5' | '1:1' | '16:9';
export type FramingMode = 'smart_crop' | 'blur_fill' | 'fit_dark';
export type CaptionStyle = 'minimal' | 'highlight' | 'boxed';

export interface PlatformPreset {
  id: PlatformPresetId;
  label: string;
  shortLabel: string;
  ratio: AspectRatioId;
  width: number;
  height: number;
  maxRecommendedDuration: number;
  description: string;
}

export interface CaptionSegment {
  id: string;
  startOffset: number;
  endOffset: number;
  text: string;
}

export interface ClipItem {
  id: string;
  title: string;
  hookQuote: string;
  startTime: number;
  endTime: number;
  recommendedRatio: AspectRatioId;
  recommendedPlatform: PlatformPresetId;
  recommendedFraming: FramingMode;
  focusX: number;
  summary: string;
  captions: CaptionSegment[];
}

export interface VideoProject {
  id: string;
  sourceType: 'youtube' | 'upload';
  youtubeUrl?: string;
  youtubeId?: string;
  uploadedFileId?: string;
  uploadedVideoUrl?: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  duration: number;
  width: number;
  height: number;
  createdAt: number;
  clips: ClipItem[];
}
