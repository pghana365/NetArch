import type { Device, Floor, ImageInterpretation, Measurement, ObservedAp, ProjectSettings, Pt, Room, Survey, SurveyAlignment } from './types.ts';
import { dist, floorBounds, rotatePoint, round } from './geometry.ts';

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
export interface ParsedSurvey { measurements: Measurement[]; observedAps: ObservedAp[]; notes: string[]; errors: string[] }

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
  return out.map((x) => x.trim());
}

function bandOf(v: unknown): Measurement['band'] {
  const s = String(v ?? '').toLowerCase().replace(/\s|ghz/g, '');
  if (s.startsWith('2.4') || s === '2') return '2.4';
  if (s.startsWith('5')) return '5';
  if (s.startsWith('6')) return '6';
  return null;
}

interface Raw { x: number; y: number; rssi: number; band?: Measurement['band']; channel?: number | null; ssid?: string | null; bssid?: string | null }

function finish(raw: Raw[], unit: 'm' | 'px', f: Floor, notes: string[], errors: string[]): ParsedSurvey['measurements'] {
  const a = f.alignment;
  let conv: (x: number, y: number) => Pt;
  if (unit === 'm') {
    if (!f.pxPerM) { errors.push('Coordinates are in metres but this floor has no calibrated scale. Calibrate the floor scale first.'); return []; }
    // metres from the top-left corner of the plan image -> plan-frame pixels
    conv = (x, y) => ({ x: (x * f.pxPerM!) / a.scale, y: (y * f.pxPerM!) / a.scale });
    notes.push(`Metre coordinates converted with the floor scale at upload time (${round(f.pxPerM, 2)} canvas px/m). Origin = top-left corner of the plan image. Re-import after changing the scale.`);
  } else {
    conv = (x, y) => ({ x, y });
    notes.push('Pixel coordinates are interpreted as pixels of the uploaded floor-plan image (origin top-left).');
  }
  return raw.map((r) => ({ ...conv(r.x, r.y), rssi: r.rssi, band: r.band ?? null, channel: r.channel ?? null, ssid: r.ssid ?? null, bssid: r.bssid ?? null }));
}

function validateRaw(r: Partial<Raw>, label: string, errors: string[]): r is Raw {
  if (![r.x, r.y, r.rssi].every((v) => typeof v === 'number' && Number.isFinite(v))) { errors.push(`${label}: x, y and rssi must be numbers`); return false; }
  if (r.rssi! > 0 || r.rssi! < -120) { errors.push(`${label}: rssi ${r.rssi} is outside the plausible range -120..0 dBm`); return false; }
  return true;
}

