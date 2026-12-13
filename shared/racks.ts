import { verifiedSpecs } from './evidence.ts';
import type { Device, Rack } from './types.ts';
import { specsOf, type ProductMap } from './ports.ts';

export type RackFit = 'ok' | 'unknown-size' | 'not-rackmountable';

/** Height in U if the device is known to be rack-mountable; otherwise why not. */
export function rackHeight(d: Device, products: ProductMap): { u: number | null; fit: RackFit } {
  const s = specsOf(d, products);
  if (s.rackMountable === false) return { u: null, fit: 'not-rackmountable' };
  if (s.rackMountable === true && s.rackU != null && s.rackU > 0) return { u: s.rackU, fit: 'ok' };
  return { u: null, fit: 'unknown-size' };
}

export interface RackItemView {
  deviceId: string;
  device: Device | undefined;
  uStart: number;
  heightU: number | null;
  fit: RackFit;
  face: 'front' | 'rear';
  depthMm?: number | null;
  widthMm?: number | null;
  weightKg?: number | null;
  powerW?: number | null;
  overlaps: string[]; // device ids
  outOfRange: boolean;
}
export interface RackSummary {
  rackId: string;
  totalU: number;
  usedU: number;
  freeU: number;
  items: RackItemView[];
  weightKg: number | null;
  powerW: number | null;
  clearanceMm: number | null;
  hasProblems: boolean;
}

export function rackSummary(rack: Rack, devices: Device[], products: ProductMap): RackSummary {
  const items: RackItemView[] = rack.items.map((it) => {
    const device = devices.find((d) => d.id === it.deviceId);
    const h = device ? rackHeight(device, products) : { u: null, fit: 'unknown-size' as RackFit };
    const spec = device && specsOf(device,products);
    const product = products.get(device?.productId ?? '');
    const weightKg = product && verifiedSpecs(product) ? product.specs.weightKg : null;
    return { face: it.face ?? 'front', depthMm: spec?.depthMm, widthMm: spec?.widthMm, weightKg,
      powerW: spec?.powerW, deviceId: it.deviceId, device, uStart: it.uStart, heightU: h.u, fit: h.fit, overlaps: [], outOfRange: false };
  });
  for (const a of items) {
    const ah = a.heightU ?? 1;
    a.outOfRange = a.uStart < 1 || a.uStart + ah - 1 > rack.totalU;
    for (const b of items) {
      if (a === b) continue;
      const bh = b.heightU ?? 1;
      if (a.uStart < b.uStart + bh && b.uStart < a.uStart + ah) a.overlaps.push(b.deviceId);
    }
  }
  const occupied = new Set<number>();
  for (const i of items) for (let u=i.uStart; u<i.uStart+(i.heightU ?? 0); u++)
    if (u>=1 && u<=rack.totalU) occupied.add(u);
  const usedU = occupied.size;
  const total = (key: 'weightKg' | 'powerW') => items.every(i=>i[key]!=null) ? items.reduce((n,i)=>n+i[key]!,0) : null;
  return {
    weightKg: total('weightKg'), powerW: total('powerW'),
    clearanceMm: rack.depthMm && items.every(i=>i.depthMm) ? rack.depthMm-Math.max(0,...items.map(i=>i.depthMm!)) : null,
    rackId: rack.id, totalU: rack.totalU, usedU, freeU: rack.totalU - usedU, items,
    hasProblems: items.some((i) => i.overlaps.length || i.outOfRange || i.fit === 'not-rackmountable'),
  };
}

const ORDER: Record<string, number> = { 'patch-panel': 0, switch: 1, firewall: 2, router: 3, server: 4 };

/**
 * Pack unplaced rack-mountable devices into the rack from the top down.
 * Devices with unknown size are NOT placed (flagged instead); nothing is assumed.
 */
export function autoPlaceRack(rack: Rack, candidates: Device[], products: ProductMap): { rack: Rack; skipped: { device: Device; reason: string }[] } {
  const skipped: { device: Device; reason: string }[] = [];
  const placedIds = new Set(rack.items.map((i) => i.deviceId));
  const occupied = new Set<number>();
  for (const it of rack.items) {
    const d = candidates.find((x) => x.id === it.deviceId);
    const h = d ? rackHeight(d, products).u ?? 1 : 1;
    for (let u = it.uStart; u < it.uStart + h; u++) occupied.add(u);
  }
  const items = [...rack.items];
  const todo = candidates.filter((d) => !placedIds.has(d.id)).sort((a, b) => (ORDER[a.type] ?? 9) - (ORDER[b.type] ?? 9) || (a.role === 'core' ? -1 : 0) - (b.role === 'core' ? -1 : 0) || a.name.localeCompare(b.name));
  for (const d of todo) {
    const h = rackHeight(d, products);
    if (h.u == null) { skipped.push({ device: d, reason: h.fit === 'not-rackmountable' ? 'not rack-mountable' : 'rack-unit height unknown' }); continue; }
    const spec = specsOf(d,products);
    if ((spec.depthMm && rack.depthMm && spec.depthMm+(rack.clearanceMm??0)>rack.depthMm) ||
        (spec.widthMm && rack.widthMm && spec.widthMm>rack.widthMm)) {
      skipped.push({device:d,reason:'enclosure or clearance exceeded'}); continue;
    }
    let placed = false;
    for (let top = rack.totalU; top - h.u + 1 >= 1 && !placed; top--) {
      const start = top - h.u + 1;
      let free = true;
      for (let u = start; u <= top; u++) if (occupied.has(u)) { free = false; break; }
      if (free) {
        for (let u = start; u <= top; u++) occupied.add(u);
        items.push({ deviceId: d.id, uStart: start });
        placed = true;
      }
    }
    if (!placed) skipped.push({ device: d, reason: `no ${h.u}U gap left in ${rack.name}` });
  }
  return { rack: { ...rack, items }, skipped };
}

export function rackOf(deviceId: string, racks: Rack[]): Rack | undefined {
  return racks.find((r) => r.items.some((i) => i.deviceId === deviceId));
}
