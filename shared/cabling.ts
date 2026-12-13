import { priceEvidence } from './evidence.ts';
import type { Annotation, CableType, Connection, Device, Floor, Product, ProjectSettings, Rack } from './types.ts';
import { routeCable, type Route, type Site } from './routing.ts';
import { round } from './geometry.ts';
import { portsOf, productOf, specsOf, speedLabel, type ProductMap } from './ports.ts';

export const CABLE_LABEL: Record<CableType, string> = { cat5e: 'Cat5e', cat6: 'Cat6', cat6a: 'Cat6A', 'fiber-mm': 'Fiber (multimode)', 'fiber-sm': 'Fiber (single-mode)' };
export const isFiber = (t: CableType | null) => !!t && t.startsWith('fiber');

export interface LengthEstimate {
  perCableM: number | null;
  totalM: number | null;
  source: 'technician' | 'estimate' | 'unknown';
  assumptions: string[];
  route: Route;
  parts: { horizontal: number; vertical: number; drops: number; loops: number; slack: number } | null;
}

export function lengthEdit(c: Connection, value: number | null, displayed: LengthEstimate | null) {
  const edit: Partial<Connection> = { lengthOverrideM: value };
  if (c.preOverrideM === undefined && (value != null || c.lengthOverrideM != null))
    edit.preOverrideM = c.lengthOverrideM == null && displayed?.source === 'estimate' ? displayed.perCableM : null;
  return edit;
}

export function baselineLabel(c: Connection) {
  if (c.preOverrideM == null) return c.preOverrideM === null || c.lengthOverrideM != null ? 'Pre-override estimate unknown' : '';
  const delta = c.lengthOverrideM == null ? '' : ' · estimate minus entry ' + round(c.preOverrideM - c.lengthOverrideM, 4) + ' m';
  return 'Pre-override estimate ' + c.preOverrideM + ' m' + delta;
}

export function estimateLength(c: Connection, devices: Device[], floors: Floor[], annotations: Annotation[], s: ProjectSettings, site: Site = {}): LengthEstimate {
  const route = routeCable(c,devices,floors,annotations,site);
  const assumptions = [...route.notes];
  const result: LengthEstimate = { route, assumptions, source:'unknown', perCableM:null, totalM:null, parts:null };
  if (c.lengthOverrideM != null) {
    assumptions.push('Technician override replaces the full estimate. Route verification is separate.');
    return {...result, source:'technician', perCableM:c.lengthOverrideM, totalM:c.lengthOverrideM*c.count};
  }
  const {horizontal,vertical} = route;
  if (horizontal == null || vertical == null || route.conflict) return result;
  const drops = 2*s.dropHeightM, loops = 2*s.serviceLoopM, slack = horizontal*(s.cableSlackFactor-1);
  const per = horizontal+vertical+drops+loops+slack;
  assumptions.push('Slack applies to horizontal distance. Drops and loops include both ends.');
  return {...result, parts:{horizontal,vertical,drops,loops,slack}, source:'estimate', perCableM:round(per,1), totalM:round(per*c.count,1)};
}

/** Capability check: does this cable category support this link speed over this length? */
export function cableSupports(t: CableType, speedMbps: number, lengthM: number | null): 'ok' | 'marginal' | 'no' {
  if (isFiber(t)) return 'ok';
  const limit = { cat5e: 2500, cat6: 5000, cat6a: 10000 }[t as 'cat5e' | 'cat6' | 'cat6a'];
  if (speedMbps > limit) return speedMbps <= 10000 && t === 'cat6' && (lengthM ?? 999) <= 55 ? 'marginal' : 'no';
  return 'ok';
}

export function linkSpeedMbps(c: Connection, devices: Device[], products: ProductMap): number | null {
  const speeds: number[] = [];
  for (const side of ['a', 'b'] as const) {
    const d = devices.find((x) => x.id === (side === 'a' ? c.aDeviceId : c.bDeviceId));
    if (!d) continue;
    const ports = portsOf(d, products);
    for (const pi of side === 'a' ? c.aPorts : c.bPorts) if (ports[pi - 1]) speeds.push(ports[pi - 1].speedMbps);
  }
  return speeds.length ? Math.min(...speeds) : null;
}

