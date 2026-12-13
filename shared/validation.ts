import type { Annotation, Connection, Device, Floor, LogicalNetwork, Product, ProjectSettings, Rack, Requirement, Room, Survey, ValidationResult, ValidationStatus } from './types.ts';
import { pointInPolygon, pointInRect, round } from './geometry.ts';
import { poeReports, portSummary, portsOf, productOf, toProductMap, usedPorts } from './ports.ts';
import { CABLE_LABEL, cableSupports, costReport, estimateLength, linkSpeedMbps } from './cabling.ts';
import { evaluate } from './matching.ts';
import { projectCriteria } from './project-criteria.ts';
import { verifiedSpecs, captureEvidence, reviewDate, statusOf } from './evidence.ts';
import { specsOf, poeDraw } from './ports.ts';
import { rackHeight, rackSummary } from './racks.ts';
import { REQUIREMENT_DEFS, reqBool, reqNumber, reqText } from './requirements.ts';
import { analyzeSurvey, matchesFloor } from './wifi.ts';
import { assignedHosts, checkNetworks } from './net.ts';

export interface ValidationInput {
  projectId?: string;
  settings: ProjectSettings;
  budget: number | null;
  floors: Floor[];
  rooms: Room[];
  annotations: Annotation[];
  devices: Device[];
  connections: Connection[];
  racks: Rack[];
  networks?: LogicalNetwork[];
  requirements: Requirement[];
  surveys: Survey[];
  catalog: Product[];
}

