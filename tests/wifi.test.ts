import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS as settings, type Floor, type Survey } from '../shared/types.ts';
import { newRequirement } from '../shared/requirements.ts';
import { analyzeSurvey, compareSurveys, matchesFloor, parseSurveyCsv, parseSurveyJson,
  planToCanvas, recommendAps, recommendFromInterpretation, surveyImageToCanvas } from '../shared/wifi.ts';

// Synthetic regression fixtures only. No inference of real-world RF accuracy.
const floor: Floor = {
  id: 'f', projectId: 'p', buildingId: 'b', name: 'Test', level: 0, file: null,
  previewName: 'plan.png', widthPx: 100, heightPx: 100, pxPerM: 10,
  scaleSource: 'calibrated', calibration: null, floorHeightM: 3,
  alignment: { x: 0, y: 0, rotationDeg: 0, scale: 1, opacity: 1 },
};
const header = 'x_m,y_m,rssi_dbm,band,channel,ssid,bssid,timestamp';
const csv = [header,
  '2,2,-80,5 GHz,36,"Lab, East",02:00:00:00:00:01,2026-04-03T09:00:00+05:30',
  '2,2,-46,2.4,6,"Lab, East",02:00:00:00:00:02,2026-04-03T09:00:01+05:30',
  '2,2,-45,5,36,Guest,02:00:00:00:00:03,2026-04-03T09:00:02+05:30',
  '8,8,-78,6,37,"Lab, East",02:00:00:00:00:04,2026-04-03T09:00:03+05:30',
].join('\n');
const sample = (x: number, y: number, rssi = -78) => ({ x, y, rssi, band: 5, channel: 36, ssid: 'Lab' });
function survey(measurements: unknown[], id = 'survey'): Survey {
  const parsed = parseSurveyJson(JSON.stringify({ unit: 'm', measurements }), floor);
  return { ...parsed, id, floorId: floor.id, projectId: floor.projectId, name: id, synthetic: true,
    sourceType: 'structured-json', file: null, imageW: 0, imageH: 0, alignment: floor.alignment,
    parseNotes: parsed.notes, notes: '', createdAt: '', interpretation: null };
}

