import type {
  BulletinType,
  EventReviewStatus,
  RegionCategory,
  SeismicEvent,
  SeverityLevel,
} from '../types/seismic';

export function classifyRegion(lat: number, lon: number, place: string): RegionCategory {
  const lower = place.toLowerCase();

  if (
    lower.includes('frontera panamá') ||
    lower.includes('panama-costa rica') ||
    lower.includes('panamá-costa rica') ||
    lower.includes('puerto armuelles') ||
    lower.includes('río sereno') ||
    lower.includes('rio sereno') ||
    lower.includes('paso canoas') ||
    (lat >= 7.8 && lat <= 9.6 && lon >= -83.3 && lon <= -82.55)
  ) {
    return 'Frontera Panamá–Costa Rica';
  }

  if (
    lower.includes('panamá') ||
    lower.includes('panama') ||
    lower.includes('tonosí') ||
    lower.includes('tonosi') ||
    lower.includes('coiba') ||
    lower.includes('chiriquí') ||
    lower.includes('chiriqui') ||
    lower.includes('darién') ||
    lower.includes('darien') ||
    lower.includes('azuero') ||
    lower.includes('veraguas') ||
    lower.includes('coclé') ||
    lower.includes('cocle') ||
    lower.includes('bocas del toro') ||
    lower.includes('santiago') ||
    lower.includes('david') ||
    lower.includes('chitré') ||
    lower.includes('pedasí') ||
    lower.includes('jaqué') ||
    lower.includes('la palma') ||
    (lat >= 6.8 && lat <= 9.8 && lon >= -82.9 && lon <= -77.1)
  ) {
    return 'Panamá';
  }

  if (lat >= 6.5 && lat <= 18.6 && lon >= -92.5 && lon <= -76.5) {
    return 'América Central';
  }

  if (lat >= 10.0 && lat <= 24.5 && lon >= -86.0 && lon <= -59.0) {
    return 'Caribe';
  }

  if (lat >= -60.0 && lat <= 15.0 && lon >= -110.0 && lon <= -65.0) {
    return 'Pacífico Este / Sudamérica';
  }

  return 'Global';
}

export function classifySeverity(
  magnitude: number,
  depthKm: number,
  tsunamiAlert: boolean,
  pagerAlert: 'green' | 'yellow' | 'orange' | 'red' | null,
  region: RegionCategory
): { severity: SeverityLevel; bulletinType: BulletinType } {
  const isPanamaOrBorder = region === 'Panamá' || region === 'Frontera Panamá–Costa Rica';

  if (
    tsunamiAlert ||
    pagerAlert === 'red' ||
    pagerAlert === 'orange' ||
    magnitude >= 6.0 ||
    (magnitude >= 5.5 && depthKm <= 40)
  ) {
    return { severity: 'CRITICO', bulletinType: 'ALERTA' };
  }

  if (
    pagerAlert === 'yellow' ||
    magnitude >= 5.0 ||
    (isPanamaOrBorder && magnitude >= 4.4 && depthKm <= 35)
  ) {
    return { severity: 'ALTO', bulletinType: 'AVISO' };
  }

  if (magnitude >= 3.5) {
    return { severity: 'MODERADO', bulletinType: 'NOTIFICACION' };
  }

  return { severity: 'BAJO', bulletinType: 'BOLETIN' };
}

export function parsePanamaLocalToUtcMs(dateStr: string, timeStr: string): number {
  const dateParts = dateStr.trim().split('-').map(Number);
  if (dateParts.length !== 3 || dateParts.some(Number.isNaN)) {
    return Date.now();
  }
  const [year, month, day] = dateParts;

  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) {
    return Date.UTC(year, month - 1, day, 12, 0, 0);
  }

  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const second = parseInt(match[3], 10);
  const meridiem = match[4].toUpperCase();

  if (meridiem === 'AM') {
    if (hour === 12) hour = 0;
  } else if (meridiem === 'PM') {
    if (hour !== 12) hour += 12;
  }

  // Panama is UTC-5 year-round (America/Panama)
  return Date.UTC(year, month - 1, day, hour + 5, minute, second);
}