export function parseSurveyCsv(text: string, f: Floor): ParsedSurvey {
  const notes: string[] = [], errors: string[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { measurements: [], observedAps: [], notes, errors: ['CSV has no data rows.'] };
  const delim = [',', ';', '\t'].map((d) => [d, lines[0].split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const header = splitLine(lines[0], delim).map(norm);
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h));
  const xm = idx(['xm', 'xmeters', 'xmetres']), ym = idx(['ym', 'ymeters', 'ymetres']);
  const xp = idx(['xpx', 'xpixels']), yp = idx(['ypx', 'ypixels']);
  const iRssi = idx(['rssi', 'rssidbm', 'signal', 'signaldbm']);
  if (iRssi < 0) errors.push('Missing rssi column (accepted: rssi, rssi_dbm, signal, signal_dbm).');
  let unit: 'm' | 'px' | null = null, ix = -1, iy = -1;
  if (xm >= 0 && ym >= 0) { unit = 'm'; ix = xm; iy = ym; }
  else if (xp >= 0 && yp >= 0) { unit = 'px'; ix = xp; iy = yp; }
  else errors.push('Missing coordinate columns. Use x_m,y_m (metres from the plan image top-left) or x_px,y_px (plan image pixels). Plain "x"/"y" is rejected because the unit would be ambiguous.');
  if (errors.length || !unit) return { measurements: [], observedAps: [], notes, errors };
  const iBand = idx(['band', 'bandghz']), iCh = idx(['channel', 'ch']), iSsid = idx(['ssid']), iBssid = idx(['bssid', 'apmac', 'mac']);
  const raw: Raw[] = [];
  let bad = 0;
  for (let i = 1; i < lines.length; i++) {
    const c = splitLine(lines[i], delim);
    const r: Partial<Raw> = {
      x: Number(c[ix]), y: Number(c[iy]), rssi: Number(c[iRssi]),
      band: iBand >= 0 ? bandOf(c[iBand]) : null, channel: iCh >= 0 && c[iCh] ? Number(c[iCh]) : null, ssid: iSsid >= 0 ? c[iSsid] || null : null, bssid: iBssid >= 0 ? c[iBssid] || null : null,
    };
    const e: string[] = [];
    if (validateRaw(r, `line ${i + 1}`, e)) raw.push(r); else { bad++; if (errors.length < 5) errors.push(...e); }
  }
  if (bad) notes.push(`${bad} row(s) rejected as invalid${bad > 5 ? ' (first 5 shown as errors)' : ''}.`);
  if (!raw.length) return { measurements: [], observedAps: [], notes, errors: errors.length ? errors : ['No valid rows.'] };
  const measurements = finish(raw, unit, f, notes, errors);
  return { measurements, observedAps: [], notes, errors: measurements.length ? [] : errors };
}

export function parseSurveyJson(text: string, f: Floor): ParsedSurvey {
  const notes: string[] = [], errors: string[] = [];
  let j: any;
  try { j = JSON.parse(text); } catch { return { measurements: [], observedAps: [], notes, errors: ['File is not valid JSON.'] }; }
  const unit = j?.unit === 'm' || j?.unit === 'px' ? (j.unit as 'm' | 'px') : null;
  if (!unit) errors.push('JSON must contain "unit": "m" or "px".');
  if (!Array.isArray(j?.measurements)) errors.push('JSON must contain a "measurements" array of {x,y,rssi,...}.');
  if (errors.length) return { measurements: [], observedAps: [], notes, errors };
  const raw: Raw[] = [];
  let bad = 0;
  j.measurements.forEach((m: any, i: number) => {
    const r: Partial<Raw> = { x: m?.x, y: m?.y, rssi: m?.rssi, band: bandOf(m?.band), channel: typeof m?.channel === 'number' ? m.channel : null, ssid: typeof m?.ssid === 'string' ? m.ssid : null, bssid: typeof m?.bssid === 'string' ? m.bssid : null };
    const e: string[] = [];
    if (validateRaw(r, `measurement ${i}`, e)) raw.push(r); else { bad++; if (errors.length < 5) errors.push(...e); }
  });
  if (bad) notes.push(`${bad} measurement(s) rejected as invalid.`);
  const measurements = raw.length ? finish(raw, unit!, f, notes, errors) : [];
  const aps: ObservedAp[] = [];
  if (Array.isArray(j.accessPoints)) for (const a of j.accessPoints) if (typeof a?.x === 'number' && typeof a?.y === 'number') {
    const p = unit === 'm' && f.pxPerM ? { x: (a.x * f.pxPerM) / f.alignment.scale, y: (a.y * f.pxPerM) / f.alignment.scale } : { x: a.x, y: a.y };
    aps.push({ name: String(a.name ?? 'AP'), x: p.x, y: p.y, band: a.band ?? null, channel: a.channel ?? null });
  }
  return { measurements, observedAps: aps, notes, errors: measurements.length ? [] : errors.length ? errors : ['No valid measurements.'] };
}

// ---------------- analysis (measured data only) ----------------
export interface GridCell { x: number; y: number; value: number | null; cls: 'G' | 'W' | 'N' }
export interface Analysis {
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

export function analyzeSurvey(sv: Survey, f: Floor, rooms: Room[], s: ProjectSettings, band: 'all' | '2.4' | '5' | '6' = 'all'): Analysis | null {
  const filtered = sv.measurements.filter((m) => band === 'all' || m.band === band);
  if (!filtered.length) return null;
  // strongest signal per location (rows may list several APs/SSIDs per point)
  const best = new Map<string, { x: number; y: number; rssi: number }>();
  for (const m of filtered) {
    const c = planToCanvas(m, f);
    const k = `${round(m.x, 1)}|${round(m.y, 1)}`;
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
  const cells: GridCell[] = [];
  let g = 0, w = 0, n = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cx = reg.x + (c + 0.5) * cellPx, cy = reg.y + (r + 0.5) * cellPx;
    const near = points.map((p) => ({ p, d: Math.hypot(p.x - cx, p.y - cy) })).filter((o) => o.d <= radiusPx).sort((a, b) => a.d - b.d).slice(0, 6);
    let value: number | null = null;
    if (near.length) {
      let sw = 0, sv2 = 0;
      for (const o of near) { const wt = 1 / Math.max(o.d, cellPx * 0.25) ** 2; sw += wt; sv2 += wt * o.p.rssi; }
      value = sv2 / sw;
    }
    const cls = value == null ? 'N' : value < th ? 'W' : 'G';
    if (cls === 'G') g++; else if (cls === 'W') w++; else n++;
    cells.push({ x: cx, y: cy, value, cls });
  }
  const tot = cells.length;
  const weakPts = points.filter((p) => p.rssi < th).length;
  notes.push(`Grid cells are INTERPOLATED between measurement points (inverse-distance, ≤ ${f.pxPerM ? s.surveyInterpolationRadiusM + ' m' : 'fallback radius'} from a measurement); cells farther away are shown as "no data", never filled in.`);
  notes.push('Where several APs/SSIDs were recorded at one location the strongest RSSI is used.');
  return {
    count: filtered.length, usedPoints: points.length, min: rs[0], max: rs[rs.length - 1], mean: round(mean, 1), median: round(median, 1),
    weakPointCount: weakPts, weakPointPct: round((weakPts / points.length) * 100, 1), thresholdDbm: th, band,
    cols, rows, cellPx, x0: reg.x, y0: reg.y, cells, goodPct: round((g / tot) * 100, 1), weakPct: round((w / tot) * 100, 1), noDataPct: round((n / tot) * 100, 1),
    radiusM: f.pxPerM ? s.surveyInterpolationRadiusM : null, notes, points,
  };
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

export function recommendAps(a: Analysis, f: Floor, existing: Device[], observed: ObservedAp[], s: ProjectSettings): ApRecommendation[] {
  const recs: ApRecommendation[] = [];
  const R = f.pxPerM ? Math.sqrt(s.apCoverageAreaM2 / Math.PI) * f.pxPerM : a.cellPx * 5;
  const existingPts = [
    ...existing.filter((d) => d.type === 'access-point' && d.floorId === f.id && d.status !== 'proposed').map((d) => ({ name: d.name, x: d.x, y: d.y })),
    ...observed.map((o) => ({ name: o.name, ...planToCanvas(o, f) })),
  ];
  let weak = a.points.filter((p) => p.rssi < a.thresholdDbm).sort((p, q) => p.rssi - q.rssi);
  let i = 0;
  while (weak.length && i < 25) {
    const seed = weak[0];
    const cluster = weak.filter((p) => dist(p, seed) <= R);
    const c = { x: cluster.reduce((t, p) => t + p.x, 0) / cluster.length, y: cluster.reduce((t, p) => t + p.y, 0) / cluster.length };
    weak = weak.filter((p) => dist(p, seed) > R);
    const near = existingPts.map((e) => ({ e, d: dist(e, c) })).sort((p, q) => p.d - q.d)[0];
    const worst = Math.min(...cluster.map((p) => p.rssi));
    const mDist = (px: number) => (f.pxPerM ? `${round(px / f.pxPerM, 0)} m` : `${round(px, 0)} px`);
    if (near && near.d < R) {
      recs.push({
        id: `r${i}`, kind: 'inspect-existing', x: c.x, y: c.y, basis: 'measured', confidence: cluster.length >= 3 ? 'medium' : 'low', weakPoints: cluster.length,
        reason: `${cluster.length} measured point(s) below ${a.thresholdDbm} dBm (weakest ${worst} dBm) lie within ${mDist(near.d)} of existing AP "${near.e.name}". The AP may be obstructed, mis-mounted or low-power — inspect it and consider relocating it towards this spot before adding hardware.`,
      });
    } else {
      recs.push({
        id: `r${i}`, kind: 'add-ap', x: c.x, y: c.y, basis: 'measured', confidence: cluster.length >= 3 ? 'medium' : 'low', weakPoints: cluster.length,
        reason: `${cluster.length} measured point(s) below ${a.thresholdDbm} dBm (weakest ${worst} dBm) and no existing AP within ~${mDist(R)} (planning radius from the ${s.apCoverageAreaM2} m² assumption). Candidate AP location = centroid of those points. NOT a verified improvement.`,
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
    const area = f.pxPerM ? round((members.length * a.cellPx * a.cellPx) / (f.pxPerM * f.pxPerM), 0) : null;
    recs.push({ id: `m${recs.length}`, kind: 'measure-more', x: cx, y: cy, basis: 'measured', confidence: 'low', areaM2: area, reason: `No measurements within range for a region of ${members.length} grid cells${area ? ` (~${area} m²)` : ''}. Coverage here is unknown — walk this area and re-survey.` });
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

export function recommendFromInterpretation(it: ImageInterpretation, sv: Survey, _f: Floor): ApRecommendation[] {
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
