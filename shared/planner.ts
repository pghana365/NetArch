import type { Annotation, Connection, Device, EndpointKind, Floor, LogicalNetwork, Product, Project, Rack, Requirement, Room, Survey } from './types.ts';
import { centroid, floorBounds, px2m2, round, uid } from './geometry.ts';
import { matchesFloor } from './wifi.ts';
import { reqBool, reqNumber, reqText } from './requirements.ts';
import { allocatePorts, poeDraw, portsOf, toProductMap, type ProductMap } from './ports.ts';
import { applyCableSuggestions } from './cabling.ts';
import { projectCriteria } from './project-criteria.ts';
import { recommend, type Criteria } from './matching.ts';
import { autoPlaceRack, rackHeight } from './racks.ts';

export interface Calc { label: string; value: string; kind: 'calculated' | 'estimate' | 'fixed' | 'assumption'; detail: string }
export interface PlanReport {
  calculations: Calc[];
  assumptions: string[];
  missing: string[];
  conflicts: string[];
  notes: string[];
}
export interface PlanInput {
  project: Project;
  floors: Floor[];
  rooms: Room[];
  annotations: Annotation[];
  requirements: Requirement[];
  surveys: Survey[];
  catalog: Product[];
  /** devices the technician created or modified: kept as they are */
  keptDevices: Device[];
  previousNetworks?: LogicalNetwork[];
}
export interface PlanOutput { devices: Device[]; connections: Connection[]; racks: Rack[]; networks: LogicalNetwork[]; report: PlanReport }

function distribute(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => base + (i < total - base * n ? 1 : 0));
}

const ENDPOINT_KINDS: { kind: EndpointKind; key: string; label: string; poe: boolean }[] = [
  { kind: 'desktop', key: 'endpoints.desktop', label: 'Desktops', poe: false },
  { kind: 'laptop', key: 'endpoints.laptop', label: 'Wired laptops', poe: false },
  { kind: 'printer', key: 'endpoints.printer', label: 'Printers', poe: false },
  { kind: 'ip-camera', key: 'endpoints.ip-camera', label: 'IP cameras', poe: true },
  { kind: 'voip-phone', key: 'endpoints.voip-phone', label: 'VoIP phones', poe: true },
  { kind: 'other', key: 'endpoints.other', label: 'Other wired devices', poe: false },
];

export function floorAreaM2(f: Floor, rooms: Room[]): { m2: number | null; basis: string } {
  if (!f.pxPerM) return { m2: null, basis: 'floor scale not calibrated' };
  const rs = rooms.filter((r) => r.floorId === f.id);
  if (rs.length) return { m2: round(rs.reduce((s, r) => s + px2m2(r.geometry.w * r.geometry.h, f.pxPerM!), 0), 0), basis: `sum of ${rs.length} drawn room(s)` };
  const b = floorBounds(f);
  return { m2: round(px2m2(b.w * b.h, f.pxPerM), 0), basis: 'entire floor-plan image (no rooms drawn; includes any margins)' };
}

