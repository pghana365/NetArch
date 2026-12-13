import type { Device, Floor, ImageInterpretation, Measurement, ObservedAp, ProjectSettings, Pt, Requirement, Room, Survey, SurveyAlignment } from './types.ts';
import { reqNumber } from './requirements.ts';
import { pointInRect, dist, floorBounds, rotatePoint, round } from './geometry.ts';

/** Plan frame (original image pixels) -> canvas coordinates. */
export function planToCanvas(p: Pt, f: Floor): Pt {
  const a = f.alignment;
  const r = rotatePoint({ x: p.x * a.scale, y: p.y * a.scale }, a.rotationDeg);
  return { x: r.x + a.x, y: r.y + a.y };
}
/** Survey-image pixels -> canvas coordinates through the technician-set survey alignment. */
export function surveyImageToCanvas(p: Pt, al: SurveyAlignment): Pt {
  const r = rotatePoint({ x: p.x * al.scale, y: p.y * al.scale }, al.rotationDeg);
  return { x: r.x + al.x, y: r.y + al.y };
}

// ---------------- parsing ----------------
export interface ParsedSurvey { frame?: Survey['frame']; measurements: Measurement[]; observedAps: ObservedAp[]; notes: string[]; errors: string[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === delim && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function bandOf(value: unknown): Measurement['band'] {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const label = String(value).trim().replace(/\s*GHz$/i, '');
  if (label === '2' || label === '2.4') return '2.4';
  return label === '5' || label === '6' ? label : null;
}

function validTimestamp(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/i.test(value)) return false;
  const date = new Date(value.slice(0, 10));
  return Number.isFinite(Date.parse(value)) && Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value.slice(0, 10));
}

function radioError(m: Record<string, unknown>): string | null {
  const band = bandOf(m.band);
  if (m.band != null && !band) return 'expected a 2.4, 5 or 6 GHz band';
  const ch = m.channel;
  if (ch != null && (typeof ch !== 'number' || !Number.isInteger(ch) || ch < 1 ||
      (band === '5' && ch < 32) || ch > (band === '2.4' ? 14 : band === '5' ? 196 : 233))) return 'invalid channel';
  if (m.ssid != null && typeof m.ssid !== 'string') return 'invalid SSID';
  if (m.bssid != null && (typeof m.bssid !== 'string' ||
      !/^(?:[a-f\d]{12}|[a-f\d]{2}([:-])[a-f\d]{2}(?:\1[a-f\d]{2}){4})$/i.test(m.bssid))) return 'invalid BSSID';
  if (m.timestamp != null && !validTimestamp(m.timestamp)) return 'expected ISO 8601 timestamp with time zone';
  return null;
}

export function frameFor(f: Floor, unit: 'px' | 'm'): NonNullable<Survey['frame']> {
  return { plan: f.previewName, width: f.widthPx, height: f.heightPx,
    pixelsPerMetre: unit === 'm' && f.pxPerM ? f.pxPerM / f.alignment.scale : null };
}

export function matchesFloor(sv: Survey, f: Floor) {
  const frame = sv.frame;
  return sv.floorId === f.id && sv.projectId === f.projectId && (!frame || (
    frame.plan === f.previewName && frame.width === f.widthPx && frame.height === f.heightPx &&
    (frame.pixelsPerMetre == null || frame.pixelsPerMetre === frameFor(f, 'm').pixelsPerMetre)));
}

