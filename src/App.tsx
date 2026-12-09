import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  Film,
  Link2,
  Loader2,
  Scissors,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AspectRatioId,
  CaptionSegment,
  CaptionStyle,
  ClipItem,
  FramingMode,
  PlatformPresetId,
  VideoProject,
} from './types';
import {
  formatTimecode,
  PLATFORM_PRESETS,
  QUICK_YOUTUBE_EXAMPLES,
} from './constants/presets';
import { VideoPreviewStage } from './components/VideoPreviewStage';
import { ClipListPanel } from './components/ClipListPanel';
import { InspectorExportPanel } from './components/InspectorExportPanel';

type NavView = 'studio' | 'ratios' | 'history';
type DurationPref = 'short' | 'medium' | 'long';

const STORAGE_KEY = 'kliprasio_projects_v1';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [navView, setNavView] = useState<NavView>('studio');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [targetPlatform, setTargetPlatform] = useState<PlatformPresetId>('tiktok');
  const [durationPref, setDurationPref] = useState<DurationPref>('medium');

  const [projects, setProjects] = useState<VideoProject[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved) as VideoProject[];
      // Uploaded temp files may expire across server restarts, keep YouTube projects cleanly
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [activeProject, setActiveProject] = useState<VideoProject | null>(null);
  const [activeClipId, setActiveClipId] = useState<string>('');

  // Live editor overrides for the active clip
  const [aspectRatio, setAspectRatio] = useState<AspectRatioId>('9:16');
  const [framingMode, setFramingMode] = useState<FramingMode>('smart_crop');
  const [focusX, setFocusX] = useState<number>(50);
  const [showCaptions, setShowCaptions] = useState<boolean>(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>('boxed');
  const [burnCaptions, setBurnCaptions] = useState<boolean>(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStageText, setAnalyzeStageText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // Modal state when YouTube restricts direct server stream download
  const [restrictionModal, setRestrictionModal] = useState<{
    message: string;
    ffmpegCommand: string;
  } | null>(null);
  const [copiedModalCmd, setCopiedModalCmd] = useState(false);

  // Sync projects to localStorage
  useEffect(() => {
    try {
      const toSave = projects.slice(0, 12);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // ignore storage quota
    }
  }, [projects]);

  const activeClip: ClipItem | null =
    activeProject?.clips.find((c) => c.id === activeClipId) ||
    activeProject?.clips[0] ||
    null;

  const applyProjectToWorkspace = (proj: VideoProject) => {
    setActiveProject(proj);
    setNavView('studio');
    const firstClip = proj.clips[0];
    if (firstClip) {
      setActiveClipId(firstClip.id);
      setAspectRatio(firstClip.recommendedRatio || PLATFORM_PRESETS[targetPlatform].ratio);
      setFramingMode(firstClip.recommendedFraming || 'smart_crop');
      setFocusX(firstClip.focusX ?? 50);
      setTargetPlatform(firstClip.recommendedPlatform || targetPlatform);
    }
  };

  const handleSelectClip = (clip: ClipItem) => {
    setActiveClipId(clip.id);
    setAspectRatio(clip.recommendedRatio);
    setFramingMode(clip.recommendedFraming);
    setFocusX(clip.focusX);
    setTargetPlatform(clip.recommendedPlatform);
  };

  const handleAnalyzeYoutube = async (overrideUrl?: string) => {
    const urlToUse = (overrideUrl ?? youtubeUrl).trim();
    if (!urlToUse) {
      setErrorMsg('Tempelkan tautan video YouTube terlebih dahulu.');
      return;
    }

    setErrorMsg(null);
    setIsAnalyzing(true);
    setAnalyzeStageText('Mengambil metadata YouTube & mendeteksi segmen klip terbaik...');
    setNavView('studio');

    try {
      const res = await fetch('/api/analyze-youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlToUse,
          targetPlatform,
          clipDurationPref: durationPref,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menganalisis video YouTube.');
      }

      const project = data as VideoProject;
      setProjects((prev) => [project, ...prev.filter((p) => p.youtubeId !== project.youtubeId)]);
      applyProjectToWorkspace(project);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat menganalisis YouTube.');
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStageText('');
    }
  };

  const handleOpenManualYoutube = async () => {
    const urlToUse = youtubeUrl.trim();
    if (!urlToUse) return;
    setErrorMsg(null);
    setIsAnalyzing(true);
    setAnalyzeStageText('Memuat video YouTube ke mode pemotongan manual...');
    try {
      const res = await fetch(`/api/youtube-meta?url=${encodeURIComponent(urlToUse)}`);
      const meta = await res.json();
      if (!res.ok) throw new Error(meta.error || 'URL YouTube tidak valid.');

      const preset = PLATFORM_PRESETS[targetPlatform];
      const manualProj: VideoProject = {
        id: crypto.randomUUID(),
        sourceType: 'youtube',
        youtubeUrl: meta.youtubeUrl,
        youtubeId: meta.youtubeId,
        title: meta.title,
        author: meta.author,
        thumbnailUrl: meta.thumbnailUrl,
        duration: 300,
        width: 1920,
        height: 1080,
        createdAt: Date.now(),
        clips: [
          {
            id: `clip-manual-${Date.now()}`,
            title: 'Klip Vertikal #1',
            hookQuote: 'Atur titik awal dan akhir klip di linimasa',
            startTime: 0,
            endTime: 30,
            recommendedPlatform: targetPlatform,
            recommendedRatio: preset.ratio,
            recommendedFraming: 'smart_crop',
            focusX: 50,
            summary: 'Segmen klip manual siap diatur rasio vertikalnya.',
            captions: [
              {
                id: 'cap-manual-1',
                startOffset: 0,
                endOffset: 5,
                text: 'Edit teks subtitle di panel kanan',
              },
            ],
          },
        ],
      };
      setProjects((prev) => [manualProj, ...prev.filter((p) => p.youtubeId !== manualProj.youtubeId)]);
      applyProjectToWorkspace(manualProj);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat metadata YouTube.');
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStageText('');
    }
  };

  const handleUploadVideoFile = async (file: File) => {
    setErrorMsg(null);
    setIsAnalyzing(true);
    setAnalyzeStageText(`Mengunggah "${file.name}" & memindai momen vertikal otomatis...`);
    setNavView('studio');

    try {
      const formData = new FormData();
      formData.append('video', file);
      formData.append('targetPlatform', targetPlatform);
      formData.append('clipDurationPref', durationPref);

      const res = await fetch('/api/upload-video', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memproses file video.');
      }

      const project = data as VideoProject;
      setProjects((prev) => [project, ...prev]);
      applyProjectToWorkspace(project);
      setRestrictionModal(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah video lokal.');
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStageText('');
    }
  };

  const updateActiveClip = (patch: Partial<ClipItem>) => {
    if (!activeProject || !activeClip) return;
    const updatedClips = activeProject.clips.map((c) =>
      c.id === activeClip.id ? { ...c, ...patch } : c
    );
    const updatedProj = { ...activeProject, clips: updatedClips };
    setActiveProject(updatedProj);
    setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
  };

  const handleSelectPreset = (presetId: PlatformPresetId) => {
    const preset = PLATFORM_PRESETS[presetId];
    setTargetPlatform(presetId);
    setAspectRatio(preset.ratio);
    if (activeClip) {
      updateActiveClip({
        recommendedPlatform: presetId,
        recommendedRatio: preset.ratio,
      });
    }
  };

  const handleSelectFraming = (mode: FramingMode) => {
    setFramingMode(mode);
    if (activeClip) {
      updateActiveClip({ recommendedFraming: mode });
    }
  };

  const handleChangeFocusX = (val: number) => {
    setFocusX(val);
    if (activeClip) {
      updateActiveClip({ focusX: val });
    }
  };

  const handleAddManualClip = () => {
    if (!activeProject) return;
    const lastEnd = activeProject.clips[activeProject.clips.length - 1]?.endTime ?? 0;
    const start = Math.min(Math.max(0, activeProject.duration - 25), lastEnd);
    const end = Math.min(activeProject.duration, start + 30);

    const newClip: ClipItem = {
      id: `clip-manual-${Date.now()}`,
      title: `Klip Manual #${activeProject.clips.length + 1}`,
      hookQuote: 'Segmen klip kustom',
      startTime: start,
      endTime: Math.max(start + 5, end),
      recommendedPlatform: targetPlatform,
      recommendedRatio: aspectRatio,
      recommendedFraming: framingMode,
      focusX,
      summary: 'Klip manual yang dibuat langsung dari linimasa.',
      captions: [
        {
          id: `cap-m-${Date.now()}`,
          startOffset: 0,
          endOffset: 4,
          text: 'Tambahkan teks subtitle klip di tab Subtitle',
        },
      ],
    };

    const updatedProj = {
      ...activeProject,
      clips: [...activeProject.clips, newClip],
    };
    setActiveProject(updatedProj);
    setActiveClipId(newClip.id);
    setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
  };

  const handleDeleteClip = (clipId: string) => {
    if (!activeProject || activeProject.clips.length <= 1) return;
    const remaining = activeProject.clips.filter((c) => c.id !== clipId);
    const updatedProj = { ...activeProject, clips: remaining };
    setActiveProject(updatedProj);
    if (activeClipId === clipId && remaining[0]) {
      handleSelectClip(remaining[0]);
    }
    setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
  };

  const handleExportMp4 = async () => {
    if (!activeProject || !activeClip) return;
    setErrorMsg(null);
    setIsExporting(true);

    try {
      const res = await fetch('/api/export-clip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: activeProject.sourceType,
          uploadedFileId: activeProject.uploadedFileId,
          youtubeId: activeProject.youtubeId,
          startTime: activeClip.startTime,
          endTime: activeClip.endTime,
          aspectRatio,
          framingMode,
          focusX,
          captions: activeClip.captions,
          burnCaptions,
          captionStyle,
          clipTitle: activeClip.title,
        }),
      });

      if (res.status === 422) {
        const info = await res.json();
        if (info.code === 'YOUTUBE_STREAM_RESTRICTED') {
          setRestrictionModal({
            message: info.message,
            ffmpegCommand: info.ffmpegCommand,
          });
          return;
        }
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal mengekspor video MP4.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = activeClip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'klip';
      a.download = `${slug}-${aspectRatio.replace(':', 'x')}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal merender MP4.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F17] text-slate-100">
      {/* Hidden File Input for Video Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            handleUploadVideoFile(file);
          }
          e.target.value = '';
        }}
      />

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-16 border-b border-slate-800/90 bg-[#0B0F17]/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-8 sticky top-0 z-40">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setNavView('studio')}
          className="text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-rose-400 transition-colors"
        >
          KlipRasio
        </button>

        {/* Zone 2: Concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setNavView('studio')}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              navView === 'studio'
                ? 'text-white border-b border-rose-500'
                : 'hover:text-slate-200'
            }`}
          >
            Studio Klip
          </button>
          <button
            type="button"
            onClick={() => setNavView('ratios')}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              navView === 'ratios'
                ? 'text-white border-b border-rose-500'
                : 'hover:text-slate-200'
            }`}
          >
            Panduan Rasio
          </button>
          <button
            type="button"
            onClick={() => setNavView('history')}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
              navView === 'history'
                ? 'text-white border-b border-rose-500'
                : 'hover:text-slate-200'
            }`}
          >
            Riwayat ({projects.length})
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 pb-0.5"
          >
            Unggah MP4
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveProject(null);
              setYoutubeUrl('');
              setErrorMsg(null);
              setNavView('studio');
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Proyek Baru
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1480px] mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
        {/* Source Input & Auto-Ratio Control Bar */}
        {navView === 'studio' && (
          <section className="bg-[#0F141F] border border-slate-800/90 rounded-xl p-3.5 sm:p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAnalyzeYoutube();
              }}
              className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3"
            >
              <div className="relative flex-1 min-w-0">
                <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="Tempel tautan video YouTube (contoh: https://www.youtube.com/watch?v=...)"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#090D16] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-rose-500/70"
                />
              </div>

              {/* Quick Target Platform Auto-Ratio Selector */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                <select
                  aria-label="Pilih rasio platform otomatis"
                  value={targetPlatform}
                  onChange={(e) => handleSelectPreset(e.target.value as PlatformPresetId)}
                  className="px-3 py-2.5 text-xs font-medium bg-[#090D16] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-rose-500/70"
                >
                  <option value="tiktok">TikTok · Vertikal 9:16</option>
                  <option value="reels">Instagram Reels · 9:16</option>
                  <option value="ig_feed">Instagram Feed · 4:5</option>
                  <option value="square">Square Feed · 1:1</option>
                  <option value="youtube">YouTube Original · 16:9</option>
                </select>

                <select
                  aria-label="Pilih preferensi durasi klip"
                  value={durationPref}
                  onChange={(e) => setDurationPref(e.target.value as DurationPref)}
                  className="px-3 py-2.5 text-xs font-medium bg-[#090D16] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-rose-500/70"
                >
                  <option value="short">Klip Singkat (15–25d)</option>
                  <option value="medium">Klip Standar (25–45d)</option>
                  <option value="long">Klip Penuh (45–60d)</option>
                </select>

                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menganalisis...</span>
                    </>
                  ) : (
                    <>
                      <Scissors className="w-4 h-4" />
                      <span>Potong Otomatis</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-rose-400" />
                  <span>Unggah Video</span>
                </button>
              </div>
            </form>

            {errorMsg && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                <div className="flex items-start gap-2.5 flex-1 min-w-[200px]">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {youtubeUrl.trim() && (
                    <button
                      type="button"
                      onClick={handleOpenManualYoutube}
                      className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium transition-colors whitespace-nowrap"
                    >
                      Buka Editor Manual
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    className="p-1 text-rose-300 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* VIEW 1: STUDIO KLIP */}
        {navView === 'studio' && (
          <>
            {isAnalyzing ? (
              /* Analyzing Skeleton Matching Workbench Geometry */
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-[330px_1fr_320px] gap-4 min-h-[580px]">
                <div className="bg-[#0F141F] border border-slate-800/90 rounded-xl p-4 space-y-3">
                  <div className="h-14 rounded-lg bg-slate-800/50 animate-pulse" />
                  <div className="h-24 rounded-xl bg-slate-800/40 animate-pulse" />
                  <div className="h-24 rounded-xl bg-slate-800/40 animate-pulse" />
                  <div className="h-24 rounded-xl bg-slate-800/40 animate-pulse" />
                </div>

                <div className="bg-[#0F141F] border border-slate-800/90 rounded-xl p-6 flex flex-col items-center justify-center gap-4 text-center">
                  <div className="aspect-[9/16] h-[360px] rounded-xl bg-slate-900 border border-slate-800 flex flex-col items-center justify-center gap-3 px-6">
                    <Loader2 className="w-7 h-7 text-rose-500 animate-spin" />
                    <p className="text-sm font-semibold text-slate-200">Memproses Video</p>
                    <p className="text-xs text-slate-400 leading-relaxed">{analyzeStageText}</p>
                  </div>
                </div>

                <div className="bg-[#0F141F] border border-slate-800/90 rounded-xl p-4 space-y-3">
                  <div className="h-9 rounded-lg bg-slate-800/50 animate-pulse" />
                  <div className="h-14 rounded-lg bg-slate-800/40 animate-pulse" />
                  <div className="h-14 rounded-lg bg-slate-800/40 animate-pulse" />
                  <div className="h-14 rounded-lg bg-slate-800/40 animate-pulse" />
                </div>
              </div>
            ) : activeProject && activeClip ? (
              /* Active 3-Column Post-Production Workbench */
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-[330px_1fr_320px] gap-4 lg:h-[calc(100vh-185px)] min-h-[600px]">
                <ClipListPanel
                  project={activeProject}
                  activeClipId={activeClip.id}
                  onSelectClip={handleSelectClip}
                  onAddManualClip={handleAddManualClip}
                  onDeleteClip={handleDeleteClip}
                />

                <VideoPreviewStage
                  project={activeProject}
                  clip={activeClip}
                  aspectRatio={aspectRatio}
                  platformPreset={targetPlatform}
                  framingMode={framingMode}
                  focusX={focusX}
                  showCaptions={showCaptions}
                  captionStyle={captionStyle}
                  onUpdateTimes={(startTime, endTime) =>
                    updateActiveClip({ startTime, endTime })
                  }
                />

                <InspectorExportPanel
                  project={activeProject}
                  clip={activeClip}
                  aspectRatio={aspectRatio}
                  platformPreset={targetPlatform}
                  framingMode={framingMode}
                  focusX={focusX}
                  showCaptions={showCaptions}
                  captionStyle={captionStyle}
                  burnCaptions={burnCaptions}
                  isExporting={isExporting}
                  onSelectPreset={handleSelectPreset}
                  onSelectFraming={handleSelectFraming}
                  onChangeFocusX={handleChangeFocusX}
                  onUpdateClipField={updateActiveClip}
                  onToggleCaptions={setShowCaptions}
                  onChangeCaptionStyle={setCaptionStyle}
                  onToggleBurnCaptions={setBurnCaptions}
                  onUpdateCaptions={(captions: CaptionSegment[]) => updateActiveClip({ captions })}
                  onExportMp4={handleExportMp4}
                />
              </div>
            ) : (
              /* Clean Initial Studio State */
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch py-4">
                <div className="lg:col-span-7 bg-[#0F141F] border border-slate-800/90 rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <p className="text-xs font-medium text-rose-400">
                      Clipper Otomatis YouTube & Video Vertikal
                    </p>
                    <h1 className="text-2xl sm:text-4xl font-display font-bold tracking-tight text-white max-w-xl text-balance leading-tight">
                      Ubah video panjang YouTube menjadi klip TikTok & Reels secara otomatis.
                    </h1>
                    <p className="text-sm sm:text-[15px] text-slate-300 max-w-xl leading-relaxed">
                      Tempel tautan YouTube atau unggah video MP4. Sistem mendeteksi momen terbaik, menyesuaikan rasio vertikal 9:16, 4:5, atau 1:1 otomatis, serta menyusun subtitle siap ekspor.
                    </p>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-slate-800/80">
                    <p className="text-xs font-medium text-slate-400">
                      Coba langsung dengan video YouTube publik:
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      {QUICK_YOUTUBE_EXAMPLES.map((item) => (
                        <button
                          key={item.url}
                          type="button"
                          onClick={() => {
                            setYoutubeUrl(item.url);
                            handleAnalyzeYoutube(item.url);
                          }}
                          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#090D16] hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 transition-colors"
                        >
                          <Film className="w-3.5 h-3.5 text-rose-400" />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Upload & Ratio Quick Preview Column */}
                <div className="lg:col-span-5 bg-[#0F141F] border border-slate-800/90 rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-display font-semibold text-white">
                        Unggah Video Lokal (Render MP4 Langsung)
                      </h2>
                      <Smartphone className="w-4 h-4 text-rose-400" />
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Ingin langsung merender dan mengunduh file MP4 vertikal 1080×1920 dengan potongan presisi dan subtitle tertanam? Unggah file video MP4, MOV, atau WebM dari perangkat Anda.
                    </p>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-8 px-4 rounded-xl border border-dashed border-slate-700 hover:border-rose-500/60 bg-[#090D16] hover:bg-rose-500/[0.03] transition-colors flex flex-col items-center justify-center gap-2 text-center"
                    >
                      <Upload className="w-6 h-6 text-rose-400" />
                      <span className="text-xs font-semibold text-slate-200">
                        Pilih File Video (MP4, MOV, WebM)
                      </span>
                      <span className="text-[11px] text-slate-500">Maksimal 250 MB</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-800/80 text-xs">
                    <div>
                      <div className="font-mono-tabular font-semibold text-white">9:16</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">TikTok & Reels</div>
                    </div>
                    <div>
                      <div className="font-mono-tabular font-semibold text-white">4:5</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">IG Feed Portrait</div>
                    </div>
                    <div>
                      <div className="font-mono-tabular font-semibold text-white">1:1</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Square Carousel</div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* VIEW 2: PANDUAN RASIO & SAFE ZONE */}
        {navView === 'ratios' && (
          <section className="space-y-5">
            <div className="bg-[#0F141F] border border-slate-800/90 rounded-xl p-6">
              <h1 className="text-xl font-display font-bold text-white">
                Standar Rasio Otomatis & Resolusi Platform
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                Pilih rasio di bawah untuk menerapkannya langsung ke editor studio aktif.
              </p>

              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(Object.keys(PLATFORM_PRESETS) as PlatformPresetId[]).map((key) => {
                  const p = PLATFORM_PRESETS[key];
                  const isCurrent = targetPlatform === key;
                  return (
                    <div
                      key={key}
                      className={`p-5 rounded-xl border flex flex-col justify-between gap-4 ${
                        isCurrent
                          ? 'bg-rose-500/[0.06] border-rose-500/60'
                          : 'bg-[#090D16] border-slate-800/80'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h2 className="text-sm font-semibold text-white">{p.label}</h2>
                          <span className="font-mono-tabular text-xs font-semibold text-rose-400">
                            {p.ratio}
                          </span>
                        </div>
                        <div className="text-xs font-mono-tabular text-slate-400">
                          {p.width}×{p.height} px · Maks saran {p.maxRecommendedDuration}d
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">{p.description}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          handleSelectPreset(key);
                          setNavView('studio');
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors"
                      >
                        Gunakan Rasio {p.ratio}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* VIEW 3: RIWAYAT PROYEK */}
        {navView === 'history' && (
          <section className="bg-[#0F141F] border border-slate-800/90 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-display font-bold text-white">Riwayat Proyek Klip</h1>
                <p className="text-xs text-slate-400 mt-1">
                  Tersimpan lokal di browser Anda untuk dibuka kembali kapan saja.
                </p>
              </div>
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setProjects([]);
                    localStorage.removeItem(STORAGE_KEY);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                >
                  Bersihkan Riwayat
                </button>
              )}
            </div>

            {projects.length === 0 ? (
              <div className="py-12 text-center space-y-3 border border-dashed border-slate-800 rounded-xl">
                <Clock className="w-6 h-6 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-300">Belum ada riwayat proyek</p>
                <button
                  type="button"
                  onClick={() => setNavView('studio')}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                >
                  Mulai Klip Video Pertama
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-xl overflow-hidden">
                {projects.map((proj) => (
                  <div
                    key={proj.id}
                    className="p-4 bg-[#090D16] hover:bg-slate-900/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors"
                  >
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-slate-100 truncate">{proj.title}</h2>
                      <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                        <span>{proj.author}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{formatTimecode(proj.duration)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{proj.clips.length} klip</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => applyProjectToWorkspace(proj)}
                        className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                      >
                        Buka di Studio
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setProjects((prev) => prev.filter((p) => p.id !== proj.id))
                        }
                        aria-label="Hapus proyek dari riwayat"
                        className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal: YouTube Stream Restricted Notice + Direct Local Render Fallback */}
      {restrictionModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#0F141F] border border-slate-700 rounded-xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Download className="w-5 h-5 text-rose-400 shrink-0" />
                <h2 className="text-base font-display font-bold text-white">
                  Unduhan Langsung YouTube Dibatasi
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRestrictionModal(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">{restrictionModal.message}</p>

            <div className="p-3 rounded-lg bg-[#090D16] border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-400">
                  Perintah FFmpeg Siap Pakai ({aspectRatio})
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(restrictionModal.ffmpegCommand).catch(() => {});
                    setCopiedModalCmd(true);
                    window.setTimeout(() => setCopiedModalCmd(false), 2000);
                  }}
                  className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 font-medium"
                >
                  {copiedModalCmd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedModalCmd ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono-tabular text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                {restrictionModal.ffmpegCommand}
              </pre>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRestrictionModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah File MP4 untuk Render</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
