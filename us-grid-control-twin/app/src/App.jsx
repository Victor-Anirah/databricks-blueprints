import React, { useCallback, useEffect, useState } from 'react';
import GridScene3D from './scene/GridScene3D';
import TopBar from './components/TopBar';
import LeftKpiRail from './components/LeftKpiRail';
import RightWhatIfPanel from './components/RightWhatIfPanel';
import BottomTimeline from './components/BottomTimeline';
import useNarrow from './useNarrow';
import SemanticLayerModal from './components/SemanticLayerModal';
import ExecutiveReportView from './components/ExecutiveReportView';
import StoryIntro from './components/StoryIntro';
import CityMapView from './components/CityMapView';

export default function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [hourIndex, setHourIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  // 'live' | 'report' | 'analytics'. Semantic SQL is a slide-over on top.
  const [activeTab, setActiveTab] = useState('live');
  const narrow = useNarrow();
  const [semanticOpen, setSemanticOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(true);
  const [headline, setHeadline] = useState(null);

  const [selectedRegionId, setSelectedRegionId] = useState('ERCO');
  const [cameraPreset, setCameraPreset] = useState('overview');

  const [whatIfRegionId, setWhatIfRegionId] = useState('ERCO');
  const [whatIfAiLoadGw, setWhatIfAiLoadGw] = useState(0);

  // Load the live EIA grid dataset.
  useEffect(() => {
    let active = true;
    fetch('./data/grid_data.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading grid telemetry`);
        return res.json();
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        const total = Array.isArray(json?.periods) ? json.periods.length : 0;

        // Open on the hour the grid worked hardest. Landing on the last hour meant
        // landing at 04:00 UTC, an overnight trough: every region slack, nothing to see.
        let bestHour = total > 0 ? total - 1 : 0;
        let bestLoad = -Infinity;
        let peak = null;
        const regions = Array.isArray(json?.regions) ? json.regions : [];
        for (let h = 0; h < total; h += 1) {
          let sum = 0;
          regions.forEach((r) => {
            const v = Number(r?.series?.[h]?.demandGw);
            if (Number.isFinite(v)) sum += v;
          });
          if (sum > bestLoad) {
            bestLoad = sum;
            bestHour = h;
          }
        }
        // Name the single most loaded region at that hour, for the intro copy.
        let tightest = Infinity;
        regions.forEach((r) => {
          const v = Number(r?.series?.[bestHour]?.demandGw);
          const cap = Number(r?.capacityGw) || 0;
          if (!Number.isFinite(v) || !cap) return;
          if (!peak || v > peak.gw) peak = { name: r.name || r.id, gw: v, cap };
          const spare = ((cap - v) / cap) * 100;
          if (spare < tightest) tightest = spare;
        });
        setHourIndex(bestHour);
        setHeadline(
          peak
            ? {
                region: peak.name,
                gw: peak.gw.toFixed(1),
                tightestPct: Number.isFinite(tightest) ? Math.round(tightest) : null
              }
            : null
        );
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load EIA grid telemetry');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalHours = Array.isArray(data?.periods) ? data.periods.length : 0;

  // Playback loop across every EIA hour.
  useEffect(() => {
    if (!isPlaying || totalHours < 2) return undefined;
    const timer = setInterval(
      () => setHourIndex((prev) => (prev + 1) % totalHours),
      playbackSpeed === 2 ? 360 : 720
    );
    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, totalHours]);

  const handleTogglePlay = useCallback(() => {
    if (totalHours < 2) return;
    if (!isPlaying && hourIndex >= totalHours - 1) setHourIndex(0);
    setIsPlaying((p) => !p);
  }, [isPlaying, hourIndex, totalHours]);

  const handleScrub = useCallback((idx) => {
    setIsPlaying(false);
    setHourIndex(idx);
  }, []);

  const handleChangeTab = useCallback((tab) => {
    setActiveTab(tab);
    setSemanticOpen(false);
  }, []);

  const handleChangeWhatIfRegion = useCallback((id) => {
    setWhatIfRegionId(id);
    // Keep the 3D campus on the region being tested.
    setSelectedRegionId((prev) => (prev === 'US6' ? prev : id));
  }, []);

  const handleChangeAiLoad = useCallback(
    (gw) => {
      setWhatIfAiLoadGw(gw);
      setSelectedRegionId((prev) => (prev === 'US6' || prev === whatIfRegionId ? prev : whatIfRegionId));
    },
    [whatIfRegionId]
  );

  // Jump from a region in the 3D model straight to that operator on the map.
  const handleShowOnMap = useCallback((id) => {
    setSelectedRegionId(id);
    setSemanticOpen(false);
    setActiveTab('map');
  }, []);

  const handleInspectRegion = useCallback((id) => {
    setSelectedRegionId(id);
    setCameraPreset('overview');
    setActiveTab('live');
    setSemanticOpen(false);
  }, []);

  const handleCloseSemantic = useCallback(() => setSemanticOpen(false), []);

  const periods = Array.isArray(data?.periods) ? data.periods : [];
  const currentPeriod = periods[hourIndex] || '';
  const viewMode = activeTab === 'analytics' ? 'analytics' : 'operations';
  const showHud = activeTab !== 'report' && activeTab !== 'map';
  // The map reads the same hour as the 3D view, so it needs the same transport.
  const showTimeline = activeTab !== 'report';

  return (
    <div
      className={
        narrow
          ? 'relative min-h-screen w-full overflow-x-hidden bg-[#F6F1E8] text-slate-800 antialiased'
          : 'relative h-screen w-screen overflow-hidden bg-[#F6F1E8] text-slate-800 antialiased'
      }
    >
      {/* Full-bleed 3D campus canvas (kept mounted so camera state survives tab switches). */}
      <div
        className={narrow ? 'relative z-0 h-[52vh] w-full pt-[104px]' : 'absolute inset-0 z-0'}
        aria-hidden={!showHud}
      >
        <GridScene3D
          data={data}
          hourIndex={hourIndex}
          selectedRegionId={selectedRegionId}
          onSelectRegion={setSelectedRegionId}
          viewMode={viewMode}
          cameraPreset={cameraPreset}
          whatIfAiLoadGw={whatIfAiLoadGw}
          whatIfRegionId={whatIfRegionId}
          onShowOnMap={handleShowOnMap}
        />
      </div>

      {loading && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center">
          <div className="rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 text-[12.5px] font-medium text-slate-600 shadow-lg">
            Loading live EIA grid telemetry...
          </div>
        </div>
      )}

      {error && !loading && (
        <div className="fixed inset-0 z-30 flex items-center justify-center">
          <div className="max-w-md rounded-2xl border border-red-200 bg-white px-5 py-4 text-[12.5px] shadow-lg">
            <div className="mb-1 font-semibold text-red-600">Telemetry feed unavailable</div>
            <p className="text-slate-600">{error}</p>
          </div>
        </div>
      )}

      <TopBar
        currentPeriod={currentPeriod}
        activeTab={activeTab}
        onChangeTab={handleChangeTab}
        isSemanticOpen={semanticOpen}
        onOpenSemantic={() => setSemanticOpen(true)}
        cameraPreset={cameraPreset}
        onChangeCameraPreset={setCameraPreset}
        isPlaying={isPlaying}
      />

      {showHud && data && (
        <div className={narrow ? 'relative z-20 flex flex-col gap-3 px-3.5 pb-6' : 'contents'}>
          <LeftKpiRail
            narrow={narrow}
            data={data}
            hourIndex={hourIndex}
            selectedRegionId={selectedRegionId}
            onSelectRegion={setSelectedRegionId}
            whatIfAiLoadGw={whatIfAiLoadGw}
            whatIfRegionId={whatIfRegionId}
            onSelectHour={handleScrub}
          />
          <RightWhatIfPanel
            narrow={narrow}
            data={data}
            hourIndex={hourIndex}
            whatIfRegionId={whatIfRegionId}
            onChangeWhatIfRegionId={handleChangeWhatIfRegion}
            whatIfAiLoadGw={whatIfAiLoadGw}
            onChangeWhatIfAiLoadGw={handleChangeAiLoad}
            onResetWhatIf={() => setWhatIfAiLoadGw(0)}
          />
        </div>
      )}

      <CityMapView
        active={activeTab === 'map'}
        selectedRegionId={selectedRegionId}
        data={data}
        hourIndex={hourIndex}
      />

      {activeTab === 'report' && data && (
        <ExecutiveReportView
          data={data}
          hourIndex={hourIndex}
          onSelectHour={handleScrub}
          selectedRegionId={selectedRegionId}
          onInspectRegion={handleInspectRegion}
          whatIfAiLoadGw={whatIfAiLoadGw}
          whatIfRegionId={whatIfRegionId}
          onOpenSimulator={() => handleChangeTab('live')}
        />
      )}

      {showTimeline && data && (
        <BottomTimeline
          narrow={narrow}
          periods={periods}
          hourIndex={hourIndex}
          onChangeHourIndex={handleScrub}
          isPlaying={isPlaying}
          onTogglePlay={handleTogglePlay}
          playbackSpeed={playbackSpeed}
          onToggleSpeed={() => setPlaybackSpeed((s) => (s === 1 ? 2 : 1))}
          source={data.source}
          span={data.span}
        />
      )}

      <SemanticLayerModal isOpen={semanticOpen} onClose={handleCloseSemantic} />

      <StoryIntro
        open={introOpen && !loading && !error}
        onDismiss={() => setIntroOpen(false)}
        span={data?.span}
        peakRegion={headline?.region}
        peakGw={headline?.gw}
        tightestPct={headline?.tightestPct}
      />
    </div>
  );
}