/** Suggest a cable type from the connection requirements. Never silently overrides a technician choice. */
export function suggestCable(c: Connection, devices: Device[], products: ProductMap, len: LengthEstimate, s: ProjectSettings): { type: CableType; rationale: string } {
  const a = devices.find((d) => d.id === c.aDeviceId), b = devices.find((d) => d.id === c.bDeviceId);
  let fiberPorts = false;
  for (const [d, ps] of [[a, c.aPorts], [b, c.bPorts]] as const) {
    if (!d) continue;
    const pl = portsOf(d, products);
    if (ps.some((p) => pl[p - 1]?.media === 'fiber')) fiberPorts = true;
  }
  const speed = linkSpeedMbps(c, devices, products) ?? 1000;
  if (fiberPorts || c.mediaPref === 'fiber') {
    if (len.perCableM != null && len.perCableM > 300) return { type: 'fiber-sm', rationale: `Fiber ports; run ~${len.perCableM} m exceeds typical multimode reach (assumed 300 m). Confirm transceivers.` };
    return { type: 'fiber-mm', rationale: 'Fiber ports in use. Multimode assumed for an in-building run; confirm transceiver type, grade and reach against the datasheet.' };
  }
  if (len.perCableM != null && len.perCableM > s.copperMaxM) return { type: 'fiber-mm', rationale: `Estimated ${len.perCableM} m exceeds the ${s.copperMaxM} m copper permanent-link limit; fiber suggested (needs SFP ports/media converters).` };
  if (speed >= 10000) return { type: 'cat6a', rationale: `${speedLabel(speed)} link: Cat6A suggested for full-length 10GBASE-T.` };
  if (speed >= 2500) return { type: 'cat6', rationale: `${speedLabel(speed)} link: Cat6 suggested (Cat5e also supports 2.5G).` };
  return { type: 'cat6', rationale: `${speedLabel(speed)} link: Cat6 suggested for new installs (Cat5e is adequate for 1G).` };
}

/** Fill cable types that the technician has not set. Keeps technician choices. */
export function applyCableSuggestions(connections: Connection[], devices: Device[], floors: Floor[], annotations: Annotation[], products: ProductMap, s: ProjectSettings, site: Site = {}): Connection[] {
  return connections.map((c) => {
    if (c.cableTypeSource === 'technician' && c.cableType) return c;
    const len = estimateLength(c, devices, floors, annotations, s, site);
    const sg = suggestCable(c, devices, products, len, s);
    return { ...c, cableType: sg.type, cableTypeSource: 'suggested', cableRationale: sg.rationale };
  });
}

// ---------------- Equipment list & cost ----------------
export interface EquipmentLine {
  key: string;
  name: string;
  deviceNames: string[];
  category: string;
  manufacturer: string;
  model: string;
  sku: string;
  qty: number;
  product: Product | null;
  unitPrice: number | null;
  currency: string | null;
  total: number | null;
  priceNote: string;
  specsSummary: string;
}

export function specsSummary(p: Product | null, d?: Device, products?: ProductMap): string {
  const sp = d && products ? specsOf(d, products) : p?.specs ?? {};
  const parts: string[] = [];
  if (sp.portGroups?.length) parts.push(sp.portGroups.map((g) => `${g.count}×${speedLabel(g.speedMbps)} ${g.media === 'fiber' ? 'SFP' : 'RJ45'}${g.poe !== 'none' ? ' PoE(' + g.poe + ')' : ''}`).join(' + '));
  if (sp.poeBudgetW != null) parts.push(`PoE budget ${sp.poeBudgetW} W`);
  if (sp.switchingCapacityGbps != null) parts.push(`${sp.switchingCapacityGbps} Gbps switching`);
  if (sp.throughputMbps != null) parts.push(`${sp.throughputMbps} Mbps throughput`);
  if (sp.rackU != null) parts.push(`${sp.rackU}U`);
  if (sp.totalU != null) parts.push(`${sp.totalU}U rack`);
  if (sp.wifiStandard) parts.push(sp.wifiStandard);
  if (sp.wifiBands?.length) parts.push(sp.wifiBands.join('/') + ' GHz');
  if (sp.maxClients) parts.push(sp.maxClients + ' clients');
  if (sp.inspectionMbps) parts.push(sp.inspectionMbps + ' Mbps inspection');
  if (sp.maxSessions) parts.push(sp.maxSessions + ' sessions');
  if (sp.maxAps) parts.push(sp.maxAps + ' APs');
  if (sp.controllerFamily) parts.push(sp.controllerFamily);
  if (sp.outputW) parts.push(sp.outputW + ' W output');
  if (sp.outputVA) parts.push(sp.outputVA + ' VA');
  if (sp.patchPorts) parts.push(sp.patchPorts + ' patch ports');
  if (sp.vlan != null) parts.push(sp.vlan ? 'VLAN' : 'No VLAN');
  if (sp.vpn != null) parts.push(sp.vpn ? 'VPN' : 'No VPN');
  return parts.join('; ') || 'specifications not recorded';
}