function reader(f: Floor, unit: 'px' | 'm', notes: string[], errors: string[]) {
  const frame = frameFor(f, unit);
  const factor = unit === 'px' ? 1 : frame.pixelsPerMetre;
  if (!factor || factor <= 0 || !Number.isFinite(factor)) errors.push('Metre coordinates require a calibrated floor scale.');
  else notes.push(unit === 'px' ? 'Coordinates in original plan pixels from top left.' :
    `Metres from plan top left converted at ${round(factor, 3)} plan pixels/m. Re-import after calibration changes.`);
  const measurements: Measurement[] = [], observedAps: ObservedAp[] = [];
  let badRows = 0, badAps = 0;
  function add(m: Record<string, unknown>, label: string, ap = false) {
    if (!factor) return;
    const x = typeof m?.x === 'number' ? m.x * factor : NaN;
    const y = typeof m?.y === 'number' ? m.y * factor : NaN;
    let problem: string | null = null;
    if (!(x >= 0 && x <= f.widthPx && y >= 0 && y <= f.heightPx)) problem = 'missing or out-of-plan coordinates';
    else if (!ap && !(typeof m.rssi === 'number' && m.rssi >= -120 && m.rssi < 0)) problem = 'expected RSSI from −120 to below 0 dBm';
    else problem = radioError(m);
    if (problem) {
      if (ap) badAps++; else badRows++;
      if (errors.length < 5) errors.push(`${label}: ${problem}`);
      return;
    }
    const point = { x, y, band: bandOf(m.band), channel: typeof m.channel === 'number' ? m.channel : null };
    if (ap) observedAps.push({ ...point, name: typeof m.name === 'string' && m.name ? m.name : 'Unnamed AP' });
    else measurements.push({ ...point, rssi: m.rssi as number, ssid: typeof m.ssid === 'string' ? m.ssid : null,
      bssid: typeof m.bssid === 'string' ? m.bssid : null, timestamp: typeof m.timestamp === 'string' ? m.timestamp : null });
  }
  function finish(): ParsedSurvey {
    if (badRows) notes.push(`${badRows} row(s) rejected as invalid.`);
    if (badAps) notes.push(`${badAps} invalid AP record(s) ignored.`);
    if (measurements.length) notes.push(...errors);
    return { frame, measurements, observedAps, notes, errors: measurements.length ? [] : errors.length ? errors : ['No valid measurements.'] };
  }
  return { add, finish };
}

