import React from 'react';
import { BarChart3, Box, Clock, Database, FileBarChart2, Github, Map, Zap } from 'lucide-react';
import { formatPeriodUtc } from './gridMetrics';

const TABS = [
  { id: 'live', label: 'Live 3D', Icon: Box },
  { id: 'report', label: 'Executive Report', Icon: FileBarChart2 },
  { id: 'analytics', label: 'Analytics 3D', Icon: BarChart3 },
  { id: 'map', label: 'City Map', Icon: Map },
  { id: 'sql', label: 'Semantic SQL', Icon: Database },
];

const CAMERA_PRESETS = [
  { id: 'overview', label: 'Campus' },
  { id: 'substations', label: 'Grid Hub' },
  { id: 'aicampus', label: 'AI Dock' },
  { id: 'top', label: 'Top' },
];

const SHELL =
  'rounded-2xl border border-slate-200/90 bg-white/90 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md';

export default function TopBar({
  currentPeriod,
  activeTab,
  onChangeTab,
  isSemanticOpen,
  onOpenSemantic,
  cameraPreset,
  onChangeCameraPreset,
  isPlaying,
}) {
  const showCamera = activeTab === 'live' || activeTab === 'analytics';

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-40 flex flex-wrap items-center justify-between gap-2 bg-[#F6F1E8]/95 px-3 py-2 backdrop-blur-sm lg:top-3 lg:right-3.5 lg:left-3.5 lg:flex-nowrap lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none">
      {/* Brand */}
      <div className={`pointer-events-auto flex items-center gap-3 px-3 py-2 ${SHELL}`}>
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0C1D33] shadow-sm">
          <Zap className="h-4 w-4 fill-[#F5B942] text-[#F5B942]" />
        </div>
        <div className="leading-tight">
          <h1 className="text-[12.5px] font-bold tracking-[0.14em] text-[#0C1D33]">
            U.S. GRID CONTROL TWIN
          </h1>
          <p className="text-[10.5px] font-medium text-slate-500">
            Databricks Apps · Unity Catalog Metric Views
          </p>
        </div>
        <div className="ml-1 hidden h-7 w-px bg-slate-200 md:block" />
        <a
          href="https://victor-anirah.github.io/databricks-blueprints/sec-xbrl/"
          title="Sprint 2: SEC XBRL Semantic Layer Explorer"
          className="hidden items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-[#0C1D33] xl:flex"
        >
          <span>SEC XBRL</span>
        </a>
        <a
          href="https://victor-anirah.github.io/databricks-blueprints/market-settlement/"
          title="Sprint 3: Kalshi Market Settlement Explorer"
          className="hidden items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-[#0C1D33] xl:flex"
        >
          <span>Market Settlement</span>
        </a>
        <a
          href="https://victor-anirah.github.io/databricks-blueprints/cms-pricing/"
          title="Sprint 4: CMS Medicare Provider Pricing, one metric across three surfaces"
          className="hidden items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-[#0C1D33] xl:flex"
        >
          <span>CMS Pricing</span>
        </a>
        <a
          href="https://victor-anirah.github.io/databricks-blueprints/macro-treasury/"
          title="Sprint 5: Federal Reserve and U.S. Treasury ASOF lakehouse"
          className="hidden items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-[#0C1D33] xl:flex"
        >
          <span>Macro Treasury</span>
        </a>
        <a
          href="https://github.com/Victor-Anirah/databricks-blueprints"
          target="_blank"
          rel="noopener noreferrer"
          title="Source code, notebooks and the EIA fetch scripts"
          className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-[#0C1D33] md:flex"
        >
          <Github className="h-3.5 w-3.5" />
          <span>Source</span>
        </a>
        <div className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] tabular-nums text-slate-700 md:flex">
          <span className="relative flex h-2 w-2">
            {isPlaying && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            )}
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <Clock className="h-3 w-3 text-slate-400" />
          <span>{formatPeriodUtc(currentPeriod)}</span>
        </div>
      </div>

      {/* Tabs */}
      <nav
        aria-label="Primary views"
        className={`pointer-events-auto flex w-full max-w-full items-center gap-0.5 overflow-x-auto p-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:w-auto ${SHELL}`}
      >
        {TABS.map(({ id, label, Icon }) => {
          const active = id === 'sql' ? isSemanticOpen : activeTab === id && !isSemanticOpen;
          return (
            <button
              key={id}
              type="button"
              onClick={() => (id === 'sql' ? onOpenSemantic() : onChangeTab(id))}
              aria-pressed={active}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold transition-all ${
                active
                  ? 'bg-[#0C1D33] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#0C1D33]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#F5B942]' : ''}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Camera presets */}
      <div
        role="group"
        aria-label="Camera presets"
        className={`pointer-events-auto flex items-center gap-0.5 p-1 transition-opacity ${SHELL} ${
          showCamera ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <span className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          View
        </span>
        {CAMERA_PRESETS.map((preset) => {
          const active = cameraPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              tabIndex={showCamera ? 0 : -1}
              onClick={() => onChangeCameraPreset(preset.id)}
              className={`rounded-xl px-2.5 py-1.5 text-[12px] font-semibold transition-all ${
                active
                  ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#0C1D33]'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </header>
  );
}
