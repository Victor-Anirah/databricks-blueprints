import React, { useEffect } from 'react';
import { ArrowRight, MousePointerClick, Orbit, SlidersHorizontal } from 'lucide-react';

/**
 * The first fifteen seconds.
 *
 * Without this the app drops a stranger into a 3D scene with no idea what they are
 * looking at, who it is for, or whether the numbers are real. That is the single
 * biggest gap between this and the reference work it is measured against: those
 * screens open on a situation, not a status.
 *
 * Three jobs, in order of how much they matter:
 *   1. Say the data is real. Most concept dashboards are built on invented numbers,
 *      and that is the one thing this does not have to apologise for.
 *   2. Say what the question is, in words a non-specialist finishes.
 *   3. Give three concrete things to do, so the visitor interacts instead of bounces.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-03T05 to 2026-12-07T04 UTC" -> "Dec 3 to Dec 7". Nobody reads ISO in prose. */
function humanSpan(span) {
  if (typeof span !== 'string') return null;
  const days = span.match(/\d{4}-\d{2}-\d{2}/g);
  if (!days || days.length < 2) return null;
  const pretty = (iso) => {
    const [, m, d] = iso.split('-');
    return `${MONTHS[Number(m) - 1]} ${Number(d)}`;
  };
  return `${pretty(days[0])} to ${pretty(days[days.length - 1])}`;
}

const STEPS = [
  {
    icon: Orbit,
    title: 'Drag to look around',
    body: 'Each column is one regional grid operator. Taller means closer to its limit.'
  },
  {
    icon: MousePointerClick,
    title: 'Press play',
    body: 'Watch 96 real hours. Demand climbs every evening and falls overnight.'
  },
  {
    icon: SlidersHorizontal,
    title: 'Switch on a data center',
    body: 'Add AI load to any region and see how much spare capacity it eats.'
  }
];

export default function StoryIntro({ open, onDismiss, span, peakRegion, peakGw, tightestPct }) {
  // Escape is the reflex for anything covering the screen. Without it the only way
  // out is one button, and a visitor who misses it is stuck looking at a modal.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onDismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onDismiss]);

  if (!open) return null;
  const window = humanSpan(span);

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-stone-900/25 backdrop-blur-[2px] px-6">
      <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-stone-200 bg-[#FFFDF8] shadow-2xl">
        <div className="px-8 pt-8 pb-6">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-600" />
            </span>
            Real EIA data, not a simulation
          </div>

          <h1 className="text-[30px] font-bold leading-[1.15] tracking-tight text-stone-900">
            What the U.S. power grid actually did across 96 real hours
          </h1>

          <p className="mt-3 max-w-xl text-[14.5px] leading-relaxed text-stone-600">
            Six regional grid operators, every hour {window ? <>from <span className="font-semibold text-stone-800">{window}</span></> : 'across four days'}.
            {peakRegion && peakGw ? (
              <>
                {' '}The busiest moment was <span className="font-semibold text-stone-800">{peakRegion}</span> at{' '}
                <span className="font-semibold text-stone-800">{peakGw} GW</span>
                {Number.isFinite(tightestPct) ? (
                  <>, leaving <span className="font-semibold text-stone-800">{tightestPct}% spare</span></>
                ) : null}
                .
              </>
            ) : null}{' '}
            Then the question everyone in this industry is now asking: what happens when a
            hyperscale AI data center plugs in?
          </p>
        </div>

        <div className="grid gap-px bg-stone-200 sm:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <div key={title} className="bg-[#FFFDF8] px-5 py-5">
              <div className="mb-2 flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-100 text-amber-700">
                  <Icon size={13} strokeWidth={2.2} />
                </span>
                <span className="text-[10.5px] font-bold tabular-nums text-stone-400">
                  0{i + 1}
                </span>
              </div>
              <div className="text-[13px] font-semibold text-stone-800">{title}</div>
              <p className="mt-1 text-[12px] leading-snug text-stone-500">{body}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/60 px-8 py-5">
          <p className="text-[11.5px] leading-snug text-stone-500">
            Hourly demand, interchange and fuel mix from the U.S. Energy Information
            Administration.
            <br />
            Modelled in Databricks; every figure comes from one governed metric definition.
          </p>
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-[13px] font-semibold text-white transition hover:bg-stone-800"
          >
            Explore the grid
            <ArrowRight size={15} strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </div>
  );
}