export function parseIgcUpHtml(html: string): SeismicEvent[] {
  const linkRegex = /href="(ultimosismo\.html\?[^"]+)"/gi;
  const seenKeys = new Set<string>();
  const events: SeismicEvent[] = [];

  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const rawUrl = match[1].replace(/&amp;/g, '&');
    const queryPart = rawUrl.split('?')[1] || '';
    const params = new URLSearchParams(queryPart);

    const lat = parseFloat(params.get('lt') || '');
    const lon = parseFloat(params.get('ln') || '');
    const mag = parseFloat(params.get('m') || '');
    const depthRaw = params.get('p') || '0';
    const depthKm = parseFloat(depthRaw.replace(/[^\d.]/g, '')) || 0;
    const dateStr = (params.get('f') || '').trim();
    const timeStr = (params.get('h') || '').trim();
    const estadoRaw = (params.get('e') || 'REVISADO').trim().toUpperCase();
    const placeRaw = (params.get('r') || 'Panamá').replace(/\s+/g, ' ').trim();

    if (Number.isNaN(lat) || Number.isNaN(lon) || Number.isNaN(mag)) {
      continue;
    }

    const dedupKey = `${dateStr}|${timeStr}|${lat.toFixed(4)}|${lon.toFixed(4)}|${mag.toFixed(1)}`;
    if (seenKeys.has(dedupKey)) {
      continue;
    }
    seenKeys.add(dedupKey);

    const timestamp = parsePanamaLocalToUtcMs(dateStr, timeStr);
    const status: EventReviewStatus = estadoRaw.includes('AUTO')
      ? 'AUTOMATICO'
      : estadoRaw.includes('PRELIM')
      ? 'PRELIMINAR'
      : 'REVISADO';
    const regionCategory = classifyRegion(lat, lon, placeRaw);
    const { severity, bulletinType } = classifySeverity(mag, depthKm, false, null, regionCategory);

    const sourceEventId = `igcup-${dateStr}-${timeStr.replace(/[:\s]/g, '')}-${Math.abs(
      Math.round(lat * 100)
    )}`;

    events.push({
      id: `IGC-UP:${sourceEventId}`,
      source: 'IGC-UP',
      sourceEventId,
      magnitude: Number(mag.toFixed(1)),
      magType: 'ML',
      depthKm: Number(depthKm.toFixed(1)),
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      place: placeRaw,
      regionCategory,
      timestamp,
      status,
      bulletinType,
      severity,
      tsunamiAlert: false,
      pagerAlert: null,
      mmi: null,
      feltReports: null,
      url: `https://sismosgeociencias.up.ac.pa/${rawUrl}`,
    });
  }

  events.sort((a, b) => b.timestamp - a.timestamp);
  return events;
}

