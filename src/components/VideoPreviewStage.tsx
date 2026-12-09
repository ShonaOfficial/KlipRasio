import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AspectRatioId,
  CaptionStyle,
  ClipItem,
  FramingMode,
  PlatformPresetId,
  VideoProject,
} from '../types';
import { formatTimecode, getDimensionsForRatio } from '../constants/presets';

interface VideoPreviewStageProps {
  project: VideoProject;
  clip: ClipItem;
  aspectRatio: AspectRatioId;
  platformPreset: PlatformPresetId;
  framingMode: FramingMode;
  focusX: number;
  showCaptions: boolean;
  captionStyle: CaptionStyle;
  onUpdateTimes: (startTime: number, endTime: number) => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  destroy: () => void;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existingCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (existingCallback) existingCallback();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

export function VideoPreviewStage({
  project,
  clip,
  aspectRatio,
  platformPreset,
  framingMode,
  focusX,
  showCaptions,
  captionStyle,
  onUpdateTimes,
}: VideoPreviewStageProps) {
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [currentTime, setCurrentTime] = useState(clip.startTime);
  const [ytReady, setYtReady] = useState(false);

  const dims = getDimensionsForRatio(aspectRatio);
  const clipDuration = Math.max(1, clip.endTime - clip.startTime);

  // Initialize YouTube IFrame API when sourceType === 'youtube'
  useEffect(() => {
    if (project.sourceType !== 'youtube' || !project.youtubeId) return;

    let cancelled = false;
    setYtReady(false);
    setIsPlaying(false);

    loadYouTubeIframeApi().then(() => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;

      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }

      ytContainerRef.current.innerHTML = '';
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      ytContainerRef.current.appendChild(mountEl);

      const player = new window.YT.Player(mountEl, {
        videoId: project.youtubeId!,
        playerVars: {
          autoplay: 0,
          controls: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          start: Math.floor(clip.startTime),
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            ytPlayerRef.current = e.target;
            setYtReady(true);
            e.target.seekTo(clip.startTime, true);
            setCurrentTime(clip.startTime);
          },
          onStateChange: (e) => {
            if (cancelled) return;
            setIsPlaying(e.data === 1);
          },
        },
      });
      ytPlayerRef.current = player;
    });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
  }, [project.sourceType, project.youtubeId]);

  // Seek when active clip changes
  useEffect(() => {
    setCurrentTime(clip.startTime);
    if (project.sourceType === 'youtube' && ytReady && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.seekTo(clip.startTime, true);
      } catch {
        // ignore
      }
    } else if (project.sourceType === 'upload' && videoRef.current) {
      videoRef.current.currentTime = clip.startTime;
      if (bgVideoRef.current) bgVideoRef.current.currentTime = clip.startTime;
    }
  }, [clip.id, clip.startTime, project.sourceType, ytReady]);

  // Sync playback loop for YouTube player
  useEffect(() => {
    if (project.sourceType !== 'youtube' || !ytReady) return;
    const interval = window.setInterval(() => {
      const player = ytPlayerRef.current;
      if (!player || typeof player.getCurrentTime !== 'function') return;
      const t = player.getCurrentTime();
      if (typeof t === 'number' && !Number.isNaN(t)) {
        setCurrentTime(t);
        if (isPlaying && t >= clip.endTime) {
          if (loopClip) {
            player.seekTo(clip.startTime, true);
          } else {
            player.pauseVideo();
          }
        }
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [project.sourceType, ytReady, isPlaying, clip.startTime, clip.endTime, loopClip]);

  // Sync playback loop for uploaded HTML5 video
  useEffect(() => {
    if (project.sourceType !== 'upload') return;
    const vid = videoRef.current;
    if (!vid) return;

    const onTimeUpdate = () => {
      setCurrentTime(vid.currentTime);
      if (vid.currentTime >= clip.endTime) {
        if (loopClip) {
          vid.currentTime = clip.startTime;
          if (bgVideoRef.current) bgVideoRef.current.currentTime = clip.startTime;
        } else {
          vid.pause();
          if (bgVideoRef.current) bgVideoRef.current.pause();
        }
      }
    };
    const onPlay = () => {
      setIsPlaying(true);
      if (bgVideoRef.current) {
        bgVideoRef.current.currentTime = vid.currentTime;
        bgVideoRef.current.play().catch(() => {});
      }
    };
    const onPause = () => {
      setIsPlaying(false);
      if (bgVideoRef.current) bgVideoRef.current.pause();
    };

    vid.addEventListener('timeupdate', onTimeUpdate);
    vid.addEventListener('play', onPlay);
    vid.addEventListener('pause', onPause);
    return () => {
      vid.removeEventListener('timeupdate', onTimeUpdate);
      vid.removeEventListener('play', onPlay);
      vid.removeEventListener('pause', onPause);
    };
  }, [project.sourceType, clip.startTime, clip.endTime, loopClip]);

  const togglePlay = () => {
    if (project.sourceType === 'youtube') {
      const player = ytPlayerRef.current;
      if (!player) return;
      if (isPlaying) {
        player.pauseVideo();
      } else {
        if (currentTime < clip.startTime || currentTime >= clip.endTime) {
          player.seekTo(clip.startTime, true);
        }
        player.playVideo();
      }
    } else if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        if (videoRef.current.currentTime < clip.startTime || videoRef.current.currentTime >= clip.endTime) {
          videoRef.current.currentTime = clip.startTime;
        }
        videoRef.current.play().catch(() => {});
      }
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (project.sourceType === 'youtube' && ytPlayerRef.current) {
      if (nextMuted) ytPlayerRef.current.mute();
      else ytPlayerRef.current.unMute();
    } else if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
  };

  const handleRestartClip = () => {
    setCurrentTime(clip.startTime);
    if (project.sourceType === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(clip.startTime, true);
      ytPlayerRef.current.playVideo();
    } else if (videoRef.current) {
      videoRef.current.currentTime = clip.startTime;
      if (bgVideoRef.current) bgVideoRef.current.currentTime = clip.startTime;
      videoRef.current.play().catch(() => {});
    }
  };

  const handleScrub = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(project.duration, nextSec));
    setCurrentTime(clamped);
    if (project.sourceType === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(clamped, true);
    } else if (videoRef.current) {
      videoRef.current.currentTime = clamped;
      if (bgVideoRef.current) bgVideoRef.current.currentTime = clamped;
    }
  };

  // Determine stage visual container sizing cleanly within desktop viewport
  const stageClass = useMemo(() => {
    switch (aspectRatio) {
      case '9:16':
        return 'aspect-[9/16] h-[460px] sm:h-[520px]';
      case '4:5':
        return 'aspect-[4/5] h-[440px] sm:h-[500px]';
      case '1:1':
        return 'aspect-square h-[380px] sm:h-[440px]';
      case '16:9':
      default:
        return 'aspect-video w-full max-w-[660px]';
    }
  }, [aspectRatio]);

  // Compute CSS positioning for 16:9 source video inside target aspect frame
  const sourceAspect = project.width && project.height ? project.width / project.height : 16 / 9;
  const targetAspect = dims.width / dims.height;

  const youtubeFrameStyle = useMemo(() => {
    if (framingMode === 'smart_crop' && sourceAspect > targetAspect) {
      // Scale height to 100%, width expands proportionally, then shift horizontally by focusX
      const widthPercent = (sourceAspect / targetAspect) * 100;
      const overflowPercent = widthPercent - 100;
      const translateX = -(overflowPercent * (focusX / 100)) * (100 / widthPercent);
      return {
        width: `${widthPercent.toFixed(2)}%`,
        height: '100%',
        transform: `translateX(${translateX.toFixed(2)}%)`,
      };
    }
    if (framingMode === 'blur_fill' || framingMode === 'fit_dark') {
      return {
        width: '100%',
        aspectRatio: `${project.width || 16} / ${project.height || 9}`,
      };
    }
    return {
      width: '100%',
      height: '100%',
    };
  }, [framingMode, sourceAspect, targetAspect, focusX, project.width, project.height]);

  // Active caption line synced to clip offset
  const relativeOffset = Math.max(0, currentTime - clip.startTime);
  const activeCaption = useMemo(() => {
    if (!showCaptions || !clip.captions.length) return null;
    return (
      clip.captions.find(
        (c) => relativeOffset >= c.startOffset && relativeOffset <= c.endOffset
      ) || clip.captions[0]
    );
  }, [showCaptions, clip.captions, relativeOffset]);

  const clipStartPct = project.duration > 0 ? (clip.startTime / project.duration) * 100 : 0;
  const clipEndPct = project.duration > 0 ? (clip.endTime / project.duration) * 100 : 100;
  const playheadPct = project.duration > 0 ? (currentTime / project.duration) * 100 : 0;

  return (
    <section className="flex flex-col items-center justify-between h-full bg-[#0F141F] border border-slate-800/90 rounded-xl p-4 sm:p-5">
      {/* Top Preview Metadata Strip */}
      <div className="w-full flex items-center justify-between gap-4 pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-medium text-slate-300 truncate">{clip.title}</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
            {aspectRatio} ({dims.width}×{dims.height})
          </span>
        </div>

        {(aspectRatio === '9:16' || aspectRatio === '4:5') && (
          <button
            type="button"
            onClick={() => setShowSafeZone((v) => !v)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800/70 hover:bg-slate-800 text-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            {showSafeZone ? <Eye className="w-3.5 h-3.5 text-rose-400" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
            <span>{showSafeZone ? 'Safe Zone Aktif' : 'Safe Zone Mati'}</span>
          </button>
        )}
      </div>

      {/* Main Aspect Ratio Stage */}
      <div className="flex-1 w-full flex items-center justify-center py-4 min-h-0">
        <div
          className={`relative overflow-hidden rounded-xl bg-[#070A10] border border-slate-700/80 shadow-2xl flex items-center justify-center transition-all duration-200 ${stageClass}`}
        >
          {/* Ambient Blurred Backdrop for Blur-Fill Mode */}
          {framingMode === 'blur_fill' && (
            <>
              {project.sourceType === 'upload' && project.uploadedVideoUrl ? (
                <video
                  ref={bgVideoRef}
                  src={project.uploadedVideoUrl}
                  muted
                  playsInline
                  className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-55 pointer-events-none"
                />
              ) : (
                project.thumbnailUrl && (
                  <img
                    src={project.thumbnailUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-50 pointer-events-none"
                  />
                )
              )}
            </>
          )}

          {/* Primary Video Layer */}
          {project.sourceType === 'youtube' ? (
            <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
              <div
                ref={ytContainerRef}
                style={youtubeFrameStyle}
                className={`relative shrink-0 transition-transform duration-150 ${
                  framingMode === 'smart_crop' ? 'h-full' : ''
                }`}
              />
            </div>
          ) : (
            <video
              ref={videoRef}
              src={project.uploadedVideoUrl}
              playsInline
              muted={isMuted}
              onClick={togglePlay}
              style={{
                objectPosition: `${focusX}% center`,
              }}
              className={`relative z-10 cursor-pointer transition-all duration-150 ${
                framingMode === 'smart_crop'
                  ? 'w-full h-full object-cover'
                  : 'w-full h-auto max-h-full object-contain'
              }`}
            />
          )}

          {/* Synchronized Caption Overlay */}
          {showCaptions && activeCaption && (
            <div
              className={`absolute inset-x-4 z-20 flex justify-center pointer-events-none ${
                aspectRatio === '9:16' ? 'bottom-24' : 'bottom-8'
              }`}
            >
              <p
                className={`text-center max-w-[92%] leading-snug font-display font-bold transition-all duration-150 ${
                  aspectRatio === '16:9' ? 'text-base px-3 py-1' : 'text-sm sm:text-[15px] px-3 py-1.5'
                } ${
                  captionStyle === 'highlight'
                    ? 'text-amber-300 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]'
                    : captionStyle === 'boxed'
                      ? 'text-white bg-slate-950/85 rounded-lg border border-white/10'
                      : 'text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]'
                }`}
              >
                {activeCaption.text}
              </p>
            </div>
          )}

          {/* TikTok / Instagram Reels Platform Safe Zone HUD */}
          {showSafeZone && (aspectRatio === '9:16' || aspectRatio === '4:5') && (
            <div className="absolute inset-0 z-30 pointer-events-none">
              {/* Top status safe margin */}
              <div className="absolute top-0 inset-x-0 h-12 border-b border-dashed border-rose-400/35 bg-rose-500/[0.04] flex items-end justify-center pb-1">
                <span className="font-mono-tabular text-[10px] text-rose-300/70">
                  Area Atas ({platformPreset === 'reels' ? 'Reels' : 'TikTok'})
                </span>
              </div>
              {/* Right vertical action buttons margin */}
              <div className="absolute right-1.5 bottom-16 w-10 h-44 rounded-lg border border-dashed border-rose-400/40 bg-rose-500/[0.05] flex flex-col items-center justify-end gap-3 py-3">
                <div className="w-5 h-5 rounded-full border border-rose-300/50" />
                <div className="w-5 h-5 rounded-full border border-rose-300/50" />
                <div className="w-5 h-5 rounded-full border border-rose-300/50" />
              </div>
              {/* Bottom caption/audio bar margin */}
              <div className="absolute bottom-0 inset-x-0 h-16 border-t border-dashed border-rose-400/35 bg-rose-500/[0.04] px-3 pt-2">
                <span className="font-mono-tabular text-[10px] text-rose-300/70">
                  Zona Deskripsi & Audio
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Timeline Scrubber */}
      <div className="w-full pt-3 border-t border-slate-800/80 space-y-3">
        {/* Scrubber Track showing full video + active clip window */}
        <div className="space-y-1.5">
          <div className="relative h-7 bg-slate-900 rounded-lg border border-slate-800 overflow-hidden flex items-center px-1">
            {/* Highlighted Clip Window */}
            <div
              style={{
                left: `${clipStartPct}%`,
                width: `${Math.max(2, clipEndPct - clipStartPct)}%`,
              }}
              className="absolute inset-y-0 bg-rose-500/20 border-x-2 border-rose-500 pointer-events-none"
            />
            {/* Playhead */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute inset-y-0 w-0.5 bg-white pointer-events-none z-10"
            />
            <input
              type="range"
              min={0}
              max={Math.max(1, project.duration)}
              step={0.5}
              value={currentTime}
              onChange={(e) => handleScrub(Number(e.target.value))}
              aria-label="Geser posisi waktu video"
              className="w-full h-full opacity-0 cursor-pointer relative z-20"
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-400">
            <span>00:00</span>
            <span className="text-slate-200">
              Klip aktif: {formatTimecode(clip.startTime)} – {formatTimecode(clip.endTime)} ({clipDuration}d)
            </span>
            <span>{formatTimecode(project.duration)}</span>
          </div>
        </div>

        {/* Transport Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Jeda' : 'Putar Klip'}</span>
            </button>

            <button
              type="button"
              onClick={handleRestartClip}
              title="Ulangi dari awal klip"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleMute}
              title={isMuted ? 'Nyalakan suara' : 'Bisukan suara'}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setLoopClip((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                loopClip
                  ? 'bg-slate-800 text-rose-300 border border-rose-500/40'
                  : 'bg-slate-900 text-slate-400 border border-slate-800'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Loop Klip</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono-tabular">
            <button
              type="button"
              onClick={() => onUpdateTimes(Math.max(0, clip.startTime - 2), clip.endTime)}
              className="px-2.5 py-1.5 rounded-md bg-slate-800/80 hover:bg-slate-800 text-slate-300 whitespace-nowrap shrink-0"
            >
              Awal -2d
            </button>
            <button
              type="button"
              onClick={() => onUpdateTimes(clip.startTime, Math.min(project.duration, clip.endTime + 2))}
              className="px-2.5 py-1.5 rounded-md bg-slate-800/80 hover:bg-slate-800 text-slate-300 whitespace-nowrap shrink-0"
            >
              Akhir +2d
            </button>
            <span className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-800 text-slate-200">
              {formatTimecode(currentTime)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
