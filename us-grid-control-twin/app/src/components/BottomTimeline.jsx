import React, { useMemo } from 'react';
import { Play, Pause, Radio, SkipForward } from 'lucide-react';
import { formatPeriodUtc, formatDayLabel, parsePeriod } from './gridMetrics';

export default function BottomTimeline({
  narrow = false,
  periods,
  hourIndex,
  onChangeHourIndex,
  isPlaying,
  onTogglePlay,
  playbackSpeed,
  onToggleSpeed,
  source,
  span,
}) {
  const totalHours = periods ? periods.length : 0;
  const maxIdx = Math.max(totalHours - 1, 0);
  const idx = Math.min(Math.max(hourIndex, 0), maxIdx);
  const currentPeriod = periods && periods[idx] ? periods[idx] : '';

  const dayMarks = useMemo(() => {
    if (!periods || periods.length < 2) return [];
    const marks = [];
    periods.forEach((p, i) => {
      const parsed = parsePeriod(p);
      if (parsed && parsed.hour === 0) {
        marks.push({ i, label: formatDayLabel(p), pct: (i / (periods.length - 1)) * 100 });
      }
    });
    return marks;
  }, [periods]);

  return (
    <footer
      className={
        narrow
          ? 'pointer-events-none relative z-20 mt-3 flex w-full justify-center'
          : 'pointer-events-none fixed right-3.5 bottom-3 left-3.5 z-20 flex justify-center'
      }
    >
      <div className="pointer-events-auto flex w-full max-w-[820px] flex-col gap-1.5 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_rgba(15,23,42,0.1)] backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={totalHours < 2}
            aria-label={isPlaying ? 'Pause timeline playback' : 'Play timeline playback'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0C1D33] text-[#F5B942] shadow-sm transition-transform hover:scale-[1.04] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-[1px] fill-current" />}
          </button>

          <button
            type="button"
            onClick={onToggleSpeed}
            title="Toggle playback speed (1x / 2x)"
            className="shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 shadow-sm hover:border-slate-300"
          >
            {playbackSpeed}x
          </button>

          <div className="w-[138px] shrink-0 leading-tight">
            <div className="font-mono text-[12px] font-semibold tabular-nums text-[#0C1D33]">
              {formatPeriodUtc(currentPeriod)}
            </div>
            <div className="font-mono text-[10px] tabular-nums text-slate-400">
              Hour {totalHours > 0 ? idx + 1 : 0} of {totalHours}
            </div>
          </div>

          <div className="relative min-w-[160px] flex-1 pb-3">
            <input
              type="range"
              aria-label="EIA hourly timeline scrubber"
              min={0}
              max={maxIdx}
              step={1}
              value={idx}
              disabled={totalHours < 2}
              onChange={(e) => onChangeHourIndex(parseInt(e.target.value, 10))}
              className="h-4 w-full"
            />
            <div className="pointer-events-none absolute inset-x-[7px] bottom-0 h-3">
              {dayMarks.map((m) => (
                <span
                  key={m.i}
                  className="absolute -translate-x-1/2 font-mono text-[9px] text-slate-400"
                  style={{ left: `${m.pct}%` }}
                >
                  {m.label}
                </span>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onChangeHourIndex(maxIdx)}
            disabled={idx === maxIdx}
            title="Jump to latest EIA hour"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-600 shadow-sm hover:border-slate-300 hover:text-[#0C1D33] disabled:opacity-40"
          >
            <SkipForward className="h-3 w-3" />
            Latest
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <Radio className="h-3 w-3 text-emerald-500" />
            <span className="font-medium text-slate-600">
              {source || 'U.S. Energy Information Administration (EIA Open Data API v2)'}
            </span>
          </span>
          {span && <span className="font-mono text-slate-400">Window: {span}</span>}
        </div>
      </div>
    </footer>
  );
}