const PANAMA_PLACES_COORDS: Array<{ names: string[]; lat: number; lon: number }> = [
  { names: ['tonosi', 'tonosí'], lat: 7.4068, lon: -80.4422 },
  { names: ['coiba', 'isla coiba'], lat: 7.4667, lon: -81.75 },
  { names: ['santiago'], lat: 8.1003, lon: -80.9833 },
  { names: ['david'], lat: 8.4333, lon: -82.4333 },
  { names: ['chitre', 'chitré'], lat: 7.9667, lon: -80.4333 },
  { names: ['las tablas'], lat: 7.7667, lon: -80.2833 },
  { names: ['macaracas'], lat: 7.7333, lon: -80.55 },
  { names: ['pedasi', 'pedasí'], lat: 7.5333, lon: -80.0333 },
  { names: ['guarare', 'guararé'], lat: 7.8167, lon: -80.2833 },
  { names: ['los santos', 'la villa'], lat: 7.9333, lon: -80.4167 },
  { names: ['puerto armuelles', 'armuelles'], lat: 8.2833, lon: -82.8667 },
  { names: ['paso canoas'], lat: 8.5333, lon: -82.8333 },
  { names: ['rio sereno', 'río sereno'], lat: 8.8167, lon: -82.85 },
  { names: ['boquete'], lat: 8.7833, lon: -82.4333 },
  { names: ['volcan', 'volcán'], lat: 8.7667, lon: -82.6333 },
  { names: ['bugaba', 'la concepcion', 'la concepción'], lat: 8.4833, lon: -82.6167 },
  { names: ['dolega'], lat: 8.5667, lon: -82.4167 },
  { names: ['gualaca'], lat: 8.5333, lon: -82.3 },
  { names: ['remedios'], lat: 8.2167, lon: -81.8333 },
  { names: ['san felix', 'san félix'], lat: 8.2833, lon: -81.8667 },
  { names: ['tole', 'tolé'], lat: 8.2333, lon: -81.6667 },
  { names: ['sona', 'soná'], lat: 8.0167, lon: -81.3167 },
  { names: ['mariato'], lat: 7.65, lon: -80.9833 },
  { names: ['santa fe', 'santa fé'], lat: 8.5167, lon: -81.0833 },
  { names: ['canazas', 'cañazas'], lat: 8.3167, lon: -81.2167 },
  { names: ['las palmas'], lat: 8.1333, lon: -81.4667 },
  { names: ['ocu', 'ocú'], lat: 7.9333, lon: -80.7833 },
  { names: ['pese', 'pesé'], lat: 7.9, lon: -80.6167 },
  { names: ['penonome', 'penonomé'], lat: 8.5167, lon: -80.35 },
  { names: ['aguadulce'], lat: 8.25, lon: -80.55 },
  { names: ['anton', 'antón'], lat: 8.4, lon: -80.2667 },
  { names: ['nata', 'natá'], lat: 8.3333, lon: -80.5167 },
  { names: ['changuinola'], lat: 9.4333, lon: -82.5167 },
  { names: ['bocas del toro', 'isla colon', 'isla colón'], lat: 9.3403, lon: -82.2419 },
  { names: ['almirante'], lat: 9.3, lon: -82.4 },
  { names: ['chiriqui grande', 'chiriquí grande'], lat: 8.95, lon: -82.1167 },
  { names: ['colon', 'colón'], lat: 9.3545, lon: -79.9001 },
  { names: ['portobelo'], lat: 9.55, lon: -79.65 },
  { names: ['panama', 'panamá', 'ciudad de panama'], lat: 8.9833, lon: -79.5167 },
  { names: ['la chorrera', 'chorrera'], lat: 8.8803, lon: -79.7833 },
  { names: ['capira'], lat: 8.75, lon: -79.8833 },
  { names: ['chame'], lat: 8.5833, lon: -79.8833 },
  { names: ['chepo'], lat: 9.1667, lon: -79.1 },
  { names: ['la palma'], lat: 8.4061, lon: -78.1397 },
  { names: ['yaviza'], lat: 8.15, lon: -77.6833 },
  { names: ['jaque', 'jaqué'], lat: 7.5167, lon: -78.1667 },
  { names: ['garachine', 'garachiné'], lat: 8.0667, lon: -78.3667 },
  { names: ['puerto pina', 'puerto piña'], lat: 7.5833, lon: -78.1833 },
  { names: ['el real'], lat: 8.1167, lon: -77.7333 },
  { names: ['meteti', 'metetí'], lat: 8.498, lon: -77.977 },
  { names: ['golfito'], lat: 8.6389, lon: -83.1667 },
  { names: ['ciudad neily', 'neily'], lat: 8.6486, lon: -82.9417 },
  { names: ['punta burica', 'burica'], lat: 8.0333, lon: -82.8667 },
  { names: ['azuero'], lat: 7.75, lon: -80.45 },
  { names: ['darien', 'darién'], lat: 8.15, lon: -77.9 },
  { names: ['chiriqui', 'chiriquí'], lat: 8.45, lon: -82.43 },
];

const DIRECTION_BEARINGS: Record<string, number> = {
  norte: 0,
  noreste: 45,
  nororiente: 45,
  este: 90,
  oriente: 90,
  sureste: 135,
  suroriente: 135,
  sur: 180,
  suroeste: 225,
  suroccidente: 225,
  oeste: 270,
  occidente: 270,
  noroeste: 315,
  noroccidente: 315,
};