export function generatePlan(inp: PlanInput): PlanOutput {
  const { project, catalog, rooms, surveys } = inp;
  const s = project.settings;
  const products: ProductMap = toProductMap(catalog);
  const floors = [...inp.floors].sort((a, b) => a.level - b.level);
  const report: PlanReport = { calculations: [], assumptions: [], missing: [], conflicts: [], notes: [] };
  const out: PlanOutput = { devices: [], connections: [], racks: [], networks: [], report };
  if (!floors.length) { report.missing.push('No floors defined: add a floor (and upload its plan) before generating a design.'); return out; }

  const reqs = inp.requirements.filter(r=>{
    if (!r.floorId || floors.some(f=>f.id===r.floorId)) return true;
    report.missing.push(`${r.key} excluded until missing floor ${r.floorId} is resolved.`);
    return false;
  });

  // ---- naming
  const counters: Record<string, number> = {};
  for (const d of inp.keptDevices) {
    const m = d.name.match(/^([A-Za-z-]+)-(\d+)$/);
    if (m) counters[m[1]] = Math.max(counters[m[1]] ?? 0, Number(m[2]));
  }
  const nextName = (prefix: string) => { counters[prefix] = (counters[prefix] ?? 0) + 1; return `${prefix}-${String(counters[prefix]).padStart(2, '0')}`; };

  const mk = (p: Partial<Device> & Pick<Device, 'name' | 'type'>): Device => ({
    id: uid(), projectId: project.id, productId: null, manufacturer: '', model: '', sku: '', quantity: 1, quantitySource: 'calculated', floorId: null, x: 0, y: 0,
    status: 'proposed', origin: 'generated', poePowered: false, powerDrawW: null, networkIds: [], notes: '', ...p,
  });
  const withProduct = (d: Device, prod: Product | null, note: string): Device => {
    if (!prod) return { ...d, notes: d.notes ? d.notes : note };
    return { ...d, productId: prod.id, manufacturer: prod.manufacturer, model: prod.model, sku: prod.sku };
  };

  // ---- catalog criteria shared by user preferences
  const choose = (c: Criteria) => {
    const options = catalog.filter(p => p.category === c.category);
    const demoOnly = options.every(p => p.verification === 'demo');
    const projectRules = projectCriteria(c.category, reqs, s, false);
    if (c.category === 'access-point' && c.minClients) projectRules.minClients = c.minClients;
    const criteria = { ...c, priorities: { ...c.priorities, ...projectRules.priorities } };
    if (demoOnly) delete criteria.minClients;
    for (const [key, value] of Object.entries(projectRules)) {
      if (value == null || key === 'priorities') continue;
      // Demo planning remains illustrative when there is no commercial catalog for this category.
      if (demoOnly && !['manufacturers','excludeManufacturers','currency','maxPrice'].includes(key)) continue;
      const old = c[key as keyof Criteria];
      Object.assign(criteria, { [key]: typeof old === 'number' && typeof value === 'number' && key.startsWith('min') ? Math.max(old, value) : value });
      if (['wifiStandard','minUplinks','minUplinkSpeedMbps','rackMountable'].includes(key))
        criteria.priorities[key as keyof Criteria] = 'mandatory';
    }
    return recommend(options, criteria, demoOnly);
  };

  // ---- endpoint demand
  const nF = floors.length;
  const floorIdx = new Map(floors.map((f, i) => [f.id, i]));
  const perFloor = (key: string): { counts: number[]; total: number; kind: Requirement['quantityKind'] } | null => {
    const rs = reqs.filter((r) => r.key === key && r.status === 'accepted' && typeof r.value === 'number');
    if (!rs.length) return null;
    const counts = new Array(nF).fill(0);
    let globalTotal = 0;
    for (const r of rs) {
      if (r.floorId && floorIdx.has(r.floorId)) counts[floorIdx.get(r.floorId)!] += r.value as number;
      else globalTotal += r.value as number;
    }
    if (globalTotal) distribute(globalTotal, nF).forEach((n, i) => (counts[i] += n));
    const total = counts.reduce((a, b) => a + b, 0);
    return { counts, total, kind: rs[rs.length - 1].quantityKind };
  };
  const anyUnscopedMulti = nF > 1;

  // ---- wi-fi demand
  const wifiWanted = reqBool(reqs, 'tech.wifi-coverage') === true || (reqNumber(reqs, 'endpoints.wireless-clients')?.value ?? 0) > 0 || (reqNumber(reqs, 'equipment.access-point')?.value ?? 0) > 0;
  let wirelessClients = reqNumber(reqs, 'endpoints.wireless-clients')?.value ?? null;
  if (wirelessClients == null) {
    const users = reqNumber(reqs, 'users.total')?.value;
    if (users != null) { wirelessClients = users; report.assumptions.push(`Concurrent wireless clients not specified: assumed ${users} (1 per user, from total users). Replace with a measured/estimated value.`); }
    else if (wifiWanted) report.missing.push('Concurrent wireless client count (or total users) is not specified: AP capacity cannot be calculated, only coverage-based count.');
  }

  // ---- equipment rooms
  const eqRoom = (f: Floor) => rooms.find((r) => r.floorId === f.id && (r.roomType === 'equipment' || r.roomType === 'server-room'));
  const centreOf = (f: Floor, roomTypes?: string[]) => {
    const rs = rooms.filter((r) => r.floorId === f.id && (!roomTypes || roomTypes.includes(r.roomType)));
    if (rs.length) return centroid(rs.map((r) => ({ x: r.geometry.x + r.geometry.w / 2, y: r.geometry.y + r.geometry.h / 2 })));
    const b = floorBounds(f);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };
  const eqPoint = (f: Floor) => {
    const r = eqRoom(f);
    if (r) return { x: r.geometry.x + r.geometry.w / 2, y: r.geometry.y + r.geometry.h / 2 };
    return null;
  };
  const mainFloor = floors.find((f) => eqRoom(f)) ?? floors[0];
  if (!floors.some((f) => eqRoom(f))) report.missing.push('No equipment/server room is marked on any floor. Core equipment was placed at the centre of the lowest floor — mark an equipment room and regenerate.');
  const occupied = new Set<string>();
  const place = (f: Floor, idx: number, base?: { x: number; y: number } | null) => {
    const b = base ?? centreOf(f);
    // Different equipment groups can request the same slot in a room.
    for (;; idx++) {
      const x = round(b.x + (idx % 4) * 34 - 51, 0);
      const y = round(b.y + Math.floor(idx / 4) * 34 - 17, 0);
      const key = `${f.id}:${x}:${y}`;
      if (occupied.has(key)) continue;
      occupied.add(key);
      return { x, y };
    }
  };

  // ---- access-point counts per floor
  const apFixed = reqNumber(reqs, 'equipment.access-point');
  const surveyedFloors = new Set(surveys.filter((sv) => !sv.synthetic && sv.measurements.length > 0 && floors.some(f => matchesFloor(sv, f))).map((sv) => sv.floorId));
  const clientsPerFloor = wirelessClients != null ? distribute(wirelessClients, nF) : null;
  if (wirelessClients != null && nF > 1) report.assumptions.push('Wireless clients are split evenly across floors (no per-floor figure given).');
  const apCalc = floors.map((f, i) => {
    const area = floorAreaM2(f, rooms);
    const byArea = area.m2 != null ? Math.ceil(area.m2 / s.apCoverageAreaM2) : null;
    const byCap = clientsPerFloor ? Math.ceil(clientsPerFloor[i] / s.clientsPerAp) : null;
    if (wifiWanted && area.m2 == null) report.missing.push(`${f.name}: scale not calibrated, so coverage-based AP count is unknown (capacity-based count only).`);
    if (wifiWanted && byArea == null && byCap == null) {
      report.missing.push(`${f.name}: AP quantity unknown without floor area or client demand. Enter a quantity or supply these inputs.`);
      return 0;
    }
    const n = wifiWanted ? Math.max(byArea ?? 0, byCap ?? 0, 1) : 0;
    if (wifiWanted) report.calculations.push({
      label: `APs — ${f.name}`, value: String(n), kind: 'calculated',
      detail: `coverage: ${area.m2 != null ? `${area.m2} m² (${area.basis}) ÷ ${s.apCoverageAreaM2} m²/AP (assumed) = ${byArea}` : 'unknown'}; capacity: ${byCap != null ? `${clientsPerFloor![i]} clients ÷ ${s.clientsPerAp} clients/AP (assumed) = ${byCap}` : 'unknown'}; using the larger (min 1).`,
    });
    return n;
  });
  if (wifiWanted) report.assumptions.push(`AP coverage area ${s.apCoverageAreaM2} m² and ${s.clientsPerAp} clients/AP are planning assumptions (Settings), NOT measured values. Actual AP count must be confirmed by a physical survey.`);
  let apCounts = [...apCalc];
  const apCalcTotal = apCalc.reduce((a, b) => a + b, 0);
  if (apFixed) {
    if (apFixed.kind === 'fixed') {
      if (apCalcTotal > apFixed.value) report.conflicts.push(`Access points: technician fixed ${apFixed.value}, but the calculation indicates ${apCalcTotal}. The fixed quantity was used; coverage/capacity may be insufficient.`);
      const w = apCalc.map((n) => Math.max(n, 1));
      const sumW = w.reduce((a, b) => a + b, 0);
      apCounts = w.map((x) => Math.floor((x / sumW) * apFixed.value));
      let rem = apFixed.value - apCounts.reduce((a, b) => a + b, 0);
      for (let i = 0; rem > 0; i = (i + 1) % nF, rem--) apCounts[i]++;
      report.calculations.push({ label: 'Access points (total)', value: String(apFixed.value), kind: 'fixed', detail: 'Fixed by technician.' });
    } else {
      report.calculations.push({ label: 'Access points (technician estimate)', value: String(apFixed.value), kind: 'estimate', detail: `Technician estimate ${apFixed.value} vs calculated ${apCalcTotal}: ${apCalcTotal > apFixed.value ? 'calculated value used (higher).' : 'estimate used (not lower than calculated).'}` });
      if (apFixed.value > apCalcTotal) { const extra = apFixed.value - apCalcTotal; distribute(extra, nF).forEach((n, i) => (apCounts[i] += n)); }
    }
  }

  // ---- build devices per floor
  const peakClients = clientsPerFloor && Math.max(...clientsPerFloor.map((n, i) => Math.ceil(n / Math.max(1, apCounts[i]))));
  const apProd = choose({ category: 'access-point', minClients: peakClients || undefined, priorities: { wifiStandard: 'preferred', poe: 'off' }, wifiStandard: 'Wi-Fi 5' });
  const apProduct = apProd.picks.overall.match?.product ?? null;
  if (wifiWanted && !apProduct) report.missing.push('No access-point product in the catalog meets the requirements; APs were added without a model.');

  const accessSwitches: { dev: Device; floor: Floor; poeFree: number; plainFree: number }[] = [];
  const apDevs: Device[] = [];
  const epGroups: { dev: Device; floor: Floor; poe: boolean; kind: EndpointKind }[] = [];
  const serverGroups: Device[] = [];

  floors.forEach((f, i) => {
    const hasSurvey = surveyedFloors.has(f.id);
    const n = apCounts[i];
    if (n && hasSurvey) {
      report.notes.push(`${f.name}: a structured Wi-Fi survey exists. Grid AP placement was skipped; use Wi-Fi survey → Recommendations to place APs from measured coverage. ${n} AP(s) are still counted for port/PoE planning and placed at the floor centre as placeholders.`);
    }
    if (n) {
      const b = floorBounds(f);
      const rs = rooms.filter((r) => r.floorId === f.id);
      const box = rs.length ? (() => {
        const x0 = Math.min(...rs.map((r) => r.geometry.x)), y0 = Math.min(...rs.map((r) => r.geometry.y));
        const x1 = Math.max(...rs.map((r) => r.geometry.x + r.geometry.w)), y1 = Math.max(...rs.map((r) => r.geometry.y + r.geometry.h));
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      })() : { x: b.x + b.w * 0.1, y: b.y + b.h * 0.1, w: b.w * 0.8, h: b.h * 0.8 };
      const cols = Math.max(1, Math.ceil(Math.sqrt((n * box.w) / Math.max(1, box.h))));
      const rowsN = Math.ceil(n / cols);
      for (let k = 0; k < n; k++) {
        const c = k % cols, r = Math.floor(k / cols);
        const pos = hasSurvey ? centreOf(f) : { x: box.x + ((c + 0.5) / cols) * box.w, y: box.y + ((r + 0.5) / rowsN) * box.h };
        const d = withProduct(mk({
          name: nextName('AP'), type: 'access-point', floorId: f.id, x: round(pos.x + (hasSurvey ? k * 20 : 0), 0), y: round(pos.y, 0), poePowered: apProduct?.specs.poeRequires !== 'none',
          quantitySource: apFixed?.kind === 'fixed' ? 'fixed' : 'calculated', notes: hasSurvey ? 'Placeholder only. Review survey recommendations before positioning.' : 'PROPOSED position from a uniform grid — not a verified placement. Verify with a Wi-Fi survey.',
        }), apProduct, 'No catalog product selected');
        apDevs.push(d);
      }
    }
  });

  // endpoint groups
  for (const ek of ENDPOINT_KINDS) {
    const pf = perFloor(ek.key);
    if (!pf) continue;
    if (anyUnscopedMulti && !reqs.some((r) => r.key === ek.key && r.floorId)) report.assumptions.push(`${ek.label}: ${pf.total} split evenly across ${nF} floors (no per-floor figure).`);
    const camW = ek.kind === 'ip-camera' ? reqNumber(reqs, 'endpoint.ip-camera.poeW') : ek.kind === 'voip-phone' ? reqNumber(reqs, 'endpoint.voip-phone.poeW') : null;
    floors.forEach((f, i) => {
      const q = pf.counts[i];
      if (!q) return;
      const room = ek.kind === 'desktop' || ek.kind === 'laptop' ? centreOf(f, ['classroom', 'laboratory', 'office']) : centreOf(f);
      const pos = place(f, epGroups.filter((g) => g.floor.id === f.id).length + 4, room);
      const d = mk({
        name: nextName({ desktop: 'Desktops', laptop: 'Laptops', printer: 'Printers', 'ip-camera': 'Cameras', 'voip-phone': 'Phones', other: 'Other' }[ek.kind]),
        type: 'endpoint', endpointKind: ek.kind, quantity: q, quantitySource: pf.kind === 'fixed' ? 'fixed' : 'estimate', floorId: f.id, ...pos,
        poePowered: ek.poe, powerDrawW: camW?.value ?? null,
        notes: 'Endpoint group: one record representing several devices at a representative location. Cable lengths are therefore averages — place individual drops for precision.',
      });
      epGroups.push({ dev: d, floor: f, poe: ek.poe, kind: ek.kind });
    });
    if (ek.poe && !camW) report.missing.push(`PoE draw per ${ek.label.toLowerCase()} is unknown — PoE budget checks for these will be "unverified". Enter the datasheet value in Requirements.`);
  }
  const srv = perFloor('endpoints.server');
  if (srv && srv.total) {
    const d = mk({ name: nextName('Servers'), type: 'server', quantity: srv.total, quantitySource: srv.kind === 'fixed' ? 'fixed' : 'estimate', floorId: mainFloor.id, ...place(mainFloor, 8, eqPoint(mainFloor)), notes: 'Server group at the main equipment room (1 port per server assumed).' });
    serverGroups.push(d);
    report.assumptions.push('Servers are assumed to sit in the main equipment room with one network port each; redundancy/teaming is not modelled.');
  }

  // ---- access switches
  const spare = (reqNumber(reqs, 'tech.expansion-percent')?.value ?? s.expansionPercent) / 100;
  report.assumptions.push(`Spare port headroom of ${round(spare * 100, 0)}% is applied to access-switch sizing (${reqNumber(reqs, 'tech.expansion-percent') ? 'technician requirement' : 'project default'}).`);
  const drawOf = (d: Device) => poeDraw(d, products).watts;
  type FloorLoad = { f: Floor; poePorts: number; plainPorts: number; poeW: number; unknownPoe: number };
  const loads: FloorLoad[] = floors.map((f) => ({ f, poePorts: 0, plainPorts: 0, poeW: 0, unknownPoe: 0 }));
  const addLoad = (d: Device) => {
    const L = loads[floorIdx.get(d.floorId!)!];
    if (d.poePowered) {
      L.poePorts += d.quantity;
      const w = drawOf(d);
      if (w == null) L.unknownPoe += d.quantity; else L.poeW += w * d.quantity;
    } else L.plainPorts += d.quantity;
  };
  apDevs.forEach(addLoad);
  epGroups.forEach((g) => addLoad(g.dev));
  serverGroups.forEach(addLoad);

  const swFixed = reqNumber(reqs, 'equipment.switch');
  const swPlan = loads.map((L) => {
    const raw = L.poePorts + L.plainPorts;
    if (!raw) return { L, n: 0, prod: null as Product | null, perUnit: 0 };
    const needPoe = L.poePorts > 0;
    const rec = choose({ category: 'switch', managed: true, minUplinks: 1, rackMountable: true, poe: needPoe || undefined, unknownLoad: !!L.unknownPoe, minAccessPorts: 1,
      minPoeClass: needPoe && apProduct?.specs.poeRequires && apDevs.some(d => d.floorId === L.f.id) ? apProduct.specs.poeRequires : undefined, minPortSpeedMbps: 1000, priorities: { rackMountable: 'preferred', minUplinks: 'mandatory' } });
    const need = Math.ceil(raw * (1 + spare));
    // choose the candidate needing the fewest units, then the fewest idle ports
    const cands = rec.qualified.map((m) => {
      const ap = m.product.specs.portGroups!.filter(g => g.role === 'access' && g.media === 'copper' && g.speedMbps >= 1000).reduce((a, g) => a + g.count, 0);
      const poeP = m.product.specs.portGroups!.filter((g) => g.role === 'access' && g.poe !== 'none').reduce((a, g) => a + g.count, 0);
      const bud = m.product.specs.poeBudgetW;
      const nPorts = Math.ceil(need / ap);
      const nPoe = needPoe ? Math.ceil((L.poePorts * (1 + spare)) / Math.max(1, poeP)) : 0;
      const nW = needPoe && bud && L.poeW ? Math.ceil(L.poeW / bud) : 0;
      const n = Math.max(nPorts, nPoe, nW, 1);
      return { m, n, idle: n * ap - need, ap };
    }).filter(candidate => candidate.ap > 0).sort((a, b) => a.n - b.n || a.idle - b.idle || b.m.score - a.m.score);
    const best = cands[0];
    report.calculations.push({
      label: `Access switches — ${L.f.name}`, value: best ? String(best.n) : '?', kind: 'calculated',
      detail: `${raw} ports needed (${L.poePorts} PoE + ${L.plainPorts} plain) + ${round(spare * 100, 0)}% spare = ${need}. ${best ? `Model "${best.m.product.model}": ${best.ap} access ports each${needPoe ? `, PoE ports/budget considered (known PoE load ${round(L.poeW, 0)} W${L.unknownPoe ? `, ${L.unknownPoe} port(s) with UNKNOWN draw` : ''})` : ''}.` : 'No catalog switch satisfies the mandatory requirements — quantity cannot be computed.'}`,
    });
    if (!best) report.missing.push(`${L.f.name}: no catalog switch meets requirements (managed${needPoe ? ', PoE' : ''}, ≥1 uplink). Add a suitable product to the catalog.`);
    return { L, n: best?.n ?? Math.max(1, Math.ceil(need / 24)), prod: best?.m.product ?? null, perUnit: best?.ap ?? 24 };
  });
  let swCounts = swPlan.map((p) => p.n);
  const swCalcTotal = swCounts.reduce((a, b) => a + b, 0);
  if (swFixed && swCalcTotal) {
    if (swFixed.kind === 'fixed') {
      if (swCalcTotal > swFixed.value) report.conflicts.push(`Switches: technician fixed ${swFixed.value}, but port/PoE demand needs ${swCalcTotal}. The fixed quantity was used; expect port or PoE shortages in validation.`);
      else if (swCalcTotal < swFixed.value) report.notes.push(`Switches: fixed ${swFixed.value} exceeds the ${swCalcTotal} required; extra units added on the main floor.`);
      const w = swCounts.map((n) => n);
      const sumW = w.reduce((a, b) => a + b, 0) || 1;
      swCounts = w.map((x) => Math.floor((x / sumW) * swFixed.value));
      let rem = swFixed.value - swCounts.reduce((a, b) => a + b, 0);
      const order = [...w.keys()].sort((a, b) => w[b] - w[a]);
      for (let i = 0; rem > 0; i = (i + 1) % order.length, rem--) swCounts[order[i]]++;
      report.calculations.push({ label: 'Access switches (total)', value: String(swFixed.value), kind: 'fixed', detail: 'Fixed by technician.' });
    } else {
      report.calculations.push({ label: 'Switches (technician estimate)', value: String(swFixed.value), kind: 'estimate', detail: `Estimate ${swFixed.value} vs calculated ${swCalcTotal}: ${swCalcTotal > swFixed.value ? 'calculated value used.' : 'estimate used.'}` });
      if (swFixed.value > swCalcTotal) swCounts[floors.indexOf(mainFloor)] += swFixed.value - swCalcTotal;
    }
  }
  const coreSwNeeded = swCounts.reduce((a, b) => a + b, 0) >= 2;
  // core switch (named first so it is Switch-01)
  let coreDev: Device | null = null;
  const nAccess = swCounts.reduce((a, b) => a + b, 0);
  const wanHops = 2; // router + firewall uplinks
  if (coreSwNeeded) {
    const rec = choose({ category: 'switch', managed: true, layer3: true, minPorts: nAccess + wanHops, rackMountable: true, minUplinks: 2, minUplinkSpeedMbps: 10000, priorities: { layer3: 'preferred', rackMountable: 'preferred', minUplinks: 'preferred', minUplinkSpeedMbps: 'preferred' } });
    const prod = rec.picks.overall.match?.product ?? null;
    if (!prod) report.missing.push('No catalog switch qualifies as the core switch (managed, enough ports). Core switch added without a model.');
    coreDev = withProduct(mk({ name: nextName('Switch'), type: 'switch', role: 'core', floorId: mainFloor.id, ...place(mainFloor, 1, eqPoint(mainFloor)), notes: 'Core/aggregation switch. Layer-3 capability is preferred, not guaranteed — see product specs.' }), prod, 'No catalog product selected');
    report.calculations.push({ label: 'Core switch', value: '1', kind: 'calculated', detail: `Added because ${nAccess} access switches need aggregation (≥ ${nAccess + wanHops} ports). Single core: no redundancy modelled.` });
  }
  floors.forEach((f, i) => {
    const plan = swPlan[i];
    for (let k = 0; k < swCounts[i]; k++) {
      const base = eqPoint(f);
      if (!base && k === 0) report.missing.push(`${f.name}: no equipment room marked — access switch placed at floor centre.`);
      const d = withProduct(mk({
        name: nextName('Switch'), type: 'switch', role: 'access', floorId: f.id, ...place(f, k + 2, base),
        notes: 'Access switch. Position is a proposal; confirm the telecom room / riser location.',
      }), plan.prod, 'No catalog product selected');
      const ports = portsOf(d, products).filter((p) => p.role === 'access' || p.role === 'lan');
      accessSwitches.push({ dev: d, floor: f, poeFree: ports.filter((p) => p.poe !== 'none').length || (plan.prod ? 0 : Infinity), plainFree: ports.filter((p) => p.poe === 'none').length || (plan.prod ? 0 : Infinity) });
    }
  });
  if (swFixed && !swCalcTotal) report.notes.push('Fixed switch quantity given but no wired demand was found; switches not generated.');

  // ---- WAN devices
  const bw = reqNumber(reqs, 'tech.internet-mbps');
  if (!bw) report.missing.push('Internet bandwidth not specified: router/firewall throughput could not be matched to demand.');
  const routerFixed = reqNumber(reqs, 'equipment.router');
  const fwFixed = reqNumber(reqs, 'equipment.firewall');
  const wantRouter = routerFixed ? routerFixed.value > 0 : true;
  const wantFw = fwFixed ? fwFixed.value > 0 : true;
  const inet = mk({ name: 'Internet', type: 'internet', floorId: null, notes: 'ISP / WAN. Provider, demarcation point and handoff type are not known.' });
  let router: Device | null = null, fw: Device | null = null;
  if (wantRouter) {
    const rec = choose({ category: 'router', minWanPorts: 1, minThroughputMbps: bw?.value, rackMountable: true, priorities: { rackMountable: 'preferred', minThroughputMbps: bw ? 'mandatory' : 'off' } });
    router = withProduct(mk({ name: nextName('Router'), type: 'router', role: 'edge', floorId: mainFloor.id, ...place(mainFloor, 2, eqPoint(mainFloor)) }), rec.picks.overall.match?.product ?? null, 'No catalog product selected');
    if (!rec.picks.overall.match) report.missing.push('No catalog router meets requirements' + (bw ? ` (throughput ≥ ${bw.value} Mbps)` : '') + '.');
  }
  if (wantFw) {
    const rec = choose({ category: 'firewall', minThroughputMbps: bw?.value, rackMountable: true, minWanPorts: 1, priorities: { rackMountable: 'preferred', minThroughputMbps: bw ? 'mandatory' : 'off' } });
    fw = withProduct(mk({ name: nextName('Firewall'), type: 'firewall', role: 'edge', floorId: mainFloor.id, ...place(mainFloor, 3, eqPoint(mainFloor)) }), rec.picks.overall.match?.product ?? null, 'No catalog product selected');
    if (!rec.picks.overall.match) report.missing.push('No catalog firewall meets requirements' + (bw ? ` (throughput ≥ ${bw.value} Mbps)` : '') + '.');
  }
  if (routerFixed?.kind === 'fixed' && routerFixed.value > 1) report.conflicts.push(`Routers: ${routerFixed.value} fixed, but only 1 was generated (HA/multi-WAN designs are not generated automatically). Add the remainder manually.`);
  if (fwFixed?.kind === 'fixed' && fwFixed.value > 1) report.conflicts.push(`Firewalls: ${fwFixed.value} fixed, but only 1 was generated (HA pairs are not generated automatically). Add the remainder manually.`);
  const redund = reqText(reqs, 'tech.redundancy');
  if (redund) report.notes.push(`Redundancy requirement recorded ("${redund}") but redundancy is NOT designed automatically; validation flags it as unverified.`);

  // ---- connections
  const conns: Connection[] = [];
  const link = (a: Device, b: Device, purpose: Connection['purpose'], count = 1, extra: Partial<Connection> = {}) =>
    conns.push({ id: uid(), projectId: project.id, aDeviceId: a.id, bDeviceId: b.id, count, aPorts: [], bPorts: [], cableType: null, cableTypeSource: 'suggested', cableRationale: '', mediaPref: null, lengthOverrideM: null, purpose, status: 'planned', notes: '', ...extra });
  const chain = [router, fw].filter(Boolean) as Device[];
  let prev: Device = inet;
  for (const d of chain) { link(prev, d, prev === inet ? 'wan' : 'uplink'); prev = d; }
  const distTop = coreDev ?? accessSwitches[0]?.dev ?? null;
  if (distTop) link(prev, distTop, 'uplink');
  if (coreDev) for (const a of accessSwitches) link(coreDev, a.dev, a.floor.id === coreDev.floorId ? 'uplink' : 'inter-floor');

  const switchesOn = (f: Floor) => accessSwitches.filter((a) => a.floor.id === f.id);
  const attach = (dev: Device, poe: boolean, purpose: Connection['purpose'] = 'access') => {
    let left = dev.quantity;
    const f = floors.find((x) => x.id === dev.floorId)!;
    const pool = [...switchesOn(f), ...accessSwitches.filter((a) => a.floor.id !== f.id).sort((a, b) => Math.abs(a.floor.level - f.level) - Math.abs(b.floor.level - f.level))];
    for (const sw of pool) {
      if (!left) break;
      let take = 0;
      if (poe) { take = Math.min(left, sw.poeFree); sw.poeFree -= take; }
      else {
        const plain = Math.min(left, sw.plainFree); sw.plainFree -= plain;
        const spill = Math.min(left - plain, sw.poeFree); sw.poeFree -= spill; // plain devices may use PoE ports when plain ports run out
        take = plain + spill;
      }
      if (take) { link(sw.dev, dev, sw.floor.id === f.id ? purpose : 'inter-floor', take); left -= take; }
    }
    if (left) report.conflicts.push(`${dev.name}: ${left} of ${dev.quantity} port(s) could not be attached — not enough${poe ? ' PoE' : ''} access ports on the generated switches.`);
  };
  // servers & PoE devices first so they get the right ports
  for (const sv of serverGroups) attach(sv, false, 'server');
  for (const ap of apDevs) attach(ap, true);
  for (const g of epGroups.filter((x) => x.poe)) attach(g.dev, true);
  for (const g of epGroups.filter((x) => !x.poe)) attach(g.dev, false);
  if (!distTop && (apDevs.length || epGroups.length)) report.missing.push('No switch could be generated, so endpoints are not connected.');

  // ---- devices assembly
  const swDevs = accessSwitches.map((a) => a.dev);
  const gear = [inet, ...(router ? [router] : []), ...(fw ? [fw] : []), ...(coreDev ? [coreDev] : []), ...swDevs];
  let devices: Device[] = [...gear, ...apDevs, ...epGroups.map((g) => g.dev), ...serverGroups];

  // ---- networks (VLAN plan: planning convention, not a requirement)
  const nets: LogicalNetwork[] = [];
  const seg = reqBool(reqs, 'tech.segmentation');
  const sizing = (hosts: number | null): { cidr: number; note: string } => {
    if (hosts == null) return { cidr: 24, note: 'Host count unknown: /24 used as a placeholder.' };
    const need = Math.ceil(hosts * 1.25) + 3;
    const bits = Math.ceil(Math.log2(need + 2));
    return { cidr: Math.min(29, Math.max(16, 32 - bits)), note: `Sized for ${hosts} hosts + 25% growth (+ gateway, network, broadcast).` };
  };
  const nets_def: { name: string; vlan: number; purpose: string; hosts: number | null; when: boolean; kinds: (d: Device) => boolean }[] = [
    { name: 'Management', vlan: 99, purpose: 'Switch/router/firewall/AP management', hosts: swDevs.length + apDevs.length + (router ? 1 : 0) + (fw ? 1 : 0) + 1, when: true, kinds: (d) => ['switch', 'router', 'firewall', 'access-point'].includes(d.type) },
    { name: 'Staff / Users', vlan: 10, purpose: 'Wired staff/student computers', hosts: epGroups.filter((g) => g.kind === 'desktop' || g.kind === 'laptop').reduce((a, g) => a + g.dev.quantity, 0), when: epGroups.some((g) => g.kind === 'desktop' || g.kind === 'laptop'), kinds: (d) => d.endpointKind === 'desktop' || d.endpointKind === 'laptop' },
    { name: 'Guest Wi-Fi', vlan: 20, purpose: 'Guest wireless access, internet only', hosts: wirelessClients, when: wifiWanted && reqBool(reqs, 'tech.guest-network') === true, kinds: (d) => d.type === 'access-point' },
    { name: 'CCTV', vlan: 30, purpose: 'IP cameras', hosts: epGroups.filter((g) => g.kind === 'ip-camera').reduce((a, g) => a + g.dev.quantity, 0), when: epGroups.some((g) => g.kind === 'ip-camera'), kinds: (d) => d.endpointKind === 'ip-camera' },
    { name: 'Voice', vlan: 40, purpose: 'VoIP phones', hosts: epGroups.filter((g) => g.kind === 'voip-phone').reduce((a, g) => a + g.dev.quantity, 0), when: epGroups.some((g) => g.kind === 'voip-phone'), kinds: (d) => d.endpointKind === 'voip-phone' },
    { name: 'Servers', vlan: 50, purpose: 'Servers', hosts: serverGroups.reduce((a, d) => a + d.quantity, 0), when: serverGroups.length > 0, kinds: (d) => d.type === 'server' },
    { name: 'Printers', vlan: 60, purpose: 'Network printers', hosts: epGroups.filter((g) => g.kind === 'printer').reduce((a, g) => a + g.dev.quantity, 0), when: epGroups.some((g) => g.kind === 'printer'), kinds: (d) => d.endpointKind === 'printer' },
  ];
  if (seg === false) {
    const hosts = devices.filter((d) => d.type === 'endpoint' || d.type === 'server').reduce((a, d) => a + d.quantity, 0) + (wirelessClients ?? 0);
    const z = sizing(hosts || null);
    const n: LogicalNetwork = { id: uid(), projectId: project.id, name: 'LAN (flat)', vlanId: null, subnet: `10.0.0.0/${z.cidr}`, gateway: '10.0.0.1', purpose: 'Single flat network (segmentation not requested)', assumption: `${z.note} Addressing is a planning placeholder.`, origin: 'generated' };
    nets.push(n);
    devices = devices.map((d) => (d.type === 'internet' ? d : { ...d, networkIds: [n.id] }));
  } else {
    for (const nd of nets_def.filter((x) => x.when)) {
      const z = sizing(nd.hosts);
      const n: LogicalNetwork = {
        id: uid(), projectId: project.id, name: nd.name, vlanId: nd.vlan, subnet: `10.${nd.vlan}.0.0/${z.cidr}`, gateway: `10.${nd.vlan}.0.1`, purpose: nd.purpose,
        assumption: `VLAN ${nd.vlan} and 10.${nd.vlan}.0.0 addressing are planning conventions, not requirements — align with the organisation's IP plan. ${z.note}`, origin: 'generated',
      };
      nets.push(n);
      devices = devices.map((d) => (nd.kinds(d) ? { ...d, networkIds: [...d.networkIds, n.id] } : d));
    }
    if (seg == null) report.assumptions.push('Network segmentation was not specified; a default VLAN split by device purpose was proposed. Review in Logical design.');
  }

  // ---- racks
  const rackFixed = reqNumber(reqs, 'equipment.rack');
  const racks: Rack[] = [];
  const gearByFloor = new Map<string, Device[]>();
  for (const d of devices.filter((x) => ['switch', 'router', 'firewall'].includes(x.type))) gearByFloor.set(d.floorId!, [...(gearByFloor.get(d.floorId!) ?? []), d]);
  const rackFloors = [...gearByFloor.keys()].sort((a, b) => gearByFloor.get(b)!.length - gearByFloor.get(a)!.length);
  const ppProd = choose({ category: 'patch-panel', rackMountable: true, priorities: {} }).picks.overall.match?.product ?? null;
  const patchDevs: Device[] = [];
  let rackTargets = rackFloors;
  if (rackFixed?.kind === 'fixed') {
    if (rackFixed.value < rackFloors.length) report.conflicts.push(`Racks: ${rackFixed.value} fixed, but ${rackFloors.length} floors contain network equipment. Equipment on the remaining floors has no rack.`);
    rackTargets = [...rackFloors.slice(0, rackFixed.value)];
    while (rackTargets.length < rackFixed.value) rackTargets.push(mainFloor.id);
  }
  rackTargets.forEach((fid, idx) => {
    const f = floors.find((x) => x.id === fid)!;
    const inFloor = gearByFloor.get(fid) ?? [];
    const sameFloorRacks = rackTargets.filter((x) => x === fid).length;
    const share = rackTargets.slice(0, idx).filter((x) => x === fid).length;
    const mine = inFloor.filter((_d, i) => i % sameFloorRacks === share);
    // patch panels for horizontal drops on this rack's access switches
    const drops = mine.filter((d) => d.type === 'switch' && d.role === 'access').reduce((a, d) => {
      const used = conns.filter((c) => c.aDeviceId === d.id && c.purpose !== 'uplink' && c.purpose !== 'inter-floor').reduce((n, c) => n + c.count, 0);
      return a + used;
    }, 0);
    const ppPorts = ppProd?.specs.patchPorts ?? 24;
    const nPP = ppProd ? Math.ceil(drops / ppPorts) : 0;
    const pps: Device[] = [];
    for (let k = 0; k < nPP; k++) pps.push(withProduct(mk({ name: nextName('PatchPanel'), type: 'patch-panel', floorId: f.id, ...place(f, 10 + k, eqPoint(f)), notes: 'Passive termination for horizontal cabling.' }), ppProd, ''));
    if (!ppProd && drops) report.notes.push('No patch-panel product in catalog: patch panels were not generated.');
    patchDevs.push(...pps);
    const units = [...mine, ...pps].reduce((a, d) => a + (rackHeight(d, products).u ?? 0), 0);
    const needU = Math.ceil(units * (1 + spare));
    const rrec = choose({ category: 'rack', minTotalU: Math.max(needU, 1), priorities: { minTotalU: 'mandatory' } });
    const rprod = [...rrec.qualified].sort((a, b) => (a.product.specs.totalU ?? 99) - (b.product.specs.totalU ?? 99))[0]?.product ?? null;
    const totalU = rprod?.specs.totalU ?? s.defaultRackU;
    const rk: Rack = {
      id: uid(), projectId: project.id, name: `Rack-${String(idx + 1).padStart(2, '0')}`, productId: rprod?.id ?? null, totalU, widthMm: rprod?.specs.widthMm ?? 0, depthMm: rprod?.specs.depthMm ?? 0,
      floorId: f.id, ...place(f, 12, eqPoint(f)), items: [], origin: 'generated',
    };
    const res = autoPlaceRack(rk, [...mine, ...pps], products);
    for (const sk of res.skipped) report.missing.push(`${rk.name}: ${sk.device.name} not placed in rack (${sk.reason}).`);
    racks.push(res.rack);
    report.calculations.push({ label: `${rk.name} (${f.name})`, value: `${totalU}U`, kind: 'calculated', detail: `${units}U of known equipment + ${round(spare * 100, 0)}% headroom = ${needU}U; ${rprod ? 'smallest qualifying catalog rack' : `no catalog rack — default ${s.defaultRackU}U assumed`}.` });
  });
  devices = [...devices, ...patchDevs];

  // ---- ports, cabling
  const alloc = allocatePorts(devices, conns, products);
  for (const iss of alloc.issues) report.conflicts.push(iss.message);
  const finalConns = applyCableSuggestions(alloc.connections, devices, floors, inp.annotations, products, s, {rooms,racks});

  report.assumptions.push('Equipment positions are proposals (grid / room centres). Move them to real installation points; cable length estimates depend on it.');
  report.assumptions.push('Generated designs are NOT validated engineering approval. A physical Wi-Fi survey and site verification are required.');
  // Retain IDs and technician edits only for unambiguous matching networks.
  const previous = inp.previousNetworks ?? [];
  const networks = previous.filter(n => n.origin === 'technician');
  for (const n of nets) {
    const matches = previous.filter(old => old.vlanId === n.vlanId && old.subnet === n.subnet && old.purpose === n.purpose);
    if (matches.length !== 1) {
      networks.push(n);
      continue;
    }
    const old = matches[0];
    for (const device of devices) device.networkIds = device.networkIds.map(id => id === n.id ? old.id : id);
    if (old.origin === 'generated') networks.push({ ...n, id: old.id });
  }
  return { devices, connections: finalConns, racks, networks, report };
}