export function buildEquipmentList(devices: Device[], products: ProductMap, racks: Rack[], currency: string): EquipmentLine[] {
  const lines = new Map<string, EquipmentLine>();
  const add = (key: string, base: Omit<EquipmentLine, 'qty' | 'deviceNames' | 'total'>, qty: number, name: string) => {
    const ex = lines.get(key);
    if (ex) { ex.qty += qty; ex.deviceNames.push(name); }
    else lines.set(key, { ...base, qty, deviceNames: [name], total: null });
  };
  const priceOf = (p: Product | null) => {
    if (!p?.price) return { unitPrice: null, currency: null, priceNote: 'Price not available' };
    if (!priceEvidence(p)) return { unitPrice: null, currency: p.price.currency, priceNote: 'Estimate or missing evidence. Excluded from costs.' };
    if (p.price.currency !== currency) return { unitPrice: null, currency: p.price.currency, priceNote: `Price in ${p.price.currency}; project currency is ${currency} — not summed` };
    return { unitPrice: p.price.amount, currency: p.price.currency, priceNote: `${p.price.sourceType}: ${p.price.source} (verified ${p.price.verifiedOn})` };
  };
  for (const d of devices) {
    if (d.type === 'internet') continue;
    if (d.status === 'existing' || d.status === 'reuse') continue; // existing/reused hardware is not purchased
    const p = productOf(d, products);
    const key = JSON.stringify([d.type,d.endpointKind,d.productId,p ? null : [d.manufacturer,d.model,d.sku],d.customSpecs]);
    const isEndpoint = d.type === 'endpoint';
    add(key, {
      key, name: p ? `${p.manufacturer} ${p.model}` : d.model ? `${d.manufacturer} ${d.model}` : `Unspecified ${d.type}${d.endpointKind ? ' (' + d.endpointKind + ')' : ''}`,
      category: isEndpoint ? `endpoint (customer-supplied)` : d.type, manufacturer: p?.manufacturer ?? d.manufacturer, model: p?.model ?? d.model, sku: p?.sku ?? d.sku,
      product: p, ...(isEndpoint ? { unitPrice: null, currency: null, priceNote: 'Customer-supplied endpoint — not costed' } : priceOf(p)), specsSummary: (d.customSpecs ? 'Unverified overrides · ' : '') + specsSummary(p, d, products),
    }, d.quantity, d.name);
  }
  for (const r of racks) {
    const p = r.productId ? products.get(r.productId) ?? null : null;
    const key = p ? `p:${p.id}` : `rack:${r.totalU}`;
    add(key, { key, name: p ? `${p.manufacturer} ${p.model}` : `Rack ${r.totalU}U (no product selected)`, category: 'rack', manufacturer: p?.manufacturer ?? '', model: p?.model ?? '', sku: p?.sku ?? '', product: p, ...priceOf(p), specsSummary: specsSummary(p) }, 1, r.name);
  }
  for (const l of lines.values()) l.total = l.unitPrice != null ? l.unitPrice * l.qty : null;
  return [...lines.values()];
}

export interface CostReport {
  currency: string;
  lines: EquipmentLine[];
  hardwareTotal: number;
  hardwareMissing: number; // lines (excluding customer-supplied) without a usable price
  cable: { type: CableType; metres: number; unitPrice: number | null; total: number | null }[];
  cableTotal: number;
  cableMissingPrice: CableType[];
  cableUnknownLengthConnections: number;
  grandTotalKnown: number;
  complete: boolean; // false when any price or length is missing
  budget: number | null;
  hardwareBudget: number | null;
}

export function costReport(devices: Device[], connections: Connection[], racks: Rack[], floors: Floor[], annotations: Annotation[], products: ProductMap, s: ProjectSettings, budget: number | null, rooms: Site["rooms"] = []): CostReport {
  const lines = buildEquipmentList(devices, products, racks, s.currency);
  const costed = lines.filter((l) => !l.category.startsWith('endpoint'));
  const hardwareTotal = costed.reduce((a, l) => a + (l.total ?? 0), 0);
  const hardwareMissing = costed.filter((l) => l.total == null).length;
  const metres = new Map<CableType, number>();
  let unknown = 0;
  for (const c of connections) {
    const len = estimateLength(c, devices, floors, annotations, s, {rooms,racks});
    if (len.totalM == null) { unknown++; continue; }
    if (!c.cableType) { unknown++; continue; }
    metres.set(c.cableType, (metres.get(c.cableType) ?? 0) + len.totalM);
  }
  const cable = [...metres.entries()].map(([type, m]) => {
    const unitPrice = s.cablePricePerM[type] ?? null;
    return { type, metres: round(m, 1), unitPrice, total: unitPrice != null ? round(unitPrice * m, 2) : null };
  });
  const cableTotal = cable.reduce((a, c) => a + (c.total ?? 0), 0);
  const cableMissingPrice = cable.filter((c) => c.unitPrice == null).map((c) => c.type);
  return {
    currency: s.currency, lines, hardwareTotal, hardwareMissing, cable, cableTotal, cableMissingPrice, cableUnknownLengthConnections: unknown,
    grandTotalKnown: hardwareTotal + cableTotal, complete: hardwareMissing === 0 && cableMissingPrice.length === 0 && unknown === 0,
    budget, hardwareBudget: s.hardwareBudget,
  };
}