function normalizeGeoText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function estimateCoordinatesFromPlace(place: string): { lat: number; lon: number } {
  const norm = normalizeGeoText(place);
  let baseLat = 8.45;
  let baseLon = -80.25;

  const refMatch = norm.match(
    /(\d+(?:\.\d+)?)\s*km\s+al\s+(norte|noreste|nororiente|este|oriente|sureste|suroriente|sur|suroeste|suroccidente|oeste|occidente|noroeste|noroccidente)\s+de\s+(.+)$/
  );

  const searchTarget = refMatch ? refMatch[3] : norm;
  for (const entry of PANAMA_LOCATIONS_SORTED) {
    if (entry.names.some((n) => searchTarget.includes(normalizeGeoText(n)))) {
      baseLat = entry.lat;
      baseLon = entry.lon;
      break;
    }
  }

  if (refMatch) {
    const distKm = Math.min(400, Math.max(0, parseFloat(refMatch[1]) || 0));
    const bearingDeg = DIRECTION_BEARINGS[refMatch[2]];
    if (bearingDeg !== undefined && distKm > 0) {
      const rad = (bearingDeg * Math.PI) / 180;
      const dLat = (distKm * Math.cos(rad)) / 111.32;
      const dLon =
        (distKm * Math.sin(rad)) /
        (111.32 * Math.max(0.2, Math.cos((baseLat * Math.PI) / 180)));
      return {
        lat: Number((baseLat + dLat).toFixed(4)),
        lon: Number((baseLon + dLon).toFixed(4)),
      };
    }
  }

  return { lat: baseLat, lon: baseLon };
}

const PANAMA_LOCATIONS_SORTED = [...PANAMA_PLACES_COORDS].sort(
  (a, b) => Math.max(...b.names.map((n) => n.length)) - Math.max(...a.names.map((n) => n.length))
);

export function parseIgcXMarkdown(markdown: string): SeismicEvent[] {
  const postRegex =
    /Estado:\s*(REVISADO|PRELIMINAR|AUTOM[AÁ]TICO)\s+Fecha:\s*(\d{4}-\d{2}-\d{2})\s+Hora:\s*(\d{1,2}:\d{2}:\d{2}\s*(?:AM|PM))(?:\s*hora\s*local)?\s+Magnitud:\s*([\d.]+)\s+Profundidad:\s*([\d.]+)\s*km\s+(.+?)(?=!\[Image|\s+\*\s+El Instituto|\n|$)/gi;

  const seenKeys = new Set<string>();
  const events: SeismicEvent[] = [];

  let match: RegExpExecArray | null;
  while ((match = postRegex.exec(markdown)) !== null) {
    const estadoRaw = match[1].toUpperCase();
    const dateStr = match[2].trim();
    const timeStr = match[3].trim();
    const mag = parseFloat(match[4]);
    const depthKm = parseFloat(match[5]) || 0;
    const place = match[6].replace(/\s+/g, ' ').trim();

    if (Number.isNaN(mag) || !place) continue;

    const dedupKey = `${dateStr}|${timeStr}|${mag.toFixed(1)}|${place}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const timestamp = parsePanamaLocalToUtcMs(dateStr, timeStr);
    const { lat, lon } = estimateCoordinatesFromPlace(place);
    const status: EventReviewStatus = estadoRaw.includes('AUTO')
      ? 'AUTOMATICO'
      : estadoRaw.includes('PRELIM')
      ? 'PRELIMINAR'
      : 'REVISADO';
    const regionCategory = classifyRegion(lat, lon, place);
    const { severity, bulletinType } = classifySeverity(mag, depthKm, false, null, regionCategory);

    const sourceEventId = `igcx-${dateStr}-${timeStr.replace(/[:\s]/g, '')}-${Math.round(
      mag * 10
    )}`;

    events.push({
      id: `IGC-X:${sourceEventId}`,
      source: 'IGC-X',
      sourceEventId,
      magnitude: Number(mag.toFixed(1)),
      magType: 'ML',
      depthKm: Number(depthKm.toFixed(1)),
      lat,
      lon,
      place,
      regionCategory,
      timestamp,
      status,
      bulletinType,
      severity,
      tsunamiAlert: false,
      pagerAlert: null,
      mmi: null,
      feltReports: null,
      url: 'https://x.com/igcpanamaup',
    });
  }

  events.sort((a, b) => b.timestamp - a.timestamp);
  return events;
}

export interface UsgsFeature {
  id: string;
  geometry?: { coordinates?: [number, number, number] };
  properties?: {
    mag?: number | null;
    magType?: string | null;
    place?: string | null;
    time?: number | null;
    status?: string | null;
    tsunami?: number | null;
    alert?: 'green' | 'yellow' | 'orange' | 'red' | null;
    mmi?: number | null;
    felt?: number | null;
    url?: string | null;
  };
}

export function parseUsgsFeatures(features: UsgsFeature[]): SeismicEvent[] {
  const events: SeismicEvent[] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    const props = f.properties;
    if (!coords || !props || props.mag == null || props.time == null) continue;

    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const depthKm = Math.max(0, Number(coords[2] ?? 10));
    const mag = Number(props.mag);
    const place = (props.place || 'Ubicación no especificada').trim();
    const tsunamiAlert = props.tsunami === 1;
    const pagerAlert = props.alert ?? null;
    const status: EventReviewStatus =
      props.status === 'reviewed'
        ? 'REVISADO'
        : props.status === 'automatic'
        ? 'AUTOMATICO'
        : 'PRELIMINAR';

    const regionCategory = classifyRegion(lat, lon, place);
    const { severity, bulletinType } = classifySeverity(
      mag,
      depthKm,
      tsunamiAlert,
      pagerAlert,
      regionCategory
    );

    events.push({
      id: `USGS:${f.id}`,
      source: 'USGS',
      sourceEventId: f.id,
      magnitude: Number(mag.toFixed(1)),
      magType: (props.magType || 'Mw').toUpperCase(),
      depthKm: Number(depthKm.toFixed(1)),
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      place,
      regionCategory,
      timestamp: props.time,
      status,
      bulletinType,
      severity,
      tsunamiAlert,
      pagerAlert,
      mmi: props.mmi != null ? Number(props.mmi.toFixed(1)) : null,
      feltReports: props.felt ?? null,
      url: props.url || `https://earthquake.usgs.gov/earthquakes/eventpage/${f.id}/executive`,
    });
  }
  return events;
}

