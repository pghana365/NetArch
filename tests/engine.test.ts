import { describe, expect, it } from 'vitest';
import { DEMO_CATALOG } from '../shared/catalog-seed.ts';
import { DEFAULT_SETTINGS, type Device, type Floor, type Project, type Room, type Survey } from '../shared/types.ts';
import { parseCidr, overlaps, gatewayInside, checkNetworks } from '../shared/net.ts';
import { evaluate, recommend, type Criteria } from '../shared/matching.ts';
import { allocatePorts, poeReports, portSummary, toProductMap } from '../shared/ports.ts';
import { analyzeSurvey, classifyHeatmap, parseSurveyCsv, parseSurveyJson } from '../shared/wifi.ts';
import { generatePlan } from '../shared/planner.ts';
import { newRequirement, keywordExtract } from '../shared/requirements.ts';
import { summarize, validate } from '../shared/validation.ts';
import { buildReport, toCsv, equipmentTable } from '../shared/report.ts';
import { costReport, cableSupports } from '../shared/cabling.ts';
import { rackHeight } from '../shared/racks.ts';

const project: Project = { id: 'p1', name: 'Test', organization: '', description: '', budget: null, location: '', existingInfrastructure: '', settings: { ...DEFAULT_SETTINGS }, createdAt: '', updatedAt: '' };
const floor = (over: Partial<Floor> = {}): Floor => ({
  id: 'f1', projectId: 'p1', buildingId: 'b1', name: 'Ground', level: 0, file: null, previewName: null, widthPx: 1000, heightPx: 600, pxPerM: 10, scaleSource: 'calibrated', calibration: null,
  floorHeightM: 3.5, alignment: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 }, ...over,
});
const room = (id: string, x: number, y: number, w: number, h: number): Room => ({ id, projectId: 'p1', floorId: 'f1', name: id, roomType: 'classroom', geometry: { type: 'rect', x, y, w, h }, constraints: { noInstall: false, notes: '' }, source: 'technician' });

describe('network math', () => {
  it('parses CIDR and detects overlap', () => {
    const a = parseCidr('10.0.0.0/24')!, b = parseCidr('10.0.0.128/25')!, c = parseCidr('10.0.1.0/24')!;
    expect(a.size).toBe(256);
    expect(overlaps(a, b)).toBe(true);
    expect(overlaps(a, c)).toBe(false);
    expect(parseCidr('10.0.0.0/33')).toBeNull();
    expect(parseCidr('999.1.1.1/24')).toBeNull();
    expect(gatewayInside('10.0.0.0/24', '10.0.0.1')).toBe(true);
    expect(gatewayInside('10.0.0.0/24', '10.0.1.1')).toBe(false);
  });
  it('rejects network and broadcast gateways while retaining point-to-point addressing',()=>{
    const n={id:'n',name:'LAN',projectId:'p1',subnet:'10.0.0.0/30',vlanId:null,purpose:'',assumption:'',origin:'technician' as const};
    for(const gateway of ['10.0.0.0','10.0.0.3'])
      expect(checkNetworks([{...n,gateway}],()=>1)).toContainEqual(expect.objectContaining({level:'fail'}));
    expect(checkNetworks([{...n,subnet:'10.0.0.0/31',gateway:'10.0.0.0'}],()=>1)).toEqual([]);
  });
  it('flags overlapping and undersized networks', () => {
    const base = { projectId: 'p1', gateway: '', purpose: '', assumption: '', origin: 'technician' as const };
    const issues = checkNetworks([
      { ...base, id: 'a', name: 'A', vlanId: 10, subnet: '10.0.0.0/24' },
      { ...base, id: 'b', name: 'B', vlanId: 10, subnet: '10.0.0.0/25' },
      { ...base, id: 'c', name: 'C', vlanId: 30, subnet: '10.0.5.0/30' },
    ], (n) => (n.id === 'c' ? 50 : 1));
    expect(issues.some((i) => i.level === 'fail')).toBe(true);
    expect(issues.some((i) => i.networkId === 'c')).toBe(true);
  });
});

