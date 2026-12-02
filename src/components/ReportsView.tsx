import { BarChart3, Download, FileDown, FileText, Filter, Image as ImageIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AgencyStatus,
  EsriLayerId,
  SeismicAgency,
  SeismicEvent,
  SeverityLevel,
} from '../types/seismic';
import { renderEventCard4x5, renderHistorySummaryImage } from '../utils/canvasGenerator';
import { exportHistoryReportPdf, exportSingleEventPdf } from '../utils/pdfExporter';
import {
  SEVERITY_META,
  formatPanamaDateTime,
  getPanamaDateString,
  parsePanamaDateBoundaryMs,
} from '../utils/seismicFormat';

interface ReportsViewProps {
  events: SeismicEvent[];
  selectedEvent: SeismicEvent | null;
  esriLayer: EsriLayerId;
  startDate: string;
  endDate: string;
  onChangeDateRange: (start: string, end: string) => void;
  agencyStatuses: AgencyStatus[];
  activeAgencies: SeismicAgency[];
  loading: boolean;
}

type ReportsSubTab = 'overview' | 'histogram';

const ALL_REPORT_AGENCIES: SeismicAgency[] = ['IGC-UP', 'IGC-X', 'USGS', 'EMSC'];

interface MagnitudeBinDatum {
  binStart: number;
  label: string;
  intervalText: string;
  count: number;
  pct: number;
  color: string;
  severityLabel: string;
  byAgency: Record<SeismicAgency, number>;
}

function getBinColorAndSeverity(binStart: number): { color: string; severityLabel: string } {
  if (binStart >= 6.0) return { color: SEVERITY_META.CRITICO.hex, severityLabel: 'Crítico' };
  if (binStart >= 5.0) return { color: SEVERITY_META.ALTO.hex, severityLabel: 'Alto' };
  if (binStart >= 3.5) return { color: SEVERITY_META.MODERADO.hex, severityLabel: 'Moderado' };
  return { color: SEVERITY_META.BAJO.hex, severityLabel: 'Bajo' };
}

function HistogramTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: MagnitudeBinDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg p-3 text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
          Mag. {d.intervalText}
        </span>
        <span
          className="font-mono font-semibold text-[11px]"
          style={{ color: d.color }}
        >
          {d.severityLabel}
        </span>
      </div>
      <div className="font-mono tabular-nums text-sm font-extrabold text-slate-900 dark:text-white">
        {d.count} {d.count === 1 ? 'sismo' : 'sismos'}{' '}
        <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
          ({d.pct.toFixed(1)}%)
        </span>
      </div>
      {d.count > 0 && (
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
          {ALL_REPORT_AGENCIES.map((ag) => (
            <span key={ag}>
              {ag}: <strong>{d.byAgency[ag]}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ReportsView({
  events,
  selectedEvent,
  esriLayer,
  startDate,
  endDate,
  onChangeDateRange,
  agencyStatuses,
  activeAgencies,
  loading,
}: ReportsViewProps) {
  const hiddenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [subTab, setSubTab] = useState<ReportsSubTab>('overview');
  const [busySingle, setBusySingle] = useState(false);

  // Filters for Statistical Report, Catalog & Histogram
  const [minMag, setMinMag] = useState<number>(0);
  const [maxMag, setMaxMag] = useState<number>(10);
  const [reportAgencies, setReportAgencies] = useState<SeismicAgency[]>(ALL_REPORT_AGENCIES);
  const [manualEventId, setManualEventId] = useState<string>('');

  const filteredReportEvents = useMemo(() => {
    const startMs = startDate ? parsePanamaDateBoundaryMs(startDate, 'start') : 0;
    const endMs = endDate ? parsePanamaDateBoundaryMs(endDate, 'end') : Infinity;
    const low = Math.min(minMag, maxMag);
    const high = Math.max(minMag, maxMag);
    return events.filter(
      (ev) =>
        ev.timestamp >= startMs &&
        ev.timestamp <= endMs &&
        ev.magnitude >= low &&
        ev.magnitude <= high &&
        reportAgencies.includes(ev.source)
    );
  }, [events, startDate, endDate, minMag, maxMag, reportAgencies]);

  const selectableEvents = useMemo(
    () => (filteredReportEvents.length > 0 ? filteredReportEvents : events),
    [filteredReportEvents, events]
  );

  const activeEvent = useMemo(() => {
    if (manualEventId) {
      const manual = selectableEvents.find((ev) => ev.id === manualEventId);
      if (manual) return manual;
    }
    if (selectedEvent && selectableEvents.some((ev) => ev.id === selectedEvent.id)) {
      return selectedEvent;
    }
    return selectableEvents[0] ?? null;
  }, [manualEventId, selectableEvents, selectedEvent]);

  const toggleReportAgency = (agency: SeismicAgency) => {
    setReportAgencies((prev) => {
      if (prev.includes(agency)) {
        if (prev.length === 1) return prev;
        return prev.filter((a) => a !== agency);
      }
      return [...prev, agency];
    });
  };

  const hasCustomReportFilters =
    minMag > 0 || maxMag < 10 || reportAgencies.length !== ALL_REPORT_AGENCIES.length;

  const resetReportFilters = () => {
    setMinMag(0);
    setMaxMag(10);
    setReportAgencies(ALL_REPORT_AGENCIES);
  };

  const agencyBreakdown = useMemo(() => {
    const counts: Record<SeismicAgency, number> = { 'IGC-UP': 0, 'IGC-X': 0, USGS: 0, EMSC: 0 };
    for (const ev of filteredReportEvents) {
      counts[ev.source] += 1;
    }
    return counts;
  }, [filteredReportEvents]);

  const severityBreakdown = useMemo(() => {
    const counts: Record<SeverityLevel, number> = {
      BAJO: 0,
      MODERADO: 0,
      ALTO: 0,
      CRITICO: 0,
    };
    for (const ev of filteredReportEvents) {
      counts[ev.severity] += 1;
    }
    return counts;
  }, [filteredReportEvents]);

  const histogramData = useMemo<MagnitudeBinDatum[]>(() => {
    const minObserved = filteredReportEvents.length
      ? Math.floor(Math.min(...filteredReportEvents.map((e) => e.magnitude)) * 2) / 2
      : 2.0;
    const maxObserved = filteredReportEvents.length
      ? Math.floor(Math.max(...filteredReportEvents.map((e) => e.magnitude)) * 2) / 2
      : 5.5;

    const minBin = Math.min(2.0, Math.max(0, minObserved));
    const maxBin = Math.max(5.5, maxObserved);

    const binsMap = new Map<number, MagnitudeBinDatum>();
    for (let b = minBin; b <= maxBin + 0.001; b += 0.5) {
      const binStart = Number(b.toFixed(1));
      const upperInclusive = Number((binStart + 0.4).toFixed(1));
      const upperExclusive = Number((binStart + 0.5).toFixed(1));
      const { color, severityLabel } = getBinColorAndSeverity(binStart);
      binsMap.set(binStart, {
        binStart,
        label: `${binStart.toFixed(1)}–${upperInclusive.toFixed(1)}`,
        intervalText: `[${binStart.toFixed(1)}, ${upperExclusive.toFixed(1)})`,
        count: 0,
        pct: 0,
        color,
        severityLabel,
        byAgency: { 'IGC-UP': 0, 'IGC-X': 0, USGS: 0, EMSC: 0 },
      });
    }

    for (const ev of filteredReportEvents) {
      const binStart = Number((Math.floor(Math.max(0, ev.magnitude) * 2) / 2).toFixed(1));
      const entry = binsMap.get(binStart);
      if (entry) {
        entry.count += 1;
        entry.byAgency[ev.source] += 1;
      }
    }

    const total = filteredReportEvents.length || 1;
    return Array.from(binsMap.values()).map((d) => ({
      ...d,
      pct: filteredReportEvents.length ? (d.count / total) * 100 : 0,
    }));
  }, [filteredReportEvents]);

  const histogramStats = useMemo(() => {
    if (filteredReportEvents.length === 0) {
      return {
        avgMag: null as number | null,
        maxMag: null as number | null,
        modalBin: null as MagnitudeBinDatum | null,
      };
    }
    const avgMag =
      filteredReportEvents.reduce((acc, ev) => acc + ev.magnitude, 0) /
      filteredReportEvents.length;
    const maxMagVal = Math.max(...filteredReportEvents.map((ev) => ev.magnitude));
    const modalBin = [...histogramData].sort((a, b) => b.count - a.count)[0] ?? null;
    return { avgMag, maxMag: maxMagVal, modalBin };
  }, [filteredReportEvents, histogramData]);

  const applyDatePreset = (days: number) => {
    const now = Date.now();
    onChangeDateRange(
      getPanamaDateString(now - days * 86_400_000),
      getPanamaDateString(now)
    );
  };

  const magRangeText =
    minMag === 0 && maxMag === 10
      ? 'Todas'
      : `M ${Math.min(minMag, maxMag).toFixed(1)} – ${
          maxMag >= 10 ? '10+' : Math.max(minMag, maxMag).toFixed(1)
        }`;

  const filterSummary = `${startDate} a ${endDate} (Hora Panamá) · Magnitud: ${magRangeText} · Agencias: ${reportAgencies
    .map((ag) => `${ag} (${agencyBreakdown[ag]})`)
    .join(', ')}`;

  const handleExportSingleWithGraphic = async () => {
    if (!activeEvent) return;
    setBusySingle(true);
    try {
      let dataUrl = '';
      if (hiddenCanvasRef.current) {
        dataUrl = await renderEventCard4x5(hiddenCanvasRef.current, activeEvent, {
          template: 'scientific-light',
          esriLayer,
          customNote: 'Ficha técnica oficial de monitoreo sísmico.',
          zoom: 8,
        });
      }
      exportSingleEventPdf(activeEvent, dataUrl);
    } finally {
      setBusySingle(false);
    }
  };

  const handleExportSinglePng = async () => {
    if (!activeEvent || !hiddenCanvasRef.current) return;
    setBusySingle(true);
    try {
      const dataUrl = await renderEventCard4x5(hiddenCanvasRef.current, activeEvent, {
        template: 'official-dark',
        esriLayer,
        customNote: 'Boletín técnico generado por GeoAlert-pa.',
        zoom: 8,
      });
      if (dataUrl) {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `boletin-${activeEvent.source.toLowerCase()}-M${activeEvent.magnitude.toFixed(
          1
        )}.png`;
        a.click();
      }
    } finally {
      setBusySingle(false);
    }
  };

  const handleExportConsolidatedPng = () => {
    const dataUrl = renderHistorySummaryImage(filteredReportEvents, filterSummary);
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `reporte-consolidado-${getPanamaDateString()}.png`;
    a.click();
  };

  const maxSevCount = Math.max(1, ...Object.values(severityBreakdown));
  const maxAgencyCount = Math.max(1, ...Object.values(agencyBreakdown));

  return (
    <div className="space-y-6">
      <canvas ref={hiddenCanvasRef} className="hidden" />

      {/* Sub-navigation inside Reportes */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-2.5">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Vistas de reportes">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'overview'}
            onClick={() => setSubTab('overview')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'overview'
                ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Resumen y Exportación
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'histogram'}
            onClick={() => setSubTab('histogram')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'histogram'
                ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Histograma de Magnitud
          </button>
        </div>

        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
          Periodo activo (Panamá UTC-5): {startDate} a {endDate} · {filteredReportEvents.length} sismos
        </span>
      </div>

      {/* Shared Statistical & Catalog Filters (Periodo, Magnitudes, Agencias) */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Filter className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Filtros del Informe Estadístico, Catálogo e Histograma
          </div>
          {hasCustomReportFilters && (
            <button
              type="button"
              onClick={resetReportFilters}
              className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
            >
              Restablecer filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          {/* Periodo de tiempo */}
          <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
            <div>
              <label
                htmlFor="rep-start"
                className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
              >
                Desde (Panamá)
              </label>
              <input
                id="rep-start"
                type="date"
                value={startDate}
                onChange={(e) => onChangeDateRange(e.target.value, endDate)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="rep-end"
                className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
              >
                Hasta (Panamá)
              </label>
              <input
                id="rep-end"
                type="date"
                value={endDate}
                onChange={(e) => onChangeDateRange(startDate, e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="col-span-2 sm:col-span-1 flex items-center gap-1">
              {[
                { label: '24h', days: 1 },
                { label: '7d', days: 7 },
                { label: '30d', days: 30 },
                { label: '90d', days: 90 },
              ].map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => applyDatePreset(p.days)}
                  className="flex-1 px-1.5 py-1.5 text-[11px] font-mono font-semibold rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Magnitudes */}
          <div className="lg:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="rep-min-mag"
                className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
              >
                Mag. mínima
              </label>
              <select
                id="rep-min-mag"
                value={minMag}
                onChange={(e) => setMinMag(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value={0}>Todas (≥ 0.0)</option>
                <option value={2.0}>M ≥ 2.0</option>
                <option value={2.5}>M ≥ 2.5</option>
                <option value={3.5}>M ≥ 3.5</option>
                <option value={4.5}>M ≥ 4.5</option>
                <option value={5.0}>M ≥ 5.0</option>
                <option value={6.0}>M ≥ 6.0</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="rep-max-mag"
                className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
              >
                Mag. máxima
              </label>
              <select
                id="rep-max-mag"
                value={maxMag}
                onChange={(e) => setMaxMag(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value={10}>Sin límite</option>
                <option value={3.4}>M ≤ 3.4</option>
                <option value={4.9}>M ≤ 4.9</option>
                <option value={5.9}>M ≤ 5.9</option>
                <option value={6.9}>M ≤ 6.9</option>
              </select>
            </div>
          </div>

          {/* Agencias */}
          <div className="lg:col-span-4">
            <span className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1">
              Agencias incluidas en el reporte
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {ALL_REPORT_AGENCIES.map((ag) => {
                const selected = reportAgencies.includes(ag);
                const enabledGlobally = activeAgencies.includes(ag);
                return (
                  <button
                    key={ag}
                    type="button"
                    onClick={() => toggleReportAgency(ag)}
                    title={
                      enabledGlobally
                        ? `Incluir o excluir ${ag} en reportes`
                        : `${ag} está desactivada en la barra superior`
                    }
                    className={`px-2.5 py-1.5 text-[11px] font-mono font-semibold rounded-md border transition-colors ${
                      selected
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {ag}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {subTab === 'overview' ? (
        <>
          {/* Top Export Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Consolidated Report Card */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between space-y-5">
              <div className="space-y-2">
                <div className="text-xs font-mono text-sky-600 dark:text-sky-400 font-semibold">
                  REPORTE CONSOLIDADO MULTIFUENTE
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Informe Estadístico y Catálogo de Eventos
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Incluye resumen cuantitativo, desglose por agencia ({reportAgencies.join(', ')}), distribución de severidad y tabla cronológica de los {filteredReportEvents.length} sismos filtrados (Hora Local de Panamá).
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-slate-800 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Eventos</div>
                  <div className="text-xl font-bold text-slate-900 dark:text-white">
                    {filteredReportEvents.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Mag. Máx</div>
                  <div className="text-xl font-bold text-slate-900 dark:text-white">
                    {filteredReportEvents.length
                      ? Math.max(...filteredReportEvents.map((e) => e.magnitude)).toFixed(1)
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Alto/Crítico</div>
                  <div className="text-xl font-bold text-rose-600 dark:text-rose-400">
                    {severityBreakdown.ALTO + severityBreakdown.CRITICO}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={filteredReportEvents.length === 0}
                  onClick={() => exportHistoryReportPdf(filteredReportEvents, filterSummary)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950 hover:opacity-90 disabled:opacity-40 transition-opacity"
                >
                  <FileDown className="w-4 h-4" />
                  Descargar Reporte PDF
                </button>
                <button
                  type="button"
                  disabled={filteredReportEvents.length === 0}
                  onClick={handleExportConsolidatedPng}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Descargar Reporte Imagen (PNG)
                </button>
              </div>
            </section>

            {/* Single Event Bulletin Card with Manual Event Selector */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div>
                  <div className="text-xs font-mono text-sky-600 dark:text-sky-400 font-semibold">
                    BOLETÍN INDIVIDUAL DE EVENTO
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Ficha Técnica con Mapa Esri
                  </h2>
                </div>

                {/* Manual Event Dropdown Selector */}
                <div>
                  <label
                    htmlFor="report-single-event-select"
                    className="block text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Seleccionar evento para emitir ficha
                  </label>
                  <select
                    id="report-single-event-select"
                    value={activeEvent?.id ?? ''}
                    onChange={(e) => setManualEventId(e.target.value)}
                    disabled={selectableEvents.length === 0}
                    className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-50"
                  >
                    {selectableEvents.length === 0 ? (
                      <option value="">Sin eventos disponibles</option>
                    ) : (
                      selectableEvents.slice(0, 120).map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          [{ev.source}] M {ev.magnitude.toFixed(1)} · {ev.place} (
                          {formatPanamaDateTime(ev.timestamp)})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {activeEvent ? (
                  <div className="rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      M {activeEvent.magnitude.toFixed(1)} · {activeEvent.place}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {activeEvent.source} · {formatPanamaDateTime(activeEvent.timestamp)} · Prof.{' '}
                      {activeEvent.depthKm.toFixed(1)} km
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Selecciona un sismo en la lista desplegable para generar su boletín individual.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={!activeEvent || busySingle}
                  onClick={handleExportSingleWithGraphic}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-md bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-40 transition-colors"
                >
                  <FileDown className="w-4 h-4" />
                  {busySingle ? 'Generando PDF...' : 'Exportar Ficha PDF (con Mapa)'}
                </button>
                <button
                  type="button"
                  disabled={!activeEvent || busySingle}
                  onClick={handleExportSinglePng}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ImageIcon className="w-4 h-4" />
                  Exportar Imagen 4:5 (PNG)
                </button>
              </div>
            </section>
          </div>

          {/* Distribution Analytics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Distribución por Nivel de Severidad
              </h3>
              <div className="space-y-3">
                {(['CRITICO', 'ALTO', 'MODERADO', 'BAJO'] as const).map((lvl) => {
                  const meta = SEVERITY_META[lvl];
                  const count = severityBreakdown[lvl];
                  const pct = Math.round((count / maxSevCount) * 100);
                  return (
                    <div key={lvl} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className={`font-semibold ${meta.badgeTextClass}`}>
                          {meta.glyph} {meta.label}
                        </span>
                        <span className="tabular-nums text-slate-700 dark:text-slate-300">
                          {count} eventos
                        </span>
                      </div>
                      <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: meta.hex }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Cobertura por Agencia Sismológica
              </h3>
              <div className="space-y-3">
                {(
                  [
                    { id: 'IGC-UP', label: 'IGC-UP (Universidad de Panamá)', color: '#0284C7' },
                    { id: 'IGC-X', label: 'IGC-X (@igcpanamaup · Feed X)', color: '#0EA5E9' },
                    { id: 'USGS', label: 'USGS (United States Geological Survey)', color: '#0D9488' },
                    { id: 'EMSC', label: 'EMSC (European-Mediterranean)', color: '#6366F1' },
                  ] as const
                ).map((ag) => {
                  const count = agencyBreakdown[ag.id];
                  const pct = Math.round((count / maxAgencyCount) * 100);
                  const isActive = activeAgencies.includes(ag.id);
                  const isIncludedInReport = reportAgencies.includes(ag.id);
                  const st = agencyStatuses.find((s) => s.source === ag.id);

                  let dotColor = 'bg-slate-400';
                  let statusText = 'Desactivada';
                  let textColor = 'text-slate-500 dark:text-slate-400';
                  if (!isIncludedInReport) {
                    dotColor = 'bg-slate-400';
                    statusText = 'Excluida del filtro';
                    textColor = 'text-slate-500 dark:text-slate-400';
                  } else if (isActive) {
                    if (loading && !st) {
                      dotColor = 'bg-sky-500 animate-pulse';
                      statusText = 'Conectando...';
                      textColor = 'text-sky-600 dark:text-sky-400';
                    } else if (st?.ok && st.mode === 'snapshot') {
                      dotColor = 'bg-amber-500';
                      statusText = 'Respaldo local';
                      textColor = 'text-amber-600 dark:text-amber-400';
                    } else if (st?.ok) {
                      dotColor = 'bg-emerald-500';
                      statusText = 'Conectado';
                      textColor = 'text-emerald-600 dark:text-emerald-400';
                    } else if (st && !st.ok) {
                      dotColor = 'bg-rose-500';
                      statusText = 'Sin conexión';
                      textColor = 'text-rose-600 dark:text-rose-400';
                    }
                  }

                  return (
                    <div
                      key={ag.id}
                      className="space-y-1.5 rounded-md border border-slate-100 dark:border-slate-800/80 p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {ag.label}
                        </span>
                        <div className="flex items-center gap-3">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${textColor}`}
                          >
                            <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
                            {statusText}
                          </span>
                          <span className="tabular-nums text-slate-700 dark:text-slate-300">
                            {count} eventos
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded transition-all duration-300"
                          style={{ width: `${pct}%`, backgroundColor: ag.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      ) : (
        /* Histogram View with Recharts (0.5 magnitude bins) */
        <div className="space-y-6">
          {/* Period KPI Summary */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div>
              <div className="text-xs font-mono text-sky-600 dark:text-sky-400 font-semibold">
                DISTRIBUCIÓN ESTADÍSTICA · INTERVALOS DE 0.5 MAG.
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                Histograma de Frecuencia Sísmica por Magnitud
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Conteo de eventos agrupados en rangos de 0.5 unidades de magnitud para los filtros activos en Hora Local de Panamá (UTC-5).
              </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 font-mono tabular-nums">
              <div className="rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Total filtrado</div>
                <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {filteredReportEvents.length}
                </div>
              </div>
              <div className="rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Rango modal (0.5)</div>
                <div className="text-xl font-bold text-sky-600 dark:text-sky-400 mt-0.5">
                  {histogramStats.modalBin && histogramStats.modalBin.count > 0
                    ? `M ${histogramStats.modalBin.label}`
                    : '—'}
                </div>
              </div>
              <div className="rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Magnitud media</div>
                <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {histogramStats.avgMag != null ? `M ${histogramStats.avgMag.toFixed(2)}` : '—'}
                </div>
              </div>
              <div className="rounded-md bg-slate-50 dark:bg-slate-900/70 border border-slate-100 dark:border-slate-800 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Magnitud máxima</div>
                <div className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                  {histogramStats.maxMag != null ? `M ${histogramStats.maxMag.toFixed(1)}` : '—'}
                </div>
              </div>
            </div>
          </section>

          {/* Recharts BarChart Histogram */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Frecuencia por Intervalo de Magnitud (bins de 0.5)
              </h3>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                {(['BAJO', 'MODERADO', 'ALTO', 'CRITICO'] as const).map((lvl) => (
                  <span key={lvl} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs"
                      style={{ backgroundColor: SEVERITY_META[lvl].hex }}
                      aria-hidden="true"
                    />
                    {SEVERITY_META[lvl].label}
                  </span>
                ))}
              </div>
            </div>

            {filteredReportEvents.length === 0 ? (
              <div className="h-[340px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Sin sismos registrados para los filtros seleccionados
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Ajusta el periodo de tiempo, el rango de magnitudes o las agencias incluidas.
                </p>
              </div>
            ) : (
              <div className="h-[360px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={histogramData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 20 }}
                    barCategoryGap="6%"
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="rgba(148, 163, 184, 0.25)"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'IBM Plex Mono, monospace' }}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(148, 163, 184, 0.35)' }}
                      label={{
                        value: 'Rango de Magnitud (bins de 0.5)',
                        position: 'insideBottom',
                        offset: -12,
                        style: {
                          fontSize: 11,
                          fill: '#64748B',
                          fontFamily: 'IBM Plex Mono, monospace',
                        },
                      }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'IBM Plex Mono, monospace' }}
                      tickLine={false}
                      axisLine={false}
                      width={42}
                      label={{
                        value: 'Frecuencia',
                        angle: -90,
                        position: 'insideLeft',
                        offset: 10,
                        style: {
                          fontSize: 11,
                          fill: '#64748B',
                          fontFamily: 'IBM Plex Mono, monospace',
                        },
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(56, 189, 248, 0.1)' }}
                      content={<HistogramTooltip />}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={68}>
                      {histogramData.map((entry) => (
                        <Cell key={entry.binStart} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