export function parseSurveyCsv(text: string, f: Floor): ParsedSurvey {
  const notes: string[] = [], errors: string[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { measurements: [], observedAps: [], notes, errors: ['CSV has no data rows.'] };
  const delim = [',', ';', '\t'].map((d) => [d, lines[0].split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const header = splitLine(lines[0], delim).map(norm);
  const idx = (names: string[]) => {
    const matches = header.filter(h => names.includes(h));
    if (matches.length > 1) errors.push(`Ambiguous ${names[0]} columns.`);
    return header.findIndex(h => names.includes(h));
  };
  const xm = idx(['xm', 'xmeters', 'xmetres']), ym = idx(['ym', 'ymeters', 'ymetres']);
  const xp = idx(['xpx', 'xpixels']), yp = idx(['ypx', 'ypixels']);
  const iRssi = idx(['rssi', 'rssidbm', 'signal', 'signaldbm']);
  if (iRssi < 0) errors.push('Missing rssi column (accepted: rssi, rssi_dbm, signal, signal_dbm).');
  let unit: 'm' | 'px' | null = null, ix = -1, iy = -1;
  if (new Set(header).size !== header.length || ((xm >= 0 || ym >= 0) && (xp >= 0 || yp >= 0)))
    errors.push('Ambiguous columns. Provide one coordinate pair in a single unit.');
  if (xm >= 0 && ym >= 0) { unit = 'm'; ix = xm; iy = ym; }
  else if (xp >= 0 && yp >= 0) { unit = 'px'; ix = xp; iy = yp; }
  else errors.push('Missing coordinate columns. Use x_m,y_m (metres from the plan image top-left) or x_px,y_px (plan image pixels). Plain "x"/"y" is rejected because the unit would be ambiguous.');
  if (errors.length || !unit) return { measurements: [], observedAps: [], notes, errors };
  const iBand = idx(['band', 'bandghz']), iCh = idx(['channel', 'ch']), iSsid = idx(['ssid']), iBssid = idx(['bssid', 'apmac', 'mac']);
  const iTime = idx(['timestamp', 'measuredat', 'datetime']);
  if (errors.length) return { measurements: [], observedAps: [], notes, errors };
  const rows = reader(f, unit, notes, errors);
  const number = (v: string) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) ? Number(v) : NaN;
  for (let i = 1; i < lines.length; i++) {
    const fields = splitLine(lines[i], delim);
    const c = fields.map(x => x.trim());
    const malformed = c.length > header.length || (lines[i].match(/"/g)?.length ?? 0) % 2 !== 0;
    rows.add({ x: malformed ? NaN : number(c[ix]), y: number(c[iy]), rssi: number(c[iRssi]),
      band: c[iBand] || null, channel: c[iCh] ? number(c[iCh]) : null, ssid: fields[iSsid] || null,
      bssid: c[iBssid] || null, timestamp: c[iTime] || null }, `Row ${i + 1}`);
  }
  return rows.finish();
}

export function parseSurveyJson(text: string, f: Floor): ParsedSurvey {
  const notes: string[] = [], errors: string[] = [];
  let j: any;
  try { j = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { measurements: [], observedAps: [], notes, errors: ['File is not valid JSON.'] }; }
  const unit = j?.unit === 'm' || j?.unit === 'px' ? (j.unit as 'm' | 'px') : null;
  if (!unit) errors.push('JSON must contain "unit": "m" or "px".');
  if (!Array.isArray(j?.measurements)) errors.push('JSON must contain a "measurements" array of {x,y,rssi,...}.');
  if (errors.length) return { measurements: [], observedAps: [], notes, errors };
  const rows = reader(f, unit!, notes, errors);
  j.measurements.forEach((m: Record<string, unknown>, i: number) => rows.add(m, `Measurement ${i + 1}`));
  if (Array.isArray(j.accessPoints)) j.accessPoints.forEach((a: Record<string, unknown>, i: number) => rows.add(a, `AP ${i + 1}`, true));
  else if (j.accessPoints != null) notes.push('Ignored accessPoints: expected an array.');
  return rows.finish();
}

// ---------------- analysis (measured data only) ----------------
export interface GridCell { support: number; x: number; y: number; value: number | null; cls: 'G' | 'W' | 'N' }
export interface Analysis {
  areaM2: number | null;
  density: number | null;
  confidence: 'low' | 'medium';
  lowPct: number;
  cellWidth: number;
  cellHeight: number;
  count: number;
  usedPoints: number;
  min: number; max: number; mean: number; median: number;
  weakPointCount: number;
  weakPointPct: number;
  thresholdDbm: number;
  band: string;
  cols: number; rows: number; cellPx: number; x0: number; y0: number;
  cells: GridCell[];
  goodPct: number; weakPct: number; noDataPct: number;
  radiusM: number | null;
  notes: string[];
  points: { x: number; y: number; rssi: number }[]; // canvas coords, strongest signal per location
}

export function regionOf(f: Floor, rooms: Room[]) {
  const rs = rooms.filter((r) => r.floorId === f.id);
  if (!rs.length) return floorBounds(f);
  const x0 = Math.min(...rs.map((r) => r.geometry.x)), y0 = Math.min(...rs.map((r) => r.geometry.y));
  const x1 = Math.max(...rs.map((r) => r.geometry.x + r.geometry.w)), y1 = Math.max(...rs.map((r) => r.geometry.y + r.geometry.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function analyzeSurvey(sv: Survey, f: Floor, rooms: Room[], s: ProjectSettings, band: 'all' | '2.4' | '5' | '6' = 'all', ssid = ''): Analysis | null {
  if (!matchesFloor(sv, f)) return null;
  const filtered = sv.measurements.filter(m => (band === 'all' || m.band === band) && (!ssid || ssid === m.ssid)
    && m.x >= 0 && m.y >= 0 && m.x <= f.widthPx && m.y <= f.heightPx && m.rssi >= -120 && m.rssi < 0);
  if (!filtered.length) return null;
  // strongest signal per location (rows may list several APs/SSIDs per point)
  const best = new Map<string, { x: number; y: number; rssi: number }>();
  for (const m of filtered) {
    const c = planToCanvas(m, f);
    const k = `${m.x}|${m.y}`;
    const ex = best.get(k);
    if (!ex || m.rssi > ex.rssi) best.set(k, { x: c.x, y: c.y, rssi: m.rssi });
  }
  const points = [...best.values()];
  const rs = points.map((p) => p.rssi).sort((a, b) => a - b);
  const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
  const median = rs.length % 2 ? rs[(rs.length - 1) / 2] : (rs[rs.length / 2 - 1] + rs[rs.length / 2]) / 2;
  const th = s.rssiThresholdDbm;
  const notes: string[] = [];
  const reg = regionOf(f, rooms);
  notes.push(rooms.some((r) => r.floorId === f.id) ? 'Coverage percentages are computed over the bounding box of drawn rooms.' : 'No rooms drawn: coverage percentages are computed over the entire plan image area, which may include non-building margins.');
  const cellPx = f.pxPerM ? Math.max(f.pxPerM * 1.5, Math.max(reg.w, reg.h) / 90) : Math.max(reg.w, reg.h) / 50;
  const radiusPx = f.pxPerM ? s.surveyInterpolationRadiusM * f.pxPerM : Math.max(reg.w, reg.h) * 0.1;
  if (!f.pxPerM) notes.push('Floor scale is not calibrated: interpolation radius fell back to 10% of the plan size.');
  const cols = Math.max(1, Math.ceil(reg.w / cellPx)), rows = Math.max(1, Math.ceil(reg.h / cellPx));
  const cellWidth = reg.w / cols, cellHeight = reg.h / rows;
  const cells: GridCell[] = [];
  const areaM2 = f.pxPerM ? reg.w * reg.h / f.pxPerM ** 2 : null;
  const inside = points.filter(p => pointInRect(p, reg));
  const density = areaM2 ? round(100 * inside.length / areaM2, 2) : null;
  const unidentified = filtered.some(m => !m.band || !m.ssid);
  if (unidentified) notes.push('Some readings lack band or SSID. Network-specific coverage cannot be confirmed.');
  const mixed = new Set(filtered.map(m => m.ssid)).size > 1 || new Set(filtered.map(m => m.band)).size > 1;
  if (mixed) notes.push('Multiple bands or networks pooled. Select a single SSID and band to avoid masking weak service.');
  if (!f.previewName) notes.push('This floor has no plan image. Verify dimensions before placement.');
  if (!sv.frame) notes.push('Legacy import without plan version. Verify alignment or re-import.');
  if (inside.length !== points.length) notes.push('Some points fall outside the analysis rectangle. Density uses only points inside.');
  // Bound per-cell work to nearby buckets, retaining the six closest observations.
  const buckets = new Map<string, typeof points>();
  const bucket = (x: number) => Math.floor(x / radiusPx);
  for (const p of inside) {
    const key = bucket(p.x) + ',' + bucket(p.y);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(p);
  }
  let low = 0;
  let g = 0, w = 0, n = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cx = reg.x + (c + 0.5) * cellWidth, cy = reg.y + (r + 0.5) * cellHeight;
    const near: { p: typeof points[number]; d: number }[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const group = buckets.get((bucket(cx) + dx) + ',' + (bucket(cy) + dy));
      if (!group) continue;
      for (const p of group) {
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (d > radiusPx || (near.length === 6 && d >= near[5].d)) continue;
        near.push({ p, d });
        near.sort((a, b) => a.d - b.d);
        if (near.length > 6) near.pop();
      }
    }
    if (near.length && near.length < 3) low++;
    let value: number | null = null;
    if (near.length) {
      let sw = 0, sv2 = 0;
      for (const o of near) { const wt = 1 / Math.max(o.d, cellPx * 0.25) ** 2; sw += wt; sv2 += wt * o.p.rssi; }
      value = sv2 / sw;
    }
    const cls = value == null ? 'N' : value < th ? 'W' : 'G';
    if (cls === 'G') g++; else if (cls === 'W') w++; else n++;
    cells.push({ x: cx, y: cy, value, cls, support: near.length });
  }
  const tot = cells.length;
  // A cluster of near-identical coordinates cannot establish spatial coverage.
  const sectors = new Set(inside.map(p => (p.x < reg.x + reg.w / 2 ? 0 : 1) + (p.y < reg.y + reg.h / 2 ? 0 : 2)));
  if (sectors.size < 3) notes.push('Readings occupy fewer than three quadrants of the analysis rectangle. Sample across the floor.');
  const confidence = sectors.size >= 3 && f.pxPerM && f.previewName && sv.frame && !mixed && !unidentified && inside.length >= 3 && (low + n) / tot <= 0.2 ? 'medium' : 'low';
  const lowPct = round(low * 100 / tot, 1);
  notes.push(`Sampling confidence: ${confidence}. ${lowPct}% of grid cells have only one or two nearby locations. Density: ${density ?? 'unknown'} locations per 100 m². Sampling heuristic only.`);
  const dated = filtered.flatMap(m => m.timestamp ? [Date.parse(m.timestamp)] : []).filter(Number.isFinite);
  if (dated.length) {
    const first = dated.reduce((a, b) => Math.min(a, b)), last = dated.reduce((a, b) => Math.max(a, b));
    notes.push(`Capture times (${dated.length}/${filtered.length} rows): ${new Date(first).toISOString()} to ${new Date(last).toISOString()}.`);
  }
  const weakPts = points.filter((p) => p.rssi < th).length;
  notes.push(`Grid cells are INTERPOLATED between measurement points (inverse-distance, ≤ ${f.pxPerM ? s.surveyInterpolationRadiusM + ' m' : 'fallback radius'} from a measurement); cells farther away are shown as "no data", never filled in.`);
  notes.push('Where several APs/SSIDs were recorded at one location the strongest RSSI is used.');
  return {
    areaM2, density, confidence, lowPct, cellWidth, cellHeight,
    count: filtered.length, usedPoints: points.length, min: rs[0], max: rs[rs.length - 1], mean: round(mean, 1), median: round(median, 1),
    weakPointCount: weakPts, weakPointPct: round((weakPts / points.length) * 100, 1), thresholdDbm: th, band,
    cols, rows, cellPx, x0: reg.x, y0: reg.y, cells, goodPct: round((g / tot) * 100, 1), weakPct: round((w / tot) * 100, 1), noDataPct: round((n / tot) * 100, 1),
    radiusM: f.pxPerM ? s.surveyInterpolationRadiusM : null, notes, points,
  };
}

/** Paired observations only. Never interpolate a missing visit. */
export function compareSurveys(before: Survey, after: Survey, f: Floor, settings: ProjectSettings,
  band: NonNullable<Measurement['band']>, ssid: string) {
  if (before.id === after.id || before.synthetic !== after.synthetic || !before.frame || !after.frame ||
      !ssid || !matchesFloor(before, f) || !matchesFloor(after, f)) return null;
  // Import order need not match capture order. Reject reversed or overlapping dated walks.
  const times = (sv: Survey) => sv.measurements.flatMap(m => m.band === band && m.ssid === ssid && m.timestamp
    ? [Date.parse(m.timestamp)] : []);
  const start = times(before), end = times(after);
  if (start.length && end.length &&
      start.reduce((a, b) => Math.max(a, b)) >= end.reduce((a, b) => Math.min(a, b))) return null;
  const first = analyzeSurvey(before, f, [], settings, band, ssid);
  const last = analyzeSurvey(after, f, [], settings, band, ssid);
  if (!first || !last) return null;
  const key = (p: Pt) => JSON.stringify([p.x, p.y]);
  const baseline = new Map(first.points.map(p => [key(p), p.rssi]));
  const changes: number[] = [];
  let recovered = 0, degraded = 0;
  for (const p of last.points) {
    const prior = baseline.get(key(p));
    if (prior == null) continue;
    changes.push(p.rssi - prior);
    if (prior < first.thresholdDbm && p.rssi >= first.thresholdDbm) recovered++;
    if (prior >= first.thresholdDbm && p.rssi < first.thresholdDbm) degraded++;
  }
  if (!changes.length) return null;
  return { matched: changes.length, recovered, degraded,
    meanDelta: round(changes.reduce((sum, change) => sum + change, 0) / changes.length, 1) };
}

// ---------------- recommendations ----------------
export interface ApRecommendation {
  id: string;
  kind: 'add-ap' | 'inspect-existing' | 'measure-more' | 'inferred-weak-region';
  x: number; y: number;
  reason: string;
  basis: 'measured' | 'image-inferred';
  confidence: 'low' | 'medium';
  weakPoints?: number;
  areaM2?: number | null;
}

export function recommendAps(a: Analysis, f: Floor, existing: Device[], observed: ObservedAp[], s: ProjectSettings, requirements: Requirement[] = [], floorCount = 1): ApRecommendation[] {
  const recs: ApRecommendation[] = [];
  const local = requirements.filter(r => r.floorId === f.id || (!r.floorId && floorCount === 1));
  const clients = reqNumber(local, 'endpoints.wireless-clients')?.value;
  const users = reqNumber(local, 'users.total')?.value;
  const capacityArea = clients && a.areaM2 ? a.areaM2 * s.clientsPerAp / clients : Infinity;
  const area = Math.min(s.apCoverageAreaM2, capacityArea);
  const R = f.pxPerM ? Math.sqrt(area / Math.PI) * f.pxPerM : a.cellPx * 5;
  const demand = clients && a.areaM2 ? ` ${clients} concurrent clients over ${round(a.areaM2, 1)} m², assuming uniform demand and ${s.clientsPerAp} clients/AP.`
    : clients ? ` ${clients} concurrent clients. Calibrate the floor to assess demand density.`
    : users ? ` ${users} users reported. Concurrent demand unknown.` : '';

  const existingPts = [
    ...existing.filter((d) => d.type === 'access-point' && d.floorId === f.id && d.status === 'existing').map((d) => ({ name: d.name, x: d.x, y: d.y })),
    ...observed.filter(o => a.band === 'all' || !o.band || o.band === a.band).map((o) => ({ name: o.name, ...planToCanvas(o, f) })),
  ];
  let weak = a.points.filter((p) => p.rssi < a.thresholdDbm).sort((p, q) => p.rssi - q.rssi);
  let i = 0;
  while (weak.length && i < 25) {
    const seed = weak[0];
    const cluster = weak.filter((p) => dist(p, seed) <= R);
    const c = { x: cluster.reduce((t, p) => t + p.x, 0) / cluster.length, y: cluster.reduce((t, p) => t + p.y, 0) / cluster.length };
    weak = weak.filter((p) => dist(p, seed) > R);
    const near = existingPts.map((e) => ({ e, d: dist(e, c) })).sort((p, q) => p.d - q.d)[0];
    const worst = seed.rssi;
    const mDist = (px: number) => (f.pxPerM ? `${round(px / f.pxPerM, 0)} m` : `${round(px, 0)} px`);
    const confidence = cluster.length >= 3 && cluster.every(p => pointInRect(p, {
      x: a.x0, y: a.y0, w: a.cols * a.cellWidth, h: a.rows * a.cellHeight,
    })) ? a.confidence : 'low';
    if (near && near.d < R) {
      recs.push({
        id: `r${i}`, kind: 'inspect-existing', x: c.x, y: c.y, basis: 'measured', confidence, weakPoints: cluster.length,
        reason: `${cluster.length} measured point(s) below ${a.thresholdDbm} dBm (weakest ${worst} dBm) lie within ${mDist(near.d)} of existing AP "${near.e.name}". The AP may be obstructed, mis-mounted or low-power — inspect it and consider relocating it towards this spot before adding hardware.${demand}`,
      });
    } else if (confidence === 'low') {
      recs.push({ id: `r${i}`, kind: 'measure-more', x: seed.x, y: seed.y, basis: 'measured', confidence, weakPoints: cluster.length,
        reason: `Weak sample (${worst} dBm). Confirm plan scale, band and network, then collect more nearby readings before proposing an AP.${demand}` });
    } else {
      recs.push({
        id: `r${i}`, kind: 'add-ap', x: c.x, y: c.y, basis: 'measured', confidence, weakPoints: cluster.length,
        reason: `${cluster.length} measured point(s) below ${a.thresholdDbm} dBm (weakest ${worst} dBm) and no recorded AP within ~${mDist(R)} (planning radius from ${round(area, 1)} m²/AP). Candidate AP location = centroid of those points. Verify on site.${demand}`,
      });
    }
    i++;
  }
  // regions with no data
  const seen = new Set<number>();
  const nd = a.cells.map((c) => c.cls === 'N');
  for (let k = 0; k < nd.length; k++) {
    if (!nd[k] || seen.has(k)) continue;
    const stack = [k]; const members: number[] = []; seen.add(k);
    while (stack.length) {
      const q = stack.pop()!; members.push(q);
      const r = Math.floor(q / a.cols), c = q % a.cols;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= a.rows || cc >= a.cols) continue;
        const nk = rr * a.cols + cc;
        if (nd[nk] && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    if (members.length < 8) continue;
    const cx = members.reduce((t, m) => t + a.cells[m].x, 0) / members.length, cy = members.reduce((t, m) => t + a.cells[m].y, 0) / members.length;
    // A region can surround measured cells. Mark an actual unsurveyed cell.
    const center = { x: cx, y: cy };
    const marker = members.map(m => a.cells[m]).reduce((best, cell) => dist(cell, center) < dist(best, center) ? cell : best);
    const area = f.pxPerM ? round((members.length * a.cellWidth * a.cellHeight) / (f.pxPerM * f.pxPerM), 0) : null;
    recs.push({ id: `m${recs.length}`, kind: 'measure-more', x: marker.x, y: marker.y, basis: 'measured', confidence: 'low', areaM2: area, reason: `No measurements within range for a region of ${members.length} grid cells${area ? ` (~${area} m²)` : ''}. Coverage here is unknown — walk this area and re-survey.` });
  }
  return recs;
}

// ---------------- heatmap image interpretation (INFERRED, not measured) ----------------
export function classifyHeatmap(data: Uint8ClampedArray, w: number, h: number, legend: 'warm-strong' | 'cool-strong', cols = 48): ImageInterpretation {
  const rows = Math.max(1, Math.round((cols * h) / w));
  const cw = w / cols, ch = h / rows;
  let out = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let colored = 0, total = 0;
    const cnt = { S: 0, M: 0, W: 0 };
    const stepX = Math.max(1, Math.floor(cw / 6)), stepY = Math.max(1, Math.floor(ch / 6));
    for (let y = Math.floor(r * ch); y < Math.min(h, Math.floor((r + 1) * ch)); y += stepY)
      for (let x = Math.floor(c * cw); x < Math.min(w, Math.floor((c + 1) * cw)); x += stepX) {
        const i = (y * w + x) * 4;
        total++;
        if (data[i + 3] < 128) continue;
        const R = data[i] / 255, G = data[i + 1] / 255, B = data[i + 2] / 255;
        const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
        const sat = mx === 0 ? 0 : d / mx;
        if (sat < 0.35 || mx < 0.35) continue;
        colored++;
        let hue = d === 0 ? 0 : mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
        hue = (hue * 60 + 360) % 360;
        const warm = hue < 50 || hue > 330 ? 'hi' : hue < 170 ? 'mid' : 'lo';
        const cls = warm === 'mid' ? 'M' : (warm === 'hi') === (legend === 'warm-strong') ? 'S' : 'W';
        cnt[cls]++;
      }
    if (!total || colored / total < 0.3) out += 'N';
    else out += Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
  }
  return {
    legend, cols, rows, cells: out, imageW: w, imageH: h,
    note: 'Classes inferred from pixel colours only, using the legend direction you selected. No RSSI values or measurement positions can be recovered from an image.',
  };
}

export function interpretationStats(it: ImageInterpretation) {
  const n = it.cells.length;
  const c = (ch: string) => [...it.cells].filter((x) => x === ch).length;
  const colored = n - c('N');
  return { strongPct: colored ? round((c('S') / colored) * 100, 0) : 0, mediumPct: colored ? round((c('M') / colored) * 100, 0) : 0, weakPct: colored ? round((c('W') / colored) * 100, 0) : 0, coveredPct: round((colored / n) * 100, 0) };
}

export function recommendFromInterpretation(it: ImageInterpretation, sv: Survey, f: Floor): ApRecommendation[] {
  if (!sv.frame || !matchesFloor(sv,f)) return [];
  const recs: ApRecommendation[] = [];
  const seen = new Set<number>();
  const cells = it.cells;
  for (let k = 0; k < cells.length; k++) {
    if (cells[k] !== 'W' || seen.has(k)) continue;
    const stack = [k]; const m: number[] = []; seen.add(k);
    while (stack.length) {
      const q = stack.pop()!; m.push(q);
      const r = Math.floor(q / it.cols), c = q % it.cols;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= it.rows || cc >= it.cols) continue;
        const nk = rr * it.cols + cc;
        if (cells[nk] === 'W' && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    if (m.length < 4) continue;
    const ix = (m.reduce((t, q) => t + (q % it.cols), 0) / m.length + 0.5) * (it.imageW / it.cols);
    const iy = (m.reduce((t, q) => t + Math.floor(q / it.cols), 0) / m.length + 0.5) * (it.imageH / it.rows);
    const p = surveyImageToCanvas({ x: ix, y: iy }, sv.alignment);
    recs.push({ id: `i${recs.length}`, kind: 'inferred-weak-region', x: p.x, y: p.y, basis: 'image-inferred', confidence: 'low', reason: `Region of ${m.length} cells that the image colours suggest is weak. INFERRED from a picture — verify with measured data before placing hardware. Position depends on how well you aligned the image.` });
  }
  return recs;
}