export interface EmscFeature {
  id: string;
  geometry?: { coordinates?: [number, number, number] };
  properties?: {
    source_id?: string;
    mag?: number | null;
    magtype?: string | null;
    depth?: number | null;
    lat?: number | null;
    lon?: number | null;
    flynn_region?: string | null;
    time?: string | null;
    auth?: string | null;
    unid?: string | null;
  };
}

export function parseEmscFeatures(features: EmscFeature[]): SeismicEvent[] {
  const events: SeismicEvent[] = [];
  for (const f of features) {
    const props = f.properties;
    const coords = f.geometry?.coordinates;
    if (!props || props.mag == null || !props.time) continue;

    const lon = Number(coords?.[0] ?? props.lon ?? 0);
    const lat = Number(coords?.[1] ?? props.lat ?? 0);
    const rawDepth = props.depth ?? (coords?.[2] != null ? Math.abs(coords[2]) : 10);
    const depthKm = Math.max(0, Number(rawDepth));
    const mag = Number(props.mag);
    const place = (props.flynn_region || 'Región EMSC').trim();
    const timestamp = Date.parse(props.time);
    if (Number.isNaN(timestamp)) continue;

    const regionCategory = classifyRegion(lat, lon, place);
    const { severity, bulletinType } = classifySeverity(mag, depthKm, false, null, regionCategory);
    const unid = props.unid || f.id;
    const status: EventReviewStatus =
      props.auth && props.auth.toUpperCase().includes('EMSC') ? 'REVISADO' : 'PRELIMINAR';

    events.push({
      id: `EMSC:${unid}`,
      source: 'EMSC',
      sourceEventId: unid,
      magnitude: Number(mag.toFixed(1)),
      magType: (props.magtype || 'M').toUpperCase(),
      depthKm: Number(depthKm.toFixed(1)),
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      place,
      regionCategory,
      timestamp,
      status,
      bulletinType,
      severity,
      tsunamiAlert: false,
      pagerAlert: null,
      mmi: null,
      feltReports: null,
      url: `https://www.seismicportal.eu/eventdetails.html?unid=${encodeURIComponent(unid)}`,
    });
  }
  return events;
}
