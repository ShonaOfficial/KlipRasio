import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  Sliders,
  Subtitles,
} from 'lucide-react';
import type {
  AspectRatioId,
  CaptionSegment,
  CaptionStyle,
  ClipItem,
  FramingMode,
  PlatformPresetId,
  VideoProject,
} from '../types';
import {
  buildLocalFfmpegCommand,
  generateSrtContent,
  getDimensionsForRatio,
  PLATFORM_PRESETS,
} from '../constants/presets';

interface InspectorExportPanelProps {
  project: VideoProject;
  clip: ClipItem;
  aspectRatio: AspectRatioId;
  platformPreset: PlatformPresetId;
  framingMode: FramingMode;
  focusX: number;
  showCaptions: boolean;
  captionStyle: CaptionStyle;
  burnCaptions: boolean;
  isExporting: boolean;
  onSelectPreset: (presetId: PlatformPresetId) => void;
  onSelectFraming: (mode: FramingMode) => void;
  onChangeFocusX: (val: number) => void;
  onUpdateClipField: (patch: Partial<ClipItem>) => void;
  onToggleCaptions: (show: boolean) => void;
  onChangeCaptionStyle: (style: CaptionStyle) => void;
  onToggleBurnCaptions: (burn: boolean) => void;
  onUpdateCaptions: (captions: CaptionSegment[]) => void;
  onExportMp4: () => void;
}

type TabKey = 'ratio' | 'captions' | 'export';

