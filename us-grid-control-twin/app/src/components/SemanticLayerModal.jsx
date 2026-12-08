import React, { useEffect, useState } from 'react';
import { X, Database, Copy, Check, ShieldCheck, FileCode2, ArrowRight } from 'lucide-react';

export const UC_METRIC_VIEW_SQL = `-- Unity Catalog Metric View for the U.S. Grid Control Twin
-- Defines one governed semantic layer powering BI dashboards, AI/BI Genie,
-- and the 3D operational control-room Databricks App.

CREATE OR REPLACE VIEW workspace.grid_twin.mv_us_grid_telemetry
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: >
  Governed semantic metrics for U.S. Balancing Authority hourly grid operations
  built on live EIA Open Data API v2 telemetry (EIA-930).
source: workspace.grid_twin.gold_grid_hourly_metrics

dimensions:
  - name: Balancing Authority
    expr: region_id
  - name: Region Name
    expr: region_name
  - name: Hour UTC
    expr: period_ts
  - name: Period Key
    expr: period
  - name: Grid Date
    expr: DATE(period_ts)

measures:
  - name: Net Demand GW
    expr: AVG(demand_gw)
  - name: Hourly Ramp GW/hr
    expr: AVG(ramp_gw_hr)
  - name: Renewable Share %
    expr: >
      100.0 * SUM(wind_gw + solar_gw + hydro_gw)
      / NULLIF(SUM(gas_gw + wind_gw + solar_gw + nuclear_gw + coal_gw + hydro_gw), 0)
  - name: Reserve Headroom %
    expr: >
      100.0 * SUM(capacity_gw - demand_gw)
      / NULLIF(SUM(capacity_gw), 0)
  - name: Peak Demand GW
    expr: MAX(demand_gw)
  - name: Net Interchange GW
    expr: AVG(interchange_gw)
$$;

-- Example governed query consumed by BI tools, Genie, and the Databricks App backend
SELECT
  \`Balancing Authority\`,
  \`Region Name\`,
  \`Period Key\`,
  ROUND(MEASURE(\`Net Demand GW\`), 2)        AS demand_gw,
  ROUND(MEASURE(\`Hourly Ramp GW/hr\`), 2)    AS ramp_gw_hr,
  ROUND(MEASURE(\`Renewable Share %\`), 1)    AS renewable_pct,
  ROUND(MEASURE(\`Reserve Headroom %\`), 1)   AS reserve_headroom_pct,
  ROUND(MEASURE(\`Net Interchange GW\`), 2)   AS interchange_gw
FROM workspace.grid_twin.mv_us_grid_telemetry
GROUP BY
  \`Balancing Authority\`,
  \`Region Name\`,
  \`Period Key\`
ORDER BY
  \`Period Key\` ASC,
  \`Balancing Authority\` ASC;`;


const SQL_KEYWORDS =
  /\b(CREATE|OR|REPLACE|VIEW|WITH|METRICS|LANGUAGE|YAML|AS|SELECT|FROM|GROUP|BY|ORDER|ASC|ROUND|MEASURE|SUM|AVG|MAX|NULLIF|DATE)\b/g;

function SqlLine({ line }) {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('--')) {
    return <span className="italic text-slate-500">{line}</span>;
  }
  if (/^\s*-?\s*(name|expr|version|comment|source|dimensions|measures):/.test(line)) {
    const m = line.match(/^(\s*-?\s*)(\w+)(:)(.*)$/);
    if (m) {
      return (
        <span>
          {m[1]}
          <span className="text-sky-300">{m[2]}</span>
          {m[3]}
          <span className="text-amber-200">{m[4]}</span>
        </span>
      );
    }
  }
  const parts = line.split(SQL_KEYWORDS);
  return (
    <span>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="font-semibold text-[#F5B942]">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </span>
  );
}

export default function SemanticLayerModal({ isOpen, onClose }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(UC_METRIC_VIEW_SQL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const consumers = [
    { name: 'AI/BI Dashboards', detail: 'Executive reporting' },
    { name: 'Genie', detail: 'Natural-language Q&A' },
    { name: 'This Databricks App', detail: 'Live 3D + Executive Report' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="semantic-sql-title"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-[720px] flex-col border-l border-slate-200 bg-white shadow-[0_0_60px_rgba(15,23,42,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0C1D33]">
              <Database className="h-4 w-4 text-[#F5B942]" />
            </div>
            <div>
              <h2 id="semantic-sql-title" className="text-[15px] font-semibold text-[#0C1D33]">
                Unity Catalog Metric View
              </h2>
              <p className="font-mono text-[11.5px] text-slate-500">workspace.grid_twin.mv_us_grid_telemetry</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Semantic SQL panel"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#0C1D33]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto bg-[#F8FAFC] px-6 py-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-1.5 flex items-center gap-2 text-[12px] font-semibold text-[#0C1D33]">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              One governed definition. Zero metric drift.
            </div>
            <p className="text-[12.5px] leading-relaxed text-slate-600">
              Net Demand, Hourly Ramp, Renewable Share, and Reserve Headroom are defined once in the lakehouse.
              Executive dashboards, Genie questions, and this operational app all evaluate the same SQL, so a VP
              report and a control-room screen can never disagree.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">EIA API v2</span>
              <ArrowRight className="h-3 w-3 text-slate-300" />
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
                Bronze / Silver / Gold Delta
              </span>
              <ArrowRight className="h-3 w-3 text-slate-300" />
              <span className="rounded-lg bg-[#0C1D33] px-2 py-1 text-white">
                <span className="text-[#F5B942]">UC</span> Metric View
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {consumers.map((c) => (
                <div key={c.name} className="rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                  <div className="text-[11.5px] font-semibold text-[#0C1D33]">{c.name}</div>
                  <div className="text-[10.5px] text-slate-500">{c.detail}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
              <div className="flex items-center gap-2 font-mono text-[11.5px] text-slate-600">
                <FileCode2 className="h-3.5 w-3.5 text-slate-400" />
                databricks/02_uc_metric_view.sql
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:text-[#0C1D33]"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy SQL
                  </>
                )}
              </button>
            </div>
            <pre className="overflow-x-auto bg-[#0C1D33] p-4 font-mono text-[11.5px] leading-relaxed text-slate-100">
              <code>
                {UC_METRIC_VIEW_SQL.split('\n').map((line, i) => (
                  <div key={i}>
                    <SqlLine line={line} />
                    {line.length === 0 ? ' ' : null}
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