export function validate(inp: ValidationInput): ValidationResult[] {
  const { settings: s, floors, rooms, annotations, devices, connections, racks, surveys } = inp;
  const products = toProductMap(inp.catalog);
  const out: ValidationResult[] = [];
  const add = (rule: string, category: ValidationResult['category'], status: ValidationStatus, title: string, description: string, affected: ValidationResult['affected'] = [], recommendation = '') =>
    out.push({ id: `${rule}:${out.length}`, rule, category, status, title, description, affected, recommendation });
  const dev = (d: Device) => ({ kind: 'device' as const, id: d.id });
  const byId = new Map(devices.map((d) => [d.id, d]));
  const real = devices.filter((d) => d.type !== 'internet');
  const gear = devices.filter((d) => ['switch', 'router', 'firewall', 'access-point', 'server', 'controller', 'ups'].includes(d.type));

  const reqs = inp.requirements.filter(r=>{
    if (!r.floorId || floors.some(f=>f.id===r.floorId)) return true;
    if (r.status==='accepted') add('OV-SCOPE','overall','fail','Requirement references missing floor',
      r.key+' excluded until floor '+r.floorId+' is resolved.');
    return false;
  });
  if (!reqs.some(r => r.status === 'accepted'))
    add('OV-REQUIREMENTS', 'overall', 'unverified', 'No accepted requirements', 'The design cannot be checked against project demand until requirements are accepted.');
  if (!devices.length) {
    add('OV-EMPTY', 'overall', 'unverified', 'No design yet', 'There are no devices in the design. Generate a design from Requirements or add devices in Physical design.', [], 'Use "Generate design" or place devices manually.');
  }

  // ---------- hardware ----------
  const noProduct = gear.filter((d) => !d.productId && !d.customSpecs && d.status !== 'existing');
  if (noProduct.length) add('HW-PRODUCT', 'hardware', 'unverified', 'Devices without a selected product', `${noProduct.length} device(s) have no catalog product, so ports, PoE and rack data are unknown: ${noProduct.map((d) => d.name).join(', ')}.`, noProduct.map(dev), 'Select a product in the inspector (Hardware tab lists matching products).');
  const noPorts = gear.filter((d) => ['switch', 'router', 'firewall'].includes(d.type) && !portsOf(d, products).length && (d.productId || d.customSpecs));
  if (noPorts.length) add('HW-PORTS', 'hardware', 'unverified', 'Port layout not recorded', `${noPorts.map((d) => d.name).join(', ')}: the selected product has no port data.`, noPorts.map(dev), 'Complete the product record in the catalog.');
  const catMismatch = devices.filter((d) => { const p = productOf(d, products); return p && d.type !== 'endpoint' && p.category !== d.type && !(d.type === 'server' && p.category === 'server'); });
  if (catMismatch.length) add('HW-CATEGORY', 'hardware', 'fail', 'Product category does not match device type', catMismatch.map((d) => `${d.name} is a ${d.type} but uses a "${productOf(d, products)!.category}" product`).join('; '), catMismatch.map(dev), 'Choose a product of the right category.');
  const demoUsed = devices.filter((d) => productOf(d, products)?.verification === 'demo');
  if (demoUsed.length) add('HW-DEMO', 'hardware', 'warning', 'Demonstration product profiles in use', `${demoUsed.length} device(s) use generic DEMO profiles (not real products, no verified specs/links/prices): ${[...new Set(demoUsed.map((d) => d.name))].join(', ')}.`, demoUsed.map(dev), 'Replace with real catalog products carrying official links and verified specifications.');
  const unverifiedProd = devices.filter(d => { const p = productOf(d, products); return p && statusOf(p) === 'unverified'; });
  if (unverifiedProd.length) add('HW-UNVERIFIED', 'hardware', 'unverified', 'Product data not verified', `${unverifiedProd.map((d) => d.name).join(', ')} use catalog entries not yet verified against manufacturer data.`, unverifiedProd.map(dev), 'Verify specifications on the official datasheet and mark the product as verified.');
  const currentHardware = (d: Device) => {
    const p = productOf(d, products);
    return !!p && verifiedSpecs(p) && reviewDate(p.lastVerified,365)==='dated' && !d.customSpecs;
  };
  const selected = new Set([...devices,...racks].map(x=>x.productId));
  for (const p of inp.catalog.filter(p=>selected.has(p.id) && p.verification!=='demo')) {
    const review = [
      p.verification==='verified' && reviewDate(p.lastVerified,365)!=='dated' && 'specifications',
      p.price && reviewDate(p.price.verifiedOn,30)!=='dated' && 'price',
      p.availability!=='unknown' && reviewDate(p.availabilityChecked,30)!=='dated' && 'stock',
    ].filter(Boolean);
    if (review.length) add('HW-REVIEW','hardware','warning',p.model+' · review evidence',review.join(', ')+'. Check the original source before relying on these values.');
  }
  for (const d of gear) {
    const p = productOf(d, products);
    if (d.productId && !p) add('HW-MISSING', 'hardware', 'unverified', `${d.name}: catalog record missing`, 'Select an available product.', [dev(d)]);
    if (!p) continue;
    const spec = specsOf(d, products);
    if (d.type === 'switch' && (inp.networks?.some(n => n.vlanId != null) || reqBool(reqs, 'tech.segmentation')) && !spec.vlan)
      add('HW-VLAN', 'hardware', spec.vlan === false ? 'fail' : 'unverified', `${d.name}: VLAN support`, 'Confirm VLAN support before assigning tagged networks.', [dev(d)]);
    if (d.type === 'access-point' && spec.controllerRequired) {
      const controllers = devices.filter(x => x.type === 'controller');
      const match = controllers.some(x => spec.controllerFamily && specsOf(x, products).controllerFamily === spec.controllerFamily);
      if (!match) add('HW-CONTROLLER', 'hardware', 'unverified', `${d.name}: controller required`, 'Confirm controller family, licensing and supported AP models.', [dev(d)]);
    }
    if (p.verification === 'demo') continue;
    const criteria = projectCriteria(p.category, reqs, s, false);
    const match = evaluate(p, criteria);
    if (!match.qualified) add('HW-CRITERIA', 'hardware', match.unconfirmed ? 'unverified' : 'fail',
      `${d.name}: product requirements`, match.results.filter(r => r.result !== 'pass').map(r => r.label + ': ' + r.actual).join(', '), [dev(d)], 'Review catalog evidence and project criteria.');
    if (spec.powerW == null && !d.poePowered)
      add('HW-POWER', 'power', 'unverified', `${d.name}: power demand unknown`, 'Record maximum input power before sizing the supply.', [dev(d)]);
  }
  for (const controller of devices.filter(d => d.type === 'controller')) {
    const { controllerFamily, maxAps } = specsOf(controller, products);
    if (!controllerFamily || !maxAps) continue;
    const managed = devices.filter(d => d.type === 'access-point' && specsOf(d, products).controllerFamily === controllerFamily);
    const units = managed.reduce((sum,d)=>sum+d.quantity,0);
    if (units > maxAps) add('HW-AP-LIMIT', 'hardware', 'warning', `${controller.name}: review AP allocation`,
      `${units} APs in this family, controller limit ${maxAps}. Verify allocation across controllers.`, [dev(controller)]);
  }
  for (const ups of devices.filter(d => d.type === 'ups')) {
    const limit = specsOf(ups, products).outputW;
    const cabinet = racks.find(r => r.items.some(i => i.deviceId === ups.id));
    const supplied = devices.filter(d => d.type !== 'ups' && d.type !== 'patch-panel' && !d.poePowered && cabinet?.items.some(i => i.deviceId === d.id));
    const known = supplied.reduce((sum, d) => sum + (specsOf(d, products).powerW ?? 0) * d.quantity, 0);
    add('PW-UPS', 'power', limit && known > limit ? 'warning' : 'unverified', `${ups.name}: UPS load review`,
      `Known rack equipment input ratings total ${known} W. UPS output ${limit ?? 'unknown'} W. Confirm actual feed assignments, PoE loads, power factor and runtime.`, [dev(ups)]);
  }
  const fixedChecks: [string, string, (d: Device) => boolean][] = [
    ['equipment.switch', 'switches', (d) => d.type === 'switch' && d.role !== 'core'],
    ['equipment.access-point', 'access points', (d) => d.type === 'access-point'],
    ['equipment.router', 'routers', (d) => d.type === 'router'],
    ['equipment.firewall', 'firewalls', (d) => d.type === 'firewall'],
  ];
  for (const def of REQUIREMENT_DEFS.filter(d=>d.category==='endpoints' && d.quantity)) {
    const kind = def.key.slice('endpoints.'.length);
    fixedChecks.push([def.key,def.label,d=>kind==='server' ? d.type==='server' : d.type==='endpoint' && d.endpointKind===kind]);
  }
  for (const [key, label, f] of fixedChecks) {
    const r = reqNumber(reqs, key);
    if (r?.kind === 'fixed' && !reqs.some(q=>q.key===key && q.status==='accepted' && q.quantityKind!=='fixed')) {
      const n = devices.filter(f).reduce((a, d) => a + d.quantity, 0);
      if (n !== r.value) add('HW-QTY', 'hardware', 'warning', `Fixed ${label} quantity differs`, `Technician fixed ${r.value} ${label}; the design contains ${n}.`, [], 'Adjust the design or update the requirement. The tool will not silently override a fixed quantity.');
    }
  }
  const rr = reqNumber(reqs, 'equipment.rack');
  if (rr?.kind === 'fixed' && rr.value !== racks.length) add('HW-QTY', 'hardware', 'warning', 'Fixed rack quantity differs', `Technician fixed ${rr.value} rack(s); the design contains ${racks.length}.`, [], '');
  const reuse = reqText(reqs, 'pref.reuse');
  if (reuse) add('HW-REUSE', 'hardware', 'unverified', 'Reuse of existing hardware', `Requirement: reuse "${reuse}". Compatibility with the new design cannot be verified automatically.`, [], 'Add the existing devices (status "existing"/"reuse") with their real specifications and re-validate.');

  // ---------- connectivity ----------
  const inet = devices.find((d) => d.type === 'internet');
  if (devices.length && !inet) add('CN-WAN', 'connectivity', 'unverified', 'No Internet/WAN node', 'The topology has no Internet node, so reachability to the WAN cannot be checked.', [], 'Add an Internet node and connect it to the router/firewall.');
  const links = connections.filter(c=>byId.has(c.aDeviceId) && byId.has(c.bDeviceId) && c.aDeviceId!==c.bDeviceId);
  for (const c of connections) if (c.aDeviceId===c.bDeviceId)
    add('CN-SELF','connectivity','fail','Self-connected device', (byId.get(c.aDeviceId)?.name ?? c.aDeviceId)+' connects to itself on '+c.id,
      [{kind:'connection',id:c.id}]);
  const connected = new Set<string>();
  for (const c of links) { connected.add(c.aDeviceId); connected.add(c.bDeviceId); }
  const dangling = connections.filter((c) => !byId.has(c.aDeviceId) || !byId.has(c.bDeviceId));
  if (dangling.length) add('CN-DANGLING', 'connectivity', 'fail', 'Connections reference missing devices', `${dangling.length} connection(s) point to deleted devices.`, dangling.map((c) => ({ kind: 'connection' as const, id: c.id })), 'Delete these connections.');
  const disconnected = devices.filter((d) => d.type !== 'patch-panel' && d.type !== 'ups' && !connected.has(d.id) && !(d.type === 'internet' && devices.length === 1));
  if (disconnected.length) add('CN-DISCONNECTED', 'connectivity', 'fail', 'Disconnected devices', `${disconnected.map((d) => d.name).join(', ')} ${disconnected.length > 1 ? 'have' : 'has'} no connections.`, disconnected.map(dev), 'Connect each device to an upstream switch/router (Physical design → Connect).');
  if (inet) {
    const adj = new Map<string, string[]>();
    const link = (a: string, b: string) => { if (!adj.has(a)) adj.set(a, []); adj.get(a)!.push(b); };
    for (const c of links) { link(c.aDeviceId, c.bDeviceId); link(c.bDeviceId, c.aDeviceId); }
    const seen = new Set([inet.id]); const q = [inet.id];
    while (q.length) for (const n of adj.get(q.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); q.push(n); }
    const unreachable = devices.filter((d) => d.type !== 'patch-panel' && connected.has(d.id) && !seen.has(d.id));
    if (unreachable.length) add('CN-PATH', 'connectivity', 'fail', 'No path to the Internet', `${unreachable.map((d) => d.name).join(', ')} cannot reach the Internet node through the connection graph (missing uplink?).`, unreachable.map(dev), 'Add the missing uplink so every device is connected to the core/edge.');
  }
  const noType = connections.filter((c) => !c.cableType);
  if (noType.length) add('CN-CABLE-TYPE', 'connectivity', 'warning', 'Connections without a cable type', `${noType.length} connection(s) have no cable type.`, noType.map((c) => ({ kind: 'connection' as const, id: c.id })), 'Set a cable type in the Cabling view.');
  const unassigned: Connection[] = [], unknownPorts: string[] = [];
  for (const c of connections) {
    for (const side of ['a', 'b'] as const) {
      const d = byId.get(side === 'a' ? c.aDeviceId : c.bDeviceId);
      if (!d) continue;
      const ps = side === 'a' ? c.aPorts : c.bPorts;
      if (ps.length > c.count) add('CN-EXCESS','connectivity','fail','Excess port assignments',
        d.name+' has '+ps.length+' assignments for '+c.count+' cables on '+c.id,[dev(d),{kind:'connection',id:c.id}]);
      if (!portsOf(d, products).length) { if (d.type !== 'internet') unknownPorts.push(d.name); continue; }
      if (ps.length < c.count && !unassigned.includes(c)) unassigned.push(c);
    }
  }
  if (unassigned.length) add('CN-PORTS', 'connectivity', 'warning', 'Connections with unassigned ports', `${unassigned.length} connection(s) have fewer assigned ports than cables.`, unassigned.map((c) => ({ kind: 'connection' as const, id: c.id })), 'Run "Auto-assign ports" or assign ports manually.');
  if (unknownPorts.length) add('CN-PORTS-UNKNOWN', 'connectivity', 'unverified', 'Port model unknown', `Ports cannot be allocated/checked on: ${[...new Set(unknownPorts)].join(', ')} (no product with a port layout).`, [], 'Select products with port data.');
  const invalidAssignments = new Set<string>();
  for (const d of devices) {
    const ports = portsOf(d, products);
    if (!ports.length) { invalidAssignments.add(d.id); continue; }
    const counts = new Map<number, number>();
    for (const c of connections) {
      if (c.aDeviceId === d.id) c.aPorts.forEach((p) => counts.set(p, (counts.get(p) ?? 0) + 1));
      if (c.bDeviceId === d.id) c.bPorts.forEach((p) => counts.set(p, (counts.get(p) ?? 0) + 1));
    }
    const dup = [...counts].filter(([, n]) => n > 1).map(([p]) => p);
    if (dup.length) add('CN-DUP-PORT', 'connectivity', 'fail', 'Port assigned more than once', `${d.name}: port(s) ${dup.join(', ')} are used by multiple connections.`, [dev(d)], 'Reassign one of the connections.');
    const range = [...counts.keys()].filter((p) => p < 1 || p > ports.length);
    if (dup.length || range.length) invalidAssignments.add(d.id);
    if (range.length) add('CN-RANGE', 'connectivity', 'fail', 'Port does not exist', `${d.name} has ${ports.length} ports but port(s) ${range.join(', ')} are assigned.`, [dev(d)], 'Choose existing ports.');
    const sm = portSummary(d, connections, products);
    if (sm.shortage || connections.some(c=>(c.aDeviceId===d.id && c.aPorts.length!==c.count) ||
      (c.bDeviceId===d.id && c.bPorts.length!==c.count))) invalidAssignments.add(d.id);
    if (sm.shortage > 0) add('CN-SHORTAGE', 'connectivity', 'fail', 'Port shortage', `${d.name}: ${sm.required} connections required but only ${sm.total} ports exist (short by ${sm.shortage}).`, [dev(d)], 'Add a switch or choose a model with more ports.');
  }
  for (const c of connections) {
    const a = byId.get(c.aDeviceId), b = byId.get(c.bDeviceId);
    if (!a || !b) continue;
    const left = portsOf(a, products), right = portsOf(b, products);
    const ends = c.aPorts.map((port, i) => [left[port - 1], right[c.bPorts[i] - 1]]);
    if (ends.some(([x, y]) => x && y && x.speedMbps !== y.speedMbps))
      add('CN-SPEED', 'connectivity', 'warning', 'Port speeds differ', `${a.name} and ${b.name}: verify a common negotiated rate and transceiver support.`, [dev(a), dev(b)]);
    if (ends.some(([x, y]) => x && y && x.media !== y.media))
      add('CN-PEER-MEDIA', 'connectivity', 'fail', 'Port media differ', `${a.name} and ${b.name} require matching media or a converter.`, [dev(a), dev(b)]);
    if (!c.cableType) continue;
    const len = estimateLength(c, devices, floors, annotations, s, {rooms,racks});
    for (const [d, ps] of [[a, c.aPorts], [b, c.bPorts]] as const) {
      const pl = portsOf(d, products);
      const bad = ps.filter((p) => pl[p - 1] && ((pl[p - 1].media === 'fiber') !== c.cableType!.startsWith('fiber')));
      if (bad.length) add('CN-MEDIA', 'connectivity', 'fail', 'Cable type does not match port media', `${a.name} ↔ ${b.name}: ${c.cableType} cable on ${pl[bad[0] - 1].media} port(s) of ${d.name}.`, [{ kind: 'connection', id: c.id }], 'Use fiber on SFP ports and copper on RJ45 ports (or media converters).');
    }
    const sp = linkSpeedMbps(c, devices, products);
    if (sp) {
      const sup = cableSupports(c.cableType, sp, len.perCableM);
      if (sup === 'no') add('CN-CABLE-SPEED', 'connectivity', 'fail', 'Cable category too low for link speed', `${a.name} ↔ ${b.name}: ${c.cableType} does not support ${sp} Mbps.`, [{ kind: 'connection', id: c.id }], 'Use a higher cable category or fiber.');
      else if (sup === 'marginal') add('CN-CABLE-SPEED', 'connectivity', 'warning', 'Cable category marginal for link speed', `${a.name} ↔ ${b.name}: ${c.cableType} at ${sp} Mbps only works over short runs (≤55 m).`, [{ kind: 'connection', id: c.id }], 'Prefer Cat6A.');
    }
  }

  // ---------- logical networks ----------
  const nets = inp.networks ?? [];
  const networkIds = new Set(nets.map(n => n.id));
  const stale = devices.filter(d => d.networkIds.some(id => !networkIds.has(id)));
  if (stale.length) add('LG-NETWORK', 'connectivity', 'fail', 'Missing logical network',
    'Devices reference a removed network: ' + stale.map(d => d.name).join(', '), stale.map(dev));
  const missingMembership = devices.filter(d=>['endpoint','server','access-point'].includes(d.type) && !d.networkIds.length);
  if (missingMembership.length) add('LG-MEMBERSHIP','connectivity','unverified','Network assignments missing',
    missingMembership.map(d=>d.name).join(', ')+'. Confirm intended memberships before checking capacity.',missingMembership.map(dev));
  const wirelessDemand = reqNumber(reqs,'endpoints.wireless-clients')?.value;
  const wirelessUnmapped = (wirelessDemand ?? 0)>0 || reqBool(reqs,'tech.guest-network')===true;
  if (wirelessUnmapped) add('LG-CLIENTS','connectivity','unverified','Wireless subnet capacity unverified',
    'Concurrent clients: '+(wirelessDemand ?? 'unknown')+'. AP memberships do not allocate client addresses. Confirm per-network DHCP pools and reservations.');
  if (nets.length) {
    const issues = checkNetworks(nets, n => assignedHosts(n, devices));
    for (const i of issues) add('LG-NETWORK', 'connectivity', i.level, 'Logical network problem', i.message, [], 'Edit the network in Logical design.');
    const incomplete = nets.some(n=>!n.gateway.trim());
    if (incomplete) add('LG-GATEWAY','connectivity','unverified','Gateway information incomplete','Confirm gateways or document intentionally isolated networks.');
    if (!issues.length && !stale.length && !missingMembership.length && !wirelessUnmapped && !incomplete) add('LG-NETWORK', 'connectivity', 'pass', 'Logical networks consistent', `${nets.length} network(s): valid CIDRs, no overlaps, unique VLAN IDs, gateways inside subnets.`, [], '');
    const gen = nets.filter((n) => n.origin === 'generated');
    if (gen.length) add('LG-ASSUMED', 'connectivity', 'unverified', 'VLAN/IP plan is an assumption', `${gen.length} network(s) use generated VLAN IDs and 10.x addressing as planning conventions. Confirm against the organisation's IP plan.`, [], 'Review and adjust VLANs/subnets.');
  }

  // ---------- power ----------
  const reps = poeReports(devices, connections, products);
  for (const r of reps) {
    const d = byId.get(r.deviceId)!;
    if (!r.loads.length) continue;
    for (const pi of r.portIssues) add('PW-PORT', 'power', 'fail', 'PoE port problem', pi.message, [dev(d)], 'Reassign to a PoE port of sufficient class.');
    const incomplete = !currentHardware(d) || invalidAssignments.has(d.id) || connections.some(c => {
      const peer = byId.get(c.aDeviceId === d.id ? c.bDeviceId : c.bDeviceId === d.id ? c.aDeviceId : '');
      if (!peer?.poePowered) return false;
      const assigned = c.aDeviceId === d.id ? c.aPorts : c.bPorts;
      const standard = poeDraw(peer, products).requires;
      return invalidAssignments.has(peer.id) || !currentHardware(peer) || (peer.powerDrawW!=null && !peer.notes.trim()) || assigned.length !== c.count || !standard || standard === 'none';
    });
    if (incomplete) add('PW-STANDARD', 'power', 'unverified', `${d.name}: PoE delivery unconfirmed`, 'Check current source and load datasheets, draw references, required standards and port assignments.', [dev(d)]);
    if (r.budgetW == null) { add('PW-BUDGET', 'power', 'unverified', 'PoE budget unknown', `${d.name} powers ${r.poePortsUsed} device(s) but its PoE budget is not recorded.`, [dev(d)], 'Record the PoE power budget from the datasheet.'); continue; }
    if (r.loadW > r.budgetW) add('PW-BUDGET', 'power', 'fail', 'PoE budget exceeded', `${d.name}: known PoE load ${round(r.loadW, 0)} W exceeds the ${r.budgetW} W budget.`, [dev(d)], 'Move devices to another PoE switch or use a switch with a larger budget.');
    else if (r.unknownUnits > 0) add('PW-UNKNOWN', 'power', 'unverified', 'PoE load partially unknown', `${d.name}: ${r.unknownUnits} powered port(s) have unknown power draw. Known load ${round(r.loadW, 0)} W of ${r.budgetW} W.`, [dev(d)], 'Enter the PoE draw (datasheet) for those devices.');
    else if (r.loadW > r.budgetW * 0.85) add('PW-BUDGET', 'power', 'warning', 'PoE budget nearly exhausted', `${d.name}: ${round(r.loadW, 0)} W of ${r.budgetW} W (${round((r.loadW / r.budgetW) * 100, 0)}%).`, [dev(d)], 'Leave headroom for expansion.');
    else if (!incomplete && !r.portIssues.length) add('PW-BUDGET', 'power', 'pass', 'PoE budget sufficient', `${d.name}: ${round(r.loadW, 0)} W of ${r.budgetW} W used (${round(r.budgetW - r.loadW, 0)} W remaining).`, [dev(d)]);

  }
  // powered devices attached to something that cannot supply PoE
  for (const c of connections) for (const [p, o] of [[byId.get(c.aDeviceId), byId.get(c.bDeviceId)], [byId.get(c.bDeviceId), byId.get(c.aDeviceId)]] as const) {
    if (p?.poePowered && o && ['server', 'access-point', 'endpoint', 'internet'].includes(o.type))
      add('PW-SOURCE', 'power', 'fail', 'Powered device not on a PoE source', `${p.name} requires PoE but is connected to ${o.name} (${o.type}).`, [dev(p), { kind: 'connection', id: c.id }], 'Connect to a PoE switch or add a PoE injector.');
  }

  // ---------- physical ----------
  for (const d of devices) {
    if ((inp.projectId && d.projectId !== inp.projectId) ||
        (d.floorId && !floors.some(f=>f.id===d.floorId && f.projectId===d.projectId)))
      add('PH-REFERENCE','physical','fail','Invalid device location',d.name+' references an unavailable floor or another project.',[dev(d)]);
  }
  const unplaced = real.filter((d) => !d.floorId);
  if (unplaced.length) add('PH-UNPLACED', 'physical', 'warning', 'Devices not placed on a floor', unplaced.map((d) => d.name).join(', '), unplaced.map(dev), 'Drag the device onto the floor plan.');
  if (floors.length && !rooms.some((r) => r.roomType === 'equipment' || r.roomType === 'server-room')) add('PH-EQROOM', 'physical', 'warning', 'No equipment room marked', 'No room is marked as an equipment/server room.', [], 'Draw the equipment room on the floor plan and set its type.');
  if (!floors.length) add('PH-SITE','physical','unverified','No floors recorded','Obtain plans and survey each floor.');
  const uncal = floors.filter(f => !f.pxPerM);
  for (const f of floors) {
    if (f.pxPerM && (!f.calibration?.reference?.trim() || !f.calibration.method?.trim() || !f.calibration.measuredOn || !f.scaleSource))
      add('PH-BASELINE','physical','unverified',f.name+' · scale evidence missing','Confirm the plan revision and measured baseline. Check a second dimension.',[{kind:'floor',id:f.id}]);
    if (f.pxPerM) add('PH-CHECK','physical','unverified', f.name+' · scale accuracy unverified',
      f.checks?.length ? 'Review signed differences and uncertainty against approved criteria.' : 'Record an independent dimension on another span.',
      [{kind:'floor',id:f.id}]);
    if (!rooms.some(r=>r.floorId===f.id)) add('PH-ROOMS','physical','unverified',f.name+' · no room boundaries','Confirm accessible areas, walls and restricted zones before using area estimates.');
  }
  if (uncal.length) add('PH-SCALE', 'physical', 'warning', 'Floor scale not calibrated', `${uncal.map((f) => f.name).join(', ')}: cable lengths and areas cannot be computed.`, uncal.map((f) => ({ kind: 'floor' as const, id: f.id })), 'Calibrate the scale with a known distance (Floors → Calibrate).');
  const noPlan = floors.filter((f) => !f.previewName);
  if (noPlan.length) add('PH-NOPLAN', 'physical', 'unverified', 'Floor without a plan image', noPlan.map((f) => f.name).join(', '), noPlan.map((f) => ({ kind: 'floor' as const, id: f.id })), 'Upload the floor plan.');
  for (const d of real) {
    const hitA = annotations.find((a) => a.kind === 'restricted' && a.floorId === d.floorId && pointInPolygon(d, a.points));
    const hitR = rooms.find((r) => r.floorId === d.floorId && r.constraints.noInstall && pointInRect(d, r.geometry));
    if (hitA || hitR) add('PH-RESTRICTED', 'physical', 'fail', 'Device in a restricted area', `${d.name} is inside ${hitA ? `restricted area "${hitA.label || 'unnamed'}"` : `room "${hitR!.name}" (installation not permitted)`}.`, [dev(d)], 'Move the device.');
  }
  const groups = new Map<string,Connection[]>();
  let unknownLen = 0, estimated = 0;
  const tooLong: Connection[] = [], nearLong: Connection[] = [];
  for (const c of connections) {
    const len = estimateLength(c, devices, floors, annotations, s, {rooms,racks});
    const r = len.route;
    const affected = [{kind:'connection' as const,id:c.id}];
    const label = (byId.get(c.aDeviceId)?.name ?? '?')+' to '+(byId.get(c.bDeviceId)?.name ?? '?');
    if (!c.cableType || !Object.hasOwn(CABLE_LABEL,c.cableType))
      add('PH-TYPE','physical',c.cableType?'fail':'unverified',label,'Missing or unsupported cable type.',affected);
    if (c.lengthOverrideM!=null && (!c.notes.trim() || !c.lengthOverrideM))
      add('PH-LENGTH-REF','physical','unverified',label,'Check the entered length and record the measurement method, date and field reference.',affected);
    if (r.status==='verified installed' && (invalidAssignments.has(c.aDeviceId) || invalidAssignments.has(c.bDeviceId)))
      add('PH-ROUTE','physical','unverified',label,'Route confirmation requires valid port assignments at both ends.',affected);
    else if (r.status==='verified installed' && !c.notes.trim())
      add('PH-ROUTE','physical','unverified',label,'Technician confirmation lacks a field reference.',affected);
    else if (r.status!=='verified installed' || r.conflict)
      add('PH-ROUTE','physical',r.conflict?'fail':r.horizontal==null || r.status==='approximate'?'unverified':'warning',
        label+' · '+r.status,r.notes.join(' '),affected);
    else add('PH-ROUTE','physical','pass',label,'Installed route confirmed by technician. Length assessed separately.',affected);
    for (const id of r.ids) {
      if (!groups.has(id)) groups.set(id,[]);
      groups.get(id)!.push(c);
    }
    if (len.source === 'unknown') { const a = byId.get(c.aDeviceId), b = byId.get(c.bDeviceId); if (a?.type !== 'internet' && b?.type !== 'internet') unknownLen++; continue; }
    if (len.source === 'estimate') estimated++;
    if (c.cableType && !c.cableType.startsWith('fiber') && len.perCableM != null) {
      if (len.perCableM > s.copperMaxM) tooLong.push(c); else if (len.perCableM > s.copperMaxM * 0.9) nearLong.push(c);
    }
  }
  if (tooLong.length) add('PH-CABLE-LEN', 'physical', 'fail', 'Copper run exceeds limit', `${tooLong.length} copper connection(s) are estimated longer than ${s.copperMaxM} m.`, tooLong.map((c) => ({ kind: 'connection' as const, id: c.id })), 'Add an intermediate switch or use fiber.');
  if (nearLong.length) add('PH-CABLE-LEN', 'physical', 'warning', 'Copper run near limit', `${nearLong.length} copper connection(s) are within 10% of the ${s.copperMaxM} m limit (estimate).`, nearLong.map((c) => ({ kind: 'connection' as const, id: c.id })), 'Verify the real route length.');
  for (const p of annotations.filter(p=>p.kind!=='restricted')) {
    const group=groups.get(p.id)??[];
    const count=group.reduce((n,c)=>n+c.count,0);
    const shaftLevels=annotations.filter(a=>a.kind==='riser' && a.shaft===p.shaft)
      .map(a=>floors.find(f=>f.id===a.floorId)?.level).sort((a,b)=>(a??0)-(b??0));
    const discontinuous=shaftLevels.length<2 || shaftLevels.some((level,i)=>level==null || i>0 && level!==shaftLevels[i-1]!+1);
    const invalid=p.kind==='riser' ? !p.shaft?.trim() || p.points.length!==1 || discontinuous : p.points.length<2 || p.points.every(x=>x.x===p.points[0].x && x.y===p.points[0].y);
    add('PH-PATH','physical',p.capacity!=null && count>p.capacity?'fail':invalid || !p.capacity || !p.reference?.trim()?'unverified':'pass',
      p.label+' · '+count+' / '+(p.capacity??'unknown')+' cables',
      invalid?'Check pathway geometry or shaft ID.':'Assigned cables only. Record capacity evidence and confirm usable fill, segregation and bend radii.',
      group.map(c=>({kind:'connection',id:c.id})));
  }
  if (unknownLen) add('PH-CABLE-UNKNOWN', 'physical', 'unverified', 'Cable lengths unknown', `${unknownLen} connection(s) have no length estimate (floor scale, placement or inter-floor data missing).`, [], 'Calibrate floors, place devices, or enter lengths manually.');
  if (estimated) add('PH-CABLE-EST', 'physical', 'unverified', 'Cable lengths are estimates', `${estimated} connection length(s) come from plan geometry and allowances, not from surveyed routes.`, [], 'Replace with measured lengths where known (technician override).');
  const placements = new Map<string,number>();
  for (const rk of racks) for (const item of rk.items)
    placements.set(item.deviceId,(placements.get(item.deviceId) ?? 0)+1);
  for (const rk of racks) {
    const sm = rackSummary(rk, devices, products);
    const issues: string[] = [];
    const duplicates = sm.items.filter(i=>i.device && (placements.get(i.deviceId) ?? 0)>i.device.quantity);
    for (const item of duplicates) issues.push(item.device!.name+' mounted more times than available units');
    const invalidFloor = !!rk.floorId && !floors.some(f=>f.id===rk.floorId && f.projectId===rk.projectId);
    if (!rk.floorId || invalidFloor) issues.push('Missing or invalid rack floor');
    const ref=[{kind:'rack' as const,id:rk.id}];
    for (const [label,limit,load,key] of [
      ['Weight (kg)',rk.maxKg,sm.weightKg,'weightKg'],['Power (W)',rk.supplyW,sm.powerW,'powerW'],
      ['Cooling (W)',rk.coolingW,sm.powerW,'powerW']
    ] as const) {
      const known=sm.items.reduce((n,i)=>n+(i[key]??0),0);
      add('PH-RATING','physical',limit!=null && known>limit?'fail':duplicates.length || invalidFloor || limit==null || load==null || !rk.reference?.trim() || sm.items.some(i=>!i.device || !currentHardware(i.device))?'unverified':'pass',
        rk.name+' · '+label,(load??('at least '+known))+' / '+(limit??'unknown')+'. Input ratings approximate heat load. Confirm PoE, UPS losses and airflow.',ref);
    }
    if (rk.clearanceMm==null || sm.clearanceMm==null || sm.clearanceMm<rk.clearanceMm)
      add('PH-CLEARANCE','physical',rk.clearanceMm==null || sm.clearanceMm==null?'unverified':'warning',
        rk.name+' · depth clearance','Enclosure depth remaining '+(sm.clearanceMm??'unknown')+' mm. Required '+(rk.clearanceMm??'unknown')+' mm. Confirm rails, connectors and ventilation.',ref);
    if (!rk.reference?.trim()) issues.push('Missing rack site record');
    const cabinet = products.get(rk.productId ?? '');
    if (!cabinet || !verifiedSpecs(cabinet) || reviewDate(cabinet.lastVerified,365)!=='dated' || !cabinet.specs.depthMm || !cabinet.specs.widthMm || !cabinet.specs.totalU)
      issues.push('Verify rack dimensions against a rack datasheet');
    let oversized = !!cabinet?.specs.totalU && rk.totalU > cabinet.specs.totalU;
    if (oversized) issues.push('Configured rack height exceeds rated capacity');
    for (const it of sm.items) {
      if (!it.device) issues.push('unknown device in rack');
      else if (it.fit === 'not-rackmountable') issues.push(`${it.device.name} is not rack-mountable`);
      else if (it.fit === 'unknown-size') issues.push(`${it.device.name}: rack height unknown`);
      if (it.device) {
        const spec = specsOf(it.device, products);
        const itemProduct=products.get(it.device.productId??'');
        if (!itemProduct || !currentHardware(it.device)) issues.push(it.device.name+': confirm mounting data against the datasheet');
        if (!rk.depthMm || !rk.widthMm || it.device.floorId!==rk.floorId) issues.push('Review enclosure dimensions and floor assignment');
        if (!spec.depthMm || !spec.widthMm || spec.rackMountable == null) issues.push(it.device.name + ': mounting dimensions incomplete');
        if ((rk.depthMm && spec.depthMm && spec.depthMm > rk.depthMm) || (rk.widthMm && spec.widthMm && spec.widthMm > rk.widthMm)) {
          oversized = true;
          issues.push(it.device.name + ': exceeds enclosure dimensions');
        }
      }
      if (it.outOfRange) issues.push(`${it.device?.name ?? '?'} exceeds rack height`);
      if (it.overlaps.length) issues.push(`${it.device?.name ?? '?'} overlaps ${it.overlaps.map((id) => byId.get(id)?.name ?? '?').join(', ')}`);
    }
    const hard = invalidFloor || duplicates.length || oversized || sm.items.some((i) => i.outOfRange || i.overlaps.length || i.fit === 'not-rackmountable');
    if (hard) add('PH-RACK', 'physical', 'fail', `${rk.name}: rack layout invalid`, issues.join('; '), [{ kind: 'rack', id: rk.id }], 'Move equipment so units do not overlap or exceed the rack.');
    else if (issues.length) add('PH-RACK', 'physical', 'unverified', `${rk.name}: rack data incomplete`, issues.join('; '), [{ kind: 'rack', id: rk.id }], 'Record rack-unit heights for these devices.');
    else add('PH-RACK', 'physical', 'pass', `${rk.name}: ${sm.usedU}U of ${sm.totalU}U used`, 'No overlaps or overflow among equipment with known dimensions.', [{ kind: 'rack', id: rk.id }]);
    if (sm.totalU && sm.freeU / sm.totalU < 0.1) add('EX-RACK', 'expansion', 'warning', `${rk.name}: little free rack space`, `${sm.freeU}U free of ${sm.totalU}U (<10%).`, [{ kind: 'rack', id: rk.id }], 'Plan an additional rack for expansion.');
  }
  const racked = new Set(racks.flatMap((r) => r.items.map((i) => i.deviceId)));
  const loose = devices.filter((d) => ['switch', 'router', 'firewall'].includes(d.type) && d.status !== 'existing' && !racked.has(d.id) && rackHeight(d, products).fit === 'ok');
  if (loose.length && racks.length) add('PH-NORACK', 'physical', 'warning', 'Rack-mountable equipment not in a rack', loose.map((d) => d.name).join(', '), loose.map(dev), 'Assign them to a rack (Rack planning).');
  if (!racks.length && devices.some((d) => ['switch', 'router', 'firewall'].includes(d.type))) add('PH-NORACKS', 'physical', 'unverified', 'No racks defined', 'Network equipment exists but no racks are planned.', [], 'Add racks in Rack planning.');

  // ---------- Wi-Fi ----------
  const aps = devices.filter((d) => d.type === 'access-point');
  const wifiRequired = reqBool(reqs, 'tech.wifi-coverage') || (reqNumber(reqs, 'endpoints.wireless-clients')?.value ?? 0) > 0;
  if ((wifiRequired || aps.length) && !reqNumber(reqs, 'endpoints.wireless-clients'))
    add('WF-CLIENTS', 'wifi', 'unverified', 'Concurrent wireless client count missing', 'Coverage area or total users alone cannot verify AP capacity.', [], 'Enter the expected concurrent wireless client count in Requirements.');
  if (wifiRequired && !aps.length) add('WF-NOAP', 'wifi', 'fail', 'Wi-Fi required but no access points', 'Wi-Fi coverage is required but the design has no APs.', [], 'Generate a design or add APs.');
  for (const f of floors) {
    for (const image of surveys.filter(s=>s.floorId===f.id && s.sourceType==='heatmap-image')) {
      if (!image.frame || !matchesFloor(image,f))
        add('WF-ALIGN','wifi','unverified',f.name+' · '+image.name,'Heatmap plan alignment is unavailable or outdated. Re-import and align before using inferred positions.',[{kind:'floor',id:f.id}]);
    }
    const apsF = aps.filter((a) => a.floorId === f.id);
    const fs = surveys.filter((x) => x.floorId === f.id);
    const structured = fs.filter((x) => !x.synthetic && x.measurements.length);
    if (!wifiRequired && !apsF.length && !fs.length) continue;
    if (!structured.length) {
      add('WF-NOSURVEY', 'wifi', 'unverified', `${f.name}: no measured Wi-Fi data`, fs.length ? 'No field measurements available. Images, PDFs and synthetic samples cannot verify coverage.' : `${apsF.length} AP(s) are planned without any survey. Coverage is unverified.`, [{ kind: 'floor', id: f.id }], 'Conduct a physical survey and import structured data (CSV/JSON).');
      continue;
    }
    const survey = structured[structured.length - 1];
    const capture = captureEvidence(survey.measurements);
    const missingEvidence = !survey.file || !survey.frame || capture.status!=='dated' || !f.calibration?.reference?.trim();
    if (missingEvidence) add('WF-EVIDENCE','wifi','unverified',f.name+' · survey evidence needs review',
      survey.name+' · '+capture.status+'. Check the original file, frame, capture dates and plan baseline.');
    const an = analyzeSurvey(survey, f, rooms, s);
    if (!an) {
      add('WF-ALIGN', 'wifi', 'unverified', `${f.name}: survey needs review`, 'No usable measurements on the current plan and calibration.', [{ kind: 'floor', id: f.id }], 'Check alignment and re-import the survey.');
      continue;
    }
    const gaps = an.cells.some(cell=>cell.cls==='N');
    const st: ValidationStatus = an.confidence === 'low' ? 'unverified' : an.weakPct > 25 ? 'fail' : an.weakPct > 10 ? 'warning' : missingEvidence || gaps ? 'unverified' : 'pass';
    add('WF-WEAK', 'wifi', st, `${f.name}: surveyed points and estimates (threshold ${an.thresholdDbm} dBm)`, `${an.weakPointPct}% of ${an.usedPoints} measured points and ${an.weakPct}% of interpolated area are below threshold; ${an.noDataPct}% of the area has no data. Sampling confidence: ${an.confidence}. This describes the surveyed state only.`, [{ kind: 'floor', id: f.id }], st === 'pass' ? '' : 'See Wi-Fi survey → Recommendations.');
    if (gaps) add('WF-NODATA', 'wifi', 'unverified', `${f.name}: unmeasured area`, `${an.noDataPct}% of the area has no measurement within ${an.radiusM ?? '?'} m.`, [{ kind: 'floor', id: f.id }], 'Collect additional measurements.');
  }
  const proposedAps = aps.filter((a) => a.status === 'proposed');
  if (proposedAps.length) add('WF-PROPOSED', 'wifi', 'unverified', 'Proposed AP positions are unverified', `${proposedAps.length} proposed AP(s). Placement is a recommendation until installed and re-surveyed; no coverage improvement is claimed.`, proposedAps.map(dev), 'Install, then run a post-install survey.');

  // ---------- budget ----------
  const cost = costReport(devices, connections, racks, floors, annotations, products, s, inp.budget, rooms);
  if (devices.length) {
    if (!cost.complete) add('BD-PRICES', 'budget', 'unverified', 'Cost estimate incomplete', `${cost.hardwareMissing} equipment line(s) have no verified price${cost.cableMissingPrice.length ? `, cable price missing for ${cost.cableMissingPrice.join(', ')}` : ''}${cost.cableUnknownLengthConnections ? `, ${cost.cableUnknownLengthConnections} cable length(s) unknown` : ''}. The total is a lower bound.`, [], 'Add prices (with source and date) to catalog products and cable rates in Settings.');
    if (inp.budget != null) {
      if (cost.grandTotalKnown > inp.budget) add('BD-TOTAL', 'budget', 'fail', 'Known costs exceed budget', `Known cost ${round(cost.grandTotalKnown, 0)} ${cost.currency} > budget ${inp.budget} ${cost.currency}.`, [], 'Reduce scope, pick cheaper products, or revisit the budget.');
      else add('BD-TOTAL', 'budget', cost.complete ? 'pass' : 'unverified', cost.complete ? 'Within budget' : 'Within budget so far', `Known cost ${round(cost.grandTotalKnown, 0)} of ${inp.budget} ${cost.currency}${cost.complete ? '' : ' (incomplete: unpriced items would add to this)'}.`, [], '');
    } else add('BD-TOTAL', 'budget', 'unverified', 'No budget set', 'Set a project budget to check cost limits.', [], '');
    if (s.hardwareBudget != null && cost.hardwareTotal > s.hardwareBudget) add('BD-HW', 'budget', 'fail', 'Hardware budget exceeded', `Known hardware ${round(cost.hardwareTotal, 0)} > hardware budget ${s.hardwareBudget} ${cost.currency}.`, [], '');
  }

  // ---------- expansion ----------
  const target = (reqNumber(reqs, 'tech.expansion-percent')?.value ?? s.expansionPercent) / 100;
  for (const d of devices.filter((x) => x.type === 'switch')) {
    const sm = portSummary(d, connections, products);
    if (!sm.known) continue;
    const free = sm.total - usedPorts(d.id, connections).size;
    if (d.role !== 'core' && free / sm.total < target) add('EX-PORTS', 'expansion', 'warning', `${d.name}: limited spare ports`, `${free} of ${sm.total} ports free (${round((free / sm.total) * 100, 0)}%), below the ${round(target * 100, 0)}% expansion target.`, [dev(d)], 'Add a switch or use a larger model.');
  }
  for (const r of reps) if (r.budgetW && r.loads.length && r.remainingW != null && r.remainingW / r.budgetW < 0.1 && r.loadW <= r.budgetW) add('EX-POE', 'expansion', 'warning', `${byId.get(r.deviceId)!.name}: little PoE headroom`, `${round(r.remainingW, 0)} W remaining of ${r.budgetW} W.`, [{ kind: 'device', id: r.deviceId }], '');

  // ---------- overall ----------
  const red = reqText(reqs, 'tech.redundancy');
  if (red) add('OV-REDUNDANCY', 'overall', 'unverified', 'Redundancy requirement not designed', `Requirement: "${red}". Redundant links/devices are not generated or verified automatically.`, [], 'Add redundant devices/links manually and review.');
  add('OV-PHYSICAL', 'overall', 'unverified', 'Design not physically validated', 'This design has not been installed, surveyed, or approved by a qualified engineer. Calculated and generated results are planning aids, not engineering sign-off.', [], 'Perform a site survey, verify measurements, and review the design before procurement.');
  return out;
}

export function summarize(results: ValidationResult[]) {
  const c = { pass: 0, warning: 0, fail: 0, unverified: 0 };
  for (const r of results) c[r.status]++;
  return { ...c, fullyValidated: c.fail === 0 && c.warning === 0 && c.unverified === 0 && results.length > 0 };
}