describe('catalog and matching', () => {
  it('seeds only clearly-labelled demo profiles without prices or URLs', () => {
    expect(DEMO_CATALOG.length).toBeGreaterThan(5);
    for (const p of DEMO_CATALOG) {
      expect(p.verification).toBe('demo');
      expect(p.price).toBeNull();
      expect(p.officialUrl).toBeNull();
    }
  });
  it('never turns a missing spec into a pass', () => {
    const sw = DEMO_CATALOG.find((p) => p.category === 'switch')!;
    const bare = { ...sw, specs: { portGroups: [] } };
    const crit: Criteria = { category: 'switch', minPorts: 8, priorities: {} };
    const r = evaluate(bare, crit);
    expect(r.qualified).toBe(false);
    expect(r.unconfirmed).toBe(true);
  });
  it('rejects products that fail a mandatory criterion', () => {
    const rec = recommend(DEMO_CATALOG.filter((p) => p.category === 'switch'), { category: 'switch', minPorts: 9999, priorities: {} });
    expect(rec.qualified).toHaveLength(0);
    expect(rec.picks.overall.match).toBeNull();
  });
  it('a price limit cannot pass on a product without a price', () => {
    const rec = recommend(DEMO_CATALOG.filter((p) => p.category === 'switch'), { category: 'switch', maxPrice: 1_000_000, currency: 'INR', priorities: {} });
    expect(rec.qualified).toHaveLength(0);
  });
});

describe('Wi-Fi survey parsing and analysis', () => {
  const f = floor();
  it('rejects empty coordinates and RSSI without losing valid zero coordinates', () => {
    const parsed = parseSurveyCsv('x_px,y_px,rssi\n,20,-60\n5, ,-50\n20,30,\n0,0,-71', f);
    expect(parsed.measurements).toMatchObject([{ x: 0, y: 0, rssi: -71 }]);
    expect(parsed.notes.join(' ')).toContain('3 row(s) rejected');
  });
  it('rejects ambiguous coordinates', () => {
    const r = parseSurveyCsv('x,y,rssi\n1,2,-60\n', f);
    expect(r.measurements).toHaveLength(0);
    expect(r.errors.join(' ')).toMatch(/ambiguous|x_m|unit/i);
  });
  it('converts metre coordinates with the calibrated scale', () => {
    const r = parseSurveyCsv('x_m,y_m,rssi,band\n5,10,-60,5\n20,10,-80,2.4\n', f);
    expect(r.measurements).toHaveLength(2);
    expect(r.measurements[0]).toMatchObject({ x: 50, y: 100, rssi: -60, band: '5' });
  });
  it('refuses metre coordinates on an uncalibrated floor', () => {
    const r = parseSurveyCsv('x_m,y_m,rssi\n5,10,-60\n', floor({ pxPerM: null }));
    expect(r.measurements).toHaveLength(0);
    expect(r.errors.join(' ')).toMatch(/calibrat/i);
  });
  it('rejects implausible RSSI values', () => {
    const r = parseSurveyCsv('x_px,y_px,rssi\n5,10,20\n6,10,-60\n', f);
    expect(r.measurements).toHaveLength(1);
    expect(r.notes.join(' ')).toMatch(/rejected/i);
  });
  it('requires an explicit unit in JSON', () => {
    expect(parseSurveyJson(JSON.stringify({ measurements: [{ x: 1, y: 1, rssi: -60 }] }), f).measurements).toHaveLength(0);
    expect(parseSurveyJson(JSON.stringify({ unit: 'px', measurements: [{ x: 1, y: 1, rssi: -60 }] }), f).measurements).toHaveLength(1);
  });
  it('computes statistics from measured points only and leaves far cells as no-data', () => {
    const pts = ['x_px,y_px,rssi', '100,100,-50', '120,100,-55', '100,120,-85', '900,500,-90'].join('\n');
    const m = parseSurveyCsv(pts, f).measurements;
    const sv: Survey = { id: 's', projectId: 'p1', floorId: 'f1', name: 's', sourceType: 'structured-csv', file: null, measurements: m, observedAps: [], imageW: 0, imageH: 0, alignment: f.alignment, interpretation: null, parseNotes: [], synthetic: false, notes: '', createdAt: '' };
    const a = analyzeSurvey(sv, f, [], project.settings)!;
    expect(a.usedPoints).toBe(4);
    expect(a.min).toBe(-90);
    expect(a.max).toBe(-50);
    expect(a.weakPointCount).toBe(2);
    expect(a.noDataPct).toBeGreaterThan(0);
    expect(a.goodPct + a.weakPct + a.noDataPct).toBeCloseTo(100, 0);
    expect(a.cells.filter((c) => c.cls === 'N').every((c) => c.value === null)).toBe(true);
  });
  it('classifies heatmap colours without inventing values', () => {
    const w = 8, h = 8; const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { data[i * 4] = 220; data[i * 4 + 1] = 20; data[i * 4 + 2] = 20; data[i * 4 + 3] = 255; }
    const warm = classifyHeatmap(data, w, h, 'warm-strong', 4);
    const cool = classifyHeatmap(data, w, h, 'cool-strong', 4);
    expect(new Set(warm.cells)).toEqual(new Set(['S']));
    expect(new Set(cool.cells)).toEqual(new Set(['W']));
    expect(warm.note).toMatch(/inferred|colours/i);
  });
});