describe('structured field survey workflow', () => {
  it('keeps timestamps and identifiers and separates colocated bands and networks', () => {
    const parsed = parseSurveyCsv(csv, floor);
    expect(parsed.measurements).toHaveLength(4);
    expect(parsed.measurements[0]).toMatchObject({ x: 20, y: 20, band: '5', channel: 36,
      ssid: 'Lab, East', bssid: '02:00:00:00:00:01', timestamp: '2026-04-03T09:00:00+05:30' });
    expect(parsed.observedAps).toEqual([]);
    const sv = { ...survey([]), ...parsed, notes: '', parseNotes: parsed.notes };
    expect(analyzeSurvey(sv, floor, [], settings, '5', 'Lab, East')?.max).toBe(-80);
    expect(analyzeSurvey(sv, floor, [], settings, '6')?.max).toBe(-78);
    expect(analyzeSurvey(sv, floor, [], settings, '2.4')?.max).toBe(-46);
    expect(analyzeSurvey(sv, floor, [], settings, '6', 'Guest')).toBeNull();
  });

  it('maps observations, APs and overlays through scale, rotation and translation', () => {
    const f = { ...floor, alignment: { ...floor.alignment, x: 80, y: 40, rotationDeg: 90, scale: 2 } };
    const parsed = parseSurveyJson(JSON.stringify({ unit: 'm', measurements: [sample(2, 3)],
      accessPoints: [{ name: 'A', x: 2, y: 3, band: 5, channel: 36 }, { x: -1, y: 2 }, { name: 'B' }] }), f);
    expect(parsed.observedAps).toEqual([{ name: 'A', x: 10, y: 15, band: '5', channel: 36 }]);
    expect(planToCanvas(parsed.measurements[0], f)).toEqual({ x: 50, y: 60 });
    expect(surveyImageToCanvas(parsed.observedAps[0], f.alignment)).toEqual({ x: 50, y: 60 });
    const sv = { ...survey([]), ...parsed, notes: '', parseNotes: parsed.notes };
    expect(matchesFloor(sv, { ...f, pxPerM: 12 })).toBe(false);
    expect(analyzeSurvey(sv, { ...f, previewName: 'new.png' }, [], settings)).toBeNull();
  });

  it('rejects conflicting units, invalid metadata, impossible dates and out-of-plan points', () => {
    expect(parseSurveyCsv('x_m,y_m,x_px,y_px,rssi\n1,2,3,4,-60', floor).measurements).toEqual([]);
    expect(parseSurveyJson('{"unit":"ft","measurements":[]}', floor).errors.length).toBeGreaterThan(0);
    const valid = sample(1, 1);
    const sv = survey([null, {}, sample(-1, 2), sample(1, 11), sample(2, 2, 0),
      { ...valid, band: '5000MHz' }, { ...valid, channel: 1.5 }, { ...valid, bssid: 'bad' },
      { ...valid, timestamp: '2026-02-30T11:00:00Z' }, { ...valid, rssi: null }, valid]);
    expect(sv.measurements).toHaveLength(1);
    expect(sv.parseNotes.join(' ')).toContain('10 row(s) rejected');
    expect(sv.measurements[0].timestamp).toBeNull();
  });

  it('does not turn repeated samples into density or fill unsurveyed regions', () => {
    const sv = survey([sample(1, 1), sample(1, 1)]);
    const a = analyzeSurvey(sv, floor, [], { ...settings, surveyInterpolationRadiusM: 2 })!;
    expect(a.density).toBe(1);
    expect(a.confidence).toBe('low');
    expect(a.lowPct).toBeGreaterThan(0);
    expect(a.noDataPct).toBeGreaterThan(70);
    expect(a.cells.at(-1)).toMatchObject({ support: 0, value: null, cls: 'N' });
    expect(recommendAps(a, floor, [], [], settings).every(r => r.kind === 'measure-more')).toBe(true);
  });

  it('keeps clustered readings low confidence even when the radius covers the floor', () => {
    const sv = survey([sample(1, 1), sample(1.1, 1), sample(1, 1.1)]);
    const a = analyzeSurvey(sv, floor, [], { ...settings, surveyInterpolationRadiusM: 30 })!;
    expect(a.noDataPct).toBe(0);
    expect(a.confidence).toBe('low');
    expect(recommendAps(a, floor, [], [], settings)[0].kind).toBe('measure-more');
  });

  it('checks observed APs and adjusts weak clusters for accepted client demand', () => {
    const sv = survey([sample(3, 3), sample(3, 7), sample(7, 3), sample(7, 7)]);
    const a = analyzeSurvey(sv, floor, [], settings, '5')!;
    expect(a.confidence).toBe('medium');
    const ap = { x: 50, y: 50, name: 'Site AP', band: '5' };
    expect(recommendAps(a, floor, [], [ap], settings)[0].kind).toBe('inspect-existing');
    expect(recommendAps(a, floor, [], [{ ...ap, band: '6' }], settings)[0].kind).toBe('add-ap');
    const clients = newRequirement('p', 'endpoints.wireless-clients', 200, { status: 'accepted' });
    const recs = recommendAps(a, floor, [], [], settings, [clients]);
    expect(recs).toHaveLength(4);
    expect(recs.every(r => r.confidence === 'low' && r.reason.includes('200 concurrent'))).toBe(true);
  });

  it('rejects reversed capture times regardless of import order', () => {
    const dated = (timestamp: string) => survey([{ ...sample(1, 2), timestamp }], timestamp);
    const early = dated('2026-04-03T08:00:00Z'), late = dated('2026-04-04T08:00:00Z');
    expect(compareSurveys(late, early, floor, settings, '5', 'Lab')).toBeNull();
    expect(compareSurveys(early, late, floor, settings, '5', 'Lab')?.matched).toBe(1);
  });

  it('compares only paired observations for the same floor, band and SSID', () => {
    const before = survey([sample(1, 1, -79), sample(3, 3, -55), sample(7, 7)], 'before');
    const after = survey([sample(1, 1, -59), sample(3, 3, -71), sample(9, 9, -44)], 'after');
    expect(compareSurveys(before, after, floor, settings, '5', 'Lab')).toEqual({ matched: 2, recovered: 1, degraded: 1, meanDelta: 2 });
    expect(compareSurveys(before, after, floor, settings, '6', 'Lab')).toBeNull();
    expect(compareSurveys(before, after, floor, settings, '5', 'Other')).toBeNull();
    expect(compareSurveys(before, { ...after, floorId: 'other' }, floor, settings, '5', 'Lab')).toBeNull();
    expect(compareSurveys(before, { ...after, synthetic: false }, floor, settings, '5', 'Lab')).toBeNull();
  });
});

it('keeps incomplete capture times separate from upload time and flags evidence age',async()=>{
  const { captureEvidence, reviewDate }=await import('../shared/evidence.ts');
  const now=Date.parse('2026-01-01T00:00:00Z');
  expect(reviewDate('2025-11-01',30,now)).toBe('review due');
  expect(reviewDate('2025-11-01',365,now)).toBe('dated');
  expect(captureEvidence([{timestamp:'2027-01-01T00:00:00Z'},{}],now)).toMatchObject({dated:0,status:'incomplete dates',range:'unknown'});
  expect(captureEvidence([{timestamp:'2020-01-01T00:00:00Z'}],now).status).toBe('review due');
});

it('does not pass coverage on undated partial readings',async()=>{
  const { validate }=await import('../shared/validation.ts');
  const sv={...survey([sample(2,2,-40),sample(2,6,-40),sample(6,2,-40)]),synthetic:false};
  const rows=validate({settings:{...settings,surveyInterpolationRadiusM:2},budget:null,devices:[],connections:[],
    floors:[floor],rooms:[],annotations:[],racks:[],requirements:[],catalog:[],surveys:[sv]});
  for(const rule of ['WF-NODATA','WF-EVIDENCE','WF-WEAK'])
    expect(rows).toContainEqual(expect.objectContaining({rule,status:'unverified'}));
});

it('withholds colour recommendations after plan replacement',()=>{
  const sv={...survey([sample(2,2)]),sourceType:'heatmap-image' as const,measurements:[]};
  const itp={cols:2,rows:2,cells:'WWWW',legend:'warm-strong' as const,imageW:100,imageH:100,note:''};
  expect(recommendFromInterpretation(itp,sv,floor)).toHaveLength(1);
  expect(recommendFromInterpretation(itp,sv,{...floor,previewName:'changed.png'})).toEqual([]);
});