export function InspectorExportPanel({
  project,
  clip,
  aspectRatio,
  platformPreset,
  framingMode,
  focusX,
  showCaptions,
  captionStyle,
  burnCaptions,
  isExporting,
  onSelectPreset,
  onSelectFraming,
  onChangeFocusX,
  onUpdateClipField,
  onToggleCaptions,
  onChangeCaptionStyle,
  onToggleBurnCaptions,
  onUpdateCaptions,
  onExportMp4,
}: InspectorExportPanelProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('ratio');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const dims = getDimensionsForRatio(aspectRatio);
  const clipDuration = Math.max(1, clip.endTime - clip.startTime);

  const handleDownloadSrt = () => {
    const srt = generateSrtContent(clip.captions);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'subtitle'}.srt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyFfmpeg = async () => {
    const cmd = buildLocalFfmpegCommand({
      startTime: clip.startTime,
      endTime: clip.endTime,
      ratio: aspectRatio,
      framing: framingMode,
      focusX,
    });
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <aside className="flex flex-col h-full bg-[#0F141F] border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Segmented Navigation Tabs */}
      <div className="p-3 border-b border-slate-800/80">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#090D16] rounded-lg border border-slate-800/80">
          <button
            type="button"
            onClick={() => setActiveTab('ratio')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'ratio'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Rasio</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('captions')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'captions'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Subtitles className="w-3.5 h-3.5" />
            <span>Subtitle</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'export'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor</span>
          </button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'ratio' && (
          <>
            {/* Platform & Aspect Ratio Preset Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Rasio Otomatis Platform</h3>
                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {dims.width}×{dims.height}
                </span>
              </div>

              <div className="space-y-1.5">
                {(Object.keys(PLATFORM_PRESETS) as PlatformPresetId[]).map((presetKey) => {
                  const preset = PLATFORM_PRESETS[presetKey];
                  const selected = platformPreset === presetKey;
                  return (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => onSelectPreset(presetKey)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'bg-rose-500/[0.08] border-rose-500/60 text-white'
                          : 'bg-[#090D16] border-slate-800/80 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{preset.label}</div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {preset.width}×{preset.height} px
                        </div>
                      </div>
                      <span
                        className={`font-mono-tabular text-xs font-semibold px-2 py-0.5 rounded shrink-0 ${
                          selected ? 'text-rose-300 bg-rose-500/15' : 'text-slate-400 bg-slate-800/70'
                        }`}
                      >
                        {preset.ratio}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Auto Framing Style */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
              <h3 className="text-xs font-semibold text-slate-200">Mode Pembingkaian Vertikal</h3>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'smart_crop' as const, label: 'Smart Crop' },
                  { id: 'blur_fill' as const, label: 'Blur Fill' },
                  { id: 'fit_dark' as const, label: 'Fit Gelap' },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onSelectFraming(mode.id)}
                    className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      framingMode === mode.id
                        ? 'bg-slate-800 border-rose-500/50 text-white'
                        : 'bg-[#090D16] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {framingMode === 'smart_crop'
                  ? 'Memotong video horizontal menjadi penuh layar vertikal dengan mengunci posisi subjek.'
                  : framingMode === 'blur_fill'
                    ? 'Menampilkan seluruh lebar frame 16:9 di tengah dengan latar belakang blur vertikal.'
                    : 'Menjaga rasio utuh di atas latar gelap matte tanpa memotong bagian sisi.'}
              </p>
            </div>

            {/* Subject Horizontal Pan Slider */}
            {framingMode === 'smart_crop' && aspectRatio !== '16:9' && (
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <div className="flex items-center justify-between">
                  <label htmlFor="focus-x-range" className="text-xs font-semibold text-slate-200">
                    Fokus Subjek Horizontal
                  </label>
                  <span className="font-mono-tabular text-xs text-rose-300">{focusX}%</span>
                </div>
                <input
                  id="focus-x-range"
                  type="range"
                  min={0}
                  max={100}
                  value={focusX}
                  onChange={(e) => onChangeFocusX(Number(e.target.value))}
                  className="w-full accent-rose-500 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Kiri</span>
                  <span>Tengah</span>
                  <span>Kanan</span>
                </div>
              </div>
            )}

            {/* Clip Title & Trim Timestamps */}
            <div className="space-y-3 pt-2 border-t border-slate-800/80">
              <h3 className="text-xs font-semibold text-slate-200">Detail & Trim Waktu</h3>

              <div className="space-y-1">
                <label htmlFor="clip-title-input" className="text-[11px] text-slate-400">
                  Judul Klip
                </label>
                <input
                  id="clip-title-input"
                  type="text"
                  value={clip.title}
                  onChange={(e) => onUpdateClipField({ title: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs bg-[#090D16] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-rose-500/60"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="clip-start-input" className="text-[11px] text-slate-400">
                    Mulai (detik)
                  </label>
                  <input
                    id="clip-start-input"
                    type="number"
                    min={0}
                    max={Math.max(0, clip.endTime - 2)}
                    value={clip.startTime}
                    onChange={(e) => {
                      const nextStart = Math.max(0, Math.min(clip.endTime - 2, Number(e.target.value)));
                      onUpdateClipField({ startTime: nextStart });
                    }}
                    className="w-full px-3 py-1.5 text-xs font-mono-tabular bg-[#090D16] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-rose-500/60"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="clip-end-input" className="text-[11px] text-slate-400">
                    Selesai (detik)
                  </label>
                  <input
                    id="clip-end-input"
                    type="number"
                    min={clip.startTime + 2}
                    max={project.duration}
                    value={clip.endTime}
                    onChange={(e) => {
                      const nextEnd = Math.min(
                        project.duration,
                        Math.max(clip.startTime + 2, Number(e.target.value))
                      );
                      onUpdateClipField({ endTime: nextEnd });
                    }}
                    className="w-full px-3 py-1.5 text-xs font-mono-tabular bg-[#090D16] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-rose-500/60"
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {activeTab === 'captions' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-slate-200">Tampilkan Subtitle Live</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Sinkron otomatis di pratinjau & file .SRT
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleCaptions(!showCaptions)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showCaptions
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {showCaptions ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <h4 className="text-xs font-semibold text-slate-200">Gaya Tampilan Teks</h4>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'boxed' as const, label: 'Kotak Gelap' },
                  { id: 'highlight' as const, label: 'Kuning Pop' },
                  { id: 'minimal' as const, label: 'Bersih' },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onChangeCaptionStyle(s.id)}
                    className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      captionStyle === s.id
                        ? 'bg-slate-800 border-rose-500/50 text-white'
                        : 'bg-[#090D16] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-200">Edit Baris Subtitle</h4>
                <button
                  type="button"
                  onClick={() => {
                    const lastEnd = clip.captions[clip.captions.length - 1]?.endOffset ?? 0;
                    const newEnd = Math.min(clipDuration, lastEnd + 3);
                    onUpdateCaptions([
                      ...clip.captions,
                      {
                        id: `cap-manual-${Date.now()}`,
                        startOffset: Number(lastEnd.toFixed(1)),
                        endOffset: Number(Math.max(lastEnd + 1, newEnd).toFixed(1)),
                        text: 'Teks subtitle baru...',
                      },
                    ]);
                  }}
                  className="text-[11px] text-rose-400 hover:text-rose-300 font-medium"
                >
                  + Tambah Baris
                </button>
              </div>

              <div className="space-y-2">
                {clip.captions.map((cap, idx) => (
                  <div
                    key={cap.id}
                    className="p-2.5 rounded-lg bg-[#090D16] border border-slate-800/80 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-400">
                      <span>
                        {cap.startOffset.toFixed(1)}d – {cap.endOffset.toFixed(1)}d
                      </span>
                      {clip.captions.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCaptions(clip.captions.filter((_, i) => i !== idx))
                          }
                          className="text-slate-500 hover:text-rose-400"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={cap.text}
                      onChange={(e) => {
                        const updated = clip.captions.map((item, i) =>
                          i === idx ? { ...item, text: e.target.value } : item
                        );
                        onUpdateCaptions(updated);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-[#0F141F] border border-slate-800 rounded text-slate-100 resize-none focus:outline-none focus:border-rose-500/60"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'export' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#090D16] border border-slate-800/80 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-200">Ringkasan Spesifikasi Klip</h3>
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-slate-400">Target Platform</dt>
                <dd className="text-right font-medium text-slate-200">
                  {PLATFORM_PRESETS[platformPreset].shortLabel}
                </dd>

                <dt className="text-slate-400">Resolusi Output</dt>
                <dd className="text-right font-mono-tabular text-slate-200">
                  {dims.width}×{dims.height}
                </dd>

                <dt className="text-slate-400">Durasi Klip</dt>
                <dd className="text-right font-mono-tabular text-slate-200">{clipDuration} detik</dd>

                <dt className="text-slate-400">Pembingkaian</dt>
                <dd className="text-right text-slate-200">
                  {framingMode === 'blur_fill'
                    ? 'Blur Fill'
                    : framingMode === 'fit_dark'
                      ? 'Fit Gelap'
                      : `Smart Crop (${focusX}%)`}
                </dd>
              </dl>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#090D16] border border-slate-800/80 cursor-pointer">
              <input
                type="checkbox"
                checked={burnCaptions}
                onChange={(e) => onToggleBurnCaptions(e.target.checked)}
                className="mt-0.5 accent-rose-500"
              />
              <div>
                <div className="text-xs font-medium text-slate-200">
                  Tanamkan Subtitle ke Video (Burn-in)
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Teks subtitle langsung dirender ke dalam frame MP4.
                </div>
              </div>
            </label>

            <button
              type="button"
              disabled={isExporting}
              onClick={onExportMp4}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Merender MP4 ({dims.width}×{dims.height})...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Render & Unduh Klip MP4</span>
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
              <button
                type="button"
                onClick={handleDownloadSrt}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>Unduh .SRT</span>
              </button>

              <button
                type="button"
                onClick={handleCopyFfmpeg}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
              >
                {copiedCmd ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    <span>Salin FFmpeg</span>
                  </>
                )}
              </button>
            </div>

            {project.sourceType === 'youtube' && (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Catatan: Jika YouTube membatasi stream unduhan langsung dari server, Anda dapat langsung melampirkan file MP4 lokal untuk dirender ke {aspectRatio} secara instan.
              </p>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