describe('port, PoE and cabling engine', () => {
  const products = toProductMap(DEMO_CATALOG);
  const sw = DEMO_CATALOG.find((p) => p.category === 'switch' && (p.specs.portGroups ?? []).some((g) => g.poe !== 'none' && g.role === 'access'))!;
  const ap = DEMO_CATALOG.find((p) => p.category === 'access-point')!;
  const mkDev = (id: string, type: Device['type'], productId: string | null, extra: Partial<Device> = {}): Device => ({
    id, projectId: 'p1', name: id, type, productId, manufacturer: '', model: '', sku: '', quantity: 1, quantitySource: 'calculated', floorId: 'f1', x: 0, y: 0, status: 'proposed', origin: 'manual', poePowered: false, powerDrawW: null, networkIds: [], notes: '', ...extra,
  });
  it('allocates distinct ports and reports shortages', () => {
    const devices = [mkDev('sw', 'switch', sw.id), mkDev('ap1', 'access-point', ap.id, { poePowered: true }), mkDev('ap2', 'access-point', ap.id, { poePowered: true })];
    const conn = (id: string, b: string) => ({ id, projectId: 'p1', aDeviceId: 'sw', bDeviceId: b, count: 1, aPorts: [], bPorts: [], cableType: null, cableTypeSource: 'suggested' as const, cableRationale: '', mediaPref: null, lengthOverrideM: null, purpose: 'access' as const, status: 'planned' as const, notes: '' });
    const out = allocatePorts(devices, [conn('c1', 'ap1'), conn('c2', 'ap2')], products);
    const used = out.connections.flatMap((c) => c.aPorts);
    expect(new Set(used).size).toBe(used.length);
    expect(used.length).toBe(2);
    expect(portSummary(devices[0], out.connections, products).used).toBe(2);
  });
  it('treats unknown PoE draw as unknown, never zero', () => {
    const devices = [mkDev('sw', 'switch', sw.id), mkDev('cam', 'endpoint', null, { poePowered: true, endpointKind: 'ip-camera', quantity: 3 })];
    const conns = allocatePorts(devices, [{ id: 'c', projectId: 'p1', aDeviceId: 'sw', bDeviceId: 'cam', count: 3, aPorts: [], bPorts: [], cableType: null, cableTypeSource: 'suggested', cableRationale: '', mediaPref: null, lengthOverrideM: null, purpose: 'access', status: 'planned', notes: '' }], products).connections;
    const r = poeReports(devices, conns, products).find((x) => x.deviceId === 'sw')!;
    expect(r.unknownUnits).toBe(3);
    expect(r.remainingW).toBeNull();
    expect(r.loadW).toBe(0);
  });
  it('uses technician-provided PoE draw', () => {
    const devices = [mkDev('sw', 'switch', sw.id), mkDev('cam', 'endpoint', null, { poePowered: true, endpointKind: 'ip-camera', quantity: 2, powerDrawW: 12 })];
    const conns = allocatePorts(devices, [{ id: 'c', projectId: 'p1', aDeviceId: 'sw', bDeviceId: 'cam', count: 2, aPorts: [], bPorts: [], cableType: null, cableTypeSource: 'suggested', cableRationale: '', mediaPref: null, lengthOverrideM: null, purpose: 'access', status: 'planned', notes: '' }], products).connections;
    const r = poeReports(devices, conns, products).find((x) => x.deviceId === 'sw')!;
    expect(r.loadW).toBe(24);
    expect(r.unknownUnits).toBe(0);
  });
  it('cable limits are conservative', () => {
    expect(cableSupports('cat6', 1000, 50)).toBe('ok');
    expect(cableSupports('cat5e', 10000, 30)).toBe('no');
  });
  it('cost is incomplete when prices are missing', () => {
    const devices = [mkDev('sw', 'switch', sw.id)];
    const c = costReport(devices, [], [], [floor()], [], products, project.settings, null);
    expect(c.complete).toBe(false);
    expect(c.hardwareMissing).toBeGreaterThan(0);
    expect(c.grandTotalKnown).toBe(0);
  });
  it('rack height is unknown without data', () => {
    expect(rackHeight(mkDev('x', 'switch', null), products).u).toBeNull();
  });
});

describe('requirements', () => {
  it('keyword extraction yields candidates only', () => {
    const c = keywordExtract('p1', 'School with 40 desktop computers and 6 IP cameras, guest wifi');
    expect(c.length).toBeGreaterThan(0);
    expect(c.every((r) => r.status === 'candidate')).toBe(true);
    expect(c.find((r) => r.key === 'endpoints.desktop')?.value).toBe(40);
  });
});

