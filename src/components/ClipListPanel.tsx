import { useState } from 'react';
import { Film, Plus, Search, Trash2 } from 'lucide-react';
import type { AspectRatioId, ClipItem, VideoProject } from '../types';
import { formatTimecode, PLATFORM_PRESETS } from '../constants/presets';

interface ClipListPanelProps {
  project: VideoProject;
  activeClipId: string;
  onSelectClip: (clip: ClipItem) => void;
  onAddManualClip: () => void;
  onDeleteClip: (clipId: string) => void;
}

export function ClipListPanel({
  project,
  activeClipId,
  onSelectClip,
  onAddManualClip,
  onDeleteClip,
}: ClipListPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [ratioFilter, setRatioFilter] = useState<'all' | AspectRatioId>('all');
  const [thumbBroken, setThumbBroken] = useState(false);

  const filteredClips = project.clips.filter((clip) => {
    const matchesSearch =
      !searchQuery.trim() ||
      clip.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      clip.hookQuote.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesRatio = ratioFilter === 'all' || clip.recommendedRatio === ratioFilter;
    return matchesSearch && matchesRatio;
  });

  return (
    <aside className="flex flex-col h-full bg-[#0F141F] border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Source Summary Header */}
      <div className="p-4 border-b border-slate-800/80 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-20 aspect-video rounded-lg overflow-hidden bg-slate-900 border border-slate-800 shrink-0 flex items-center justify-center">
            {project.thumbnailUrl && !thumbBroken ? (
              <img
                src={project.thumbnailUrl}
                alt={project.title}
                referrerPolicy="no-referrer"
                onError={() => setThumbBroken(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Film className="w-5 h-5 text-slate-500" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-100 line-clamp-2 leading-snug">
              {project.title}
            </h2>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400 truncate">
              <span className="truncate">{project.author}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular shrink-0">{formatTimecode(project.duration)}</span>
            </div>
          </div>
        </div>

        {/* Search & Ratio Filter */}
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul atau kutipan klip..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#090D16] border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-rose-500/60"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#090D16] rounded-lg border border-slate-800/80">
              {(['all', '9:16', '4:5', '1:1'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setRatioFilter(ratio)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    ratioFilter === ratio
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ratio === 'all' ? 'Semua' : ratio}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onAddManualClip}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-rose-400" />
              <span>Manual</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Clips List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {filteredClips.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <p className="text-xs font-medium text-slate-300">Tidak ada klip yang cocok</p>
            <p className="text-xs text-slate-500">
              Ubah kata kunci filter atau tambahkan segmen klip manual.
            </p>
          </div>
        ) : (
          filteredClips.map((clip, index) => {
            const isActive = clip.id === activeClipId;
            const duration = Math.max(1, clip.endTime - clip.startTime);
            const platformLabel =
              PLATFORM_PRESETS[clip.recommendedPlatform]?.shortLabel || clip.recommendedRatio;

            return (
              <div
                key={clip.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectClip(clip)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectClip(clip);
                  }
                }}
                className={`group relative w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-rose-500/[0.07] border-rose-500/60'
                    : 'bg-[#0B0F17]/70 border-slate-800/80 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-slate-400">
                      <span className={isActive ? 'text-rose-400 font-semibold' : 'text-slate-500'}>
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatTimecode(clip.startTime)}–{formatTimecode(clip.endTime)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{duration}d</span>
                    </div>

                    <h3 className="mt-1 text-[13px] font-semibold text-slate-100 leading-snug line-clamp-2">
                      {clip.title}
                    </h3>

                    {clip.hookQuote && (
                      <p className="mt-1.5 text-xs text-slate-400 line-clamp-2 leading-relaxed">
                        &ldquo;{clip.hookQuote}&rdquo;
                      </p>
                    )}

                    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
                      <span className="text-slate-300 font-medium">{platformLabel}</span>
                      <span aria-hidden="true">/</span>
                      <span>
                        {clip.recommendedFraming === 'blur_fill'
                          ? 'Blur Fill'
                          : clip.recommendedFraming === 'fit_dark'
                            ? 'Fit Gelap'
                            : 'Smart Crop'}
                      </span>
                    </div>
                  </div>

                  {project.clips.length > 1 && (
                    <button
                      type="button"
                      title="Hapus klip"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteClip(clip.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800/80 transition-all shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