describe('plan generation and validation', () => {
  const f = floor();
  const rooms = [room('A', 50, 50, 300, 200), room('B', 400, 50, 300, 200)];
  const reqs = [
    newRequirement('p1', 'endpoints.desktop', 40, { quantityKind: 'fixed', status: 'accepted', source: 'technician' }),
    newRequirement('p1', 'endpoints.ip-camera', 6, { quantityKind: 'fixed', status: 'accepted', source: 'technician' }),
    newRequirement('p1', 'tech.wifi-coverage', true, { status: 'accepted', source: 'technician' }),
    newRequirement('p1', 'tech.guest-network', true, { status: 'accepted', source: 'technician' }),
  ];
  const run = () => generatePlan({ project, floors: [f], rooms, annotations: [], requirements: reqs, surveys: [], catalog: DEMO_CATALOG, keptDevices: [] });

  it('surfaces changed fixed endpoint and rack demand without modifying a proposal',()=>{
    const out=run();
    const requirements=[{...reqs[0],value:41},newRequirement('p1','equipment.rack',1,{status:'accepted',quantityKind:'fixed'})];
    const m=buildReport({project,building:null,floors:[f],rooms,annotations:[],...out,racks:[],requirements,surveys:[]},DEMO_CATALOG);
    expect(m.validation.filter(r=>r.rule==='HW-QTY')).toHaveLength(2);
    expect(out.devices.filter(d=>d.endpointKind==='desktop').reduce((n,d)=>n+d.quantity,0)).toBe(40);
  });
  it('does not distribute demand for a removed floor across remaining floors',()=>{
    const out=generatePlan({project,floors:[f],rooms,annotations:[],requirements:[{...reqs[0],floorId:'gone'}],
      surveys:[],catalog:DEMO_CATALOG,keptDevices:[]});
    expect(out.devices.some(d=>d.endpointKind==='desktop')).toBe(false);
    expect(out.report.missing.join(' ')).toContain('gone');
  });
  it('does not certify network capacity for unassigned endpoints or unmapped wireless clients',()=>{
    const out=run();
    const m=buildReport({project,building:null,floors:[f],rooms,annotations:[],...out,
      devices:out.devices.map(d=>d.endpointKind==='desktop'?{...d,networkIds:[]}:d),requirements:reqs,surveys:[]},DEMO_CATALOG);
    expect(m.validation.map(r=>r.rule)).toEqual(expect.arrayContaining(['LG-MEMBERSHIP','LG-CLIENTS']));
    expect(m.validation.some(r=>r.rule==='LG-NETWORK' && r.status==='pass')).toBe(false);
  });
  it('does not invent an AP when neither area nor demand is known', () => {
    const plan = generatePlan({ project, floors: [floor({ pxPerM: null })], rooms: [], annotations: [], requirements: reqs, surveys: [], catalog: DEMO_CATALOG, keptDevices: [] });
    expect(plan.devices.some(d => d.type === 'access-point')).toBe(false);
    expect(plan.report.missing.join(' ')).toContain('AP quantity unknown');
  });
  it('reuses a renamed management network on regeneration', () => {
    const previousNetworks = run().networks;
    const mgmt = previousNetworks.find(n => n.vlanId === 99)!;
    mgmt.name = 'Mgmt Audit';
    mgmt.origin = 'technician';
    const out = generatePlan({ project, floors: [f], rooms, annotations: [], requirements: reqs, surveys: [], catalog: DEMO_CATALOG, keptDevices: [], previousNetworks });
    expect(out.networks.filter(n => n.vlanId === 99)).toEqual([mgmt]);
    expect(out.devices.find(d => d.type === 'switch')?.networkIds).toContain(mgmt.id);
  });
  it('uses the firewall fiber interface for a fiber-only core', () => {
    const out = run();
    const fw = out.devices.find(d => d.type === 'firewall')!;
    const link = out.connections.find(c => c.aDeviceId === fw.id)!;
    expect(link.cableType).toMatch(/^fiber/);
    expect([5, 6]).toContain(link.aPorts[0]);
  });
  it('keeps generated router, firewall and switches separately selectable', () => {
    const gear = run().devices.filter(d => ['router', 'firewall', 'switch'].includes(d.type));
    expect(gear.length).toBeGreaterThan(2);
    expect(new Set(gear.map(d => [d.floorId, d.x, d.y].join(':'))).size).toBe(gear.length);
  });
  it('generates a deterministic design with labelled calculations', () => {
    const a = run(), b = run();
    expect(a.devices.length).toBeGreaterThan(0);
    expect(a.report.calculations.length).toBeGreaterThan(0);
    expect(a.devices.map((d) => d.name)).toEqual(b.devices.map((d) => d.name));
    expect(a.connections.length).toBe(b.connections.length);
  });
  it('does not invent prices or camera PoE draw', () => {
    const out = run();
    const cost = costReport(out.devices, out.connections, out.racks, [f], [], toProductMap(DEMO_CATALOG), project.settings, null);
    expect(cost.complete).toBe(false);
    expect(cost.grandTotalKnown).toBe(0);
  });
  it('produces validation results with honest unverified statuses for demo data', () => {
    const out = run();
    const res = validate({ settings: project.settings, budget: null, floors: [f], rooms, annotations: [], devices: out.devices, connections: out.connections, racks: out.racks, networks: out.networks, requirements: reqs, surveys: [], catalog: DEMO_CATALOG });
    expect(res.length).toBeGreaterThan(0);
    const s = summarize(res);
    expect(s.fullyValidated).toBe(false);
    expect(res.some((r) => r.category === 'wifi' && r.status !== 'pass')).toBe(true);
  });
  it('fails validation when a device sits in a no-install room', () => {
    const out = run();
    const ap = out.devices.find((d) => d.type === 'access-point')!;
    const blocked = rooms.map((r) => ({ ...r, constraints: { noInstall: true, notes: '' }, geometry: { ...r.geometry, x: ap.x - 5, y: ap.y - 5, w: 10, h: 10 } }));
    const res = validate({ settings: project.settings, budget: null, floors: [f], rooms: blocked, annotations: [], devices: out.devices, connections: out.connections, racks: out.racks, networks: out.networks, requirements: reqs, surveys: [], catalog: DEMO_CATALOG });
    expect(res.some((r) => r.category === 'physical' && r.status === 'fail')).toBe(true);
  });
  it('keeps demonstration surveys out of field evidence and reports', () => {
    const out = run();
    const survey: Survey = { id: 's', projectId: project.id, floorId: f.id, name: 'demo', sourceType: 'structured-csv', file: null,
      measurements: parseSurveyCsv('x_px,y_px,rssi\n100,100,-80', f).measurements, observedAps: [], imageW: 0, imageH: 0,
      alignment: f.alignment, interpretation: null, parseNotes: [], synthetic: true, notes: '', createdAt: '' };
    const bundle = { project, building: null, floors: [f], rooms, annotations: [], devices: out.devices, connections: out.connections, racks: out.racks, networks: out.networks, requirements: reqs, surveys: [survey] };
    const report = buildReport(bundle, DEMO_CATALOG);
    expect(report.wifi[0].analysis).toBeNull();
    expect(report.validation).toContainEqual(expect.objectContaining({ rule: 'WF-NOSURVEY', status: 'unverified' }));
    survey.synthetic = false;
    const field = buildReport(bundle, DEMO_CATALOG);
    expect(field.wifi[0].analysis?.min).toBe(-80);
    expect(field.validation).not.toContainEqual(expect.objectContaining({ rule: 'WF-WEAK', status: 'pass' }));
  });
  it('does not report a shared port as a single valid peer',()=>{
    const out=run();
    const link=out.connections.find(c=>out.devices.some(d=>d.id===c.aDeviceId && d.type==='switch') && c.aPorts.length)!;
    const m=buildReport({project,building:null,floors:[f],rooms,annotations:[],...out,
      connections:[...out.connections,{...link,id:'duplicate'}],requirements:reqs,surveys:[]},DEMO_CATALOG);
    expect(m.ports.map(toCsv).join(' ')).toContain('CONFLICT');
  });
  it('exports CSV with unknowns left unknown', () => {
    const out = run();
    const bundle = { project, building: null, floors: [f], rooms, annotations: [], devices: out.devices, connections: out.connections, racks: out.racks, networks: out.networks, requirements: reqs, surveys: [] };
    const m = buildReport(bundle, DEMO_CATALOG);
    const csv = toCsv(equipmentTable(m));
    expect(csv.split('\n').length).toBeGreaterThan(1);
    expect(csv).not.toMatch(/NaN|undefined/);
  });
  it('CSV export neutralises spreadsheet formulas', () => {
    const csv = toCsv({ title: 't', columns: ['a'], rows: [['=HYPERLINK("http://x")'], ['+1+1'], ['@cmd']] });
    for (const line of csv.split('\n').slice(1)) expect(line.replace(/^"/, '')).not.toMatch(/^[=+@-]/);
  });
});
