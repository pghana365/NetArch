import type { Connection, Device, PoeClass, PortGroup, PortRole, Product, ProductSpecs } from './types.ts';

export type ProductMap = Map<string, Product>;
export const toProductMap = (p: Product[]): ProductMap => new Map(p.map((x) => [x.id, x]));

export const POE_RANK: Record<PoeClass, number> = { none: 0, af: 1, at: 2, bt: 3 };
export const POE_LABEL: Record<PoeClass, string> = { none: 'No PoE', af: '802.3af', at: '802.3at (PoE+)', bt: '802.3bt' };

export function productOf(d: Device, products: ProductMap): Product | null {
  return d.productId ? products.get(d.productId) ?? null : null;
}

/** Effective specs: catalog product specs, with technician custom specs layered on top. */
export function specsOf(d: Device, products: ProductMap): ProductSpecs {
  return { ...(productOf(d, products)?.specs ?? {}), ...(d.customSpecs ?? {}) };
}

export interface PortInfo {
  index: number; // 1-based
  label: string;
  media: 'copper' | 'fiber';
  speedMbps: number;
  poe: PoeClass;
  role: PortRole;
}

export function speedLabel(mbps: number) {
  return mbps >= 1000 ? `${mbps / 1000}G` : `${mbps}M`;
}

/** Flatten port groups into addressable ports. Returns [] when ports are unknown. */
export function portsOf(d: Device, products: ProductMap): PortInfo[] {
  const specs = specsOf(d, products);
  let groups: PortGroup[] | undefined = specs.portGroups;
  if (!groups?.length) {
    if (d.productId && d.type !== 'endpoint') return [];
    // Only devices that are inherently "one port per unit" get a default port model.
    if (d.type === 'endpoint' || d.type === 'server' || d.type === 'access-point')
      groups = [{ count: d.type === 'access-point' ? 1 : Math.max(1, d.quantity), media: 'copper', speedMbps: 1000, poe: 'none', role: 'lan' }];
    else if (d.type === 'internet') groups = [{ count: 1, media: 'copper', speedMbps: 1000, poe: 'none', role: 'wan' }];
    else return [];
  }
  const out: PortInfo[] = [];
  let n = 0;
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) {
      n++;
      const prefix = g.media === 'fiber' ? (g.speedMbps >= 10000 ? 'SFP+' : 'SFP') : g.role === 'wan' ? 'WAN' : '';
      out.push({ index: n, label: prefix ? `${prefix}${n}` : `${n}`, media: g.media, speedMbps: g.speedMbps, poe: g.poe, role: g.role });
    }
  }
  return out;
}
export const portsKnown = (d: Device, products: ProductMap) => portsOf(d, products).length > 0;

/** Does the device receive power over Ethernet and how much does it draw (per unit)? */
export function poeDraw(d: Device, products: ProductMap): { watts: number | null; source: 'technician' | 'catalog' | 'unknown'; requires: PoeClass | null } {
  const s = specsOf(d, products);
  if (d.powerDrawW != null) return { watts: d.powerDrawW, source: 'technician', requires: s.poeRequires ?? null };
  if (s.poeDrawW != null) return { watts: s.poeDrawW, source: 'catalog', requires: s.poeRequires ?? null };
  return { watts: null, source: 'unknown', requires: s.poeRequires ?? null };
}

export function usedPorts(deviceId: string, connections: Connection[], exceptConnId?: string): Set<number> {
  const used = new Set<number>();
  for (const c of connections) {
    if (c.id === exceptConnId) continue;
    if (c.aDeviceId === deviceId) c.aPorts.forEach((p) => used.add(p));
    if (c.bDeviceId === deviceId) c.bPorts.forEach((p) => used.add(p));
  }
  return used;
}

function rolePrefs(d: Device, side: 'a' | 'b', purpose: Connection['purpose']): PortRole[] {
  const up = purpose === 'uplink' || purpose === 'inter-floor';
  if (d.type === 'router' || d.type === 'firewall') return side === 'b' ? ['wan', 'lan'] : ['lan', 'access', 'mgmt'];
  if (d.type === 'switch') {
    if (up) return ['uplink', 'access'];
    return ['access', 'lan'];
  }
  return ['lan', 'access', 'wan', 'uplink'];
}

export interface AllocationIssue { connectionId: string; deviceId: string; message: string }

/**
 * Fill in unassigned ports. Never touches ports the technician (or an earlier run) already assigned and never
 * hands out a port that is already taken. Returns new connections and a list of things it could not satisfy.
 */
export function allocatePorts(devices: Device[], connections: Connection[], products: ProductMap): { connections: Connection[]; issues: AllocationIssue[] } {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const out = connections.map((c) => ({ ...c, aPorts: [...c.aPorts], bPorts: [...c.bPorts] }));
  const issues: AllocationIssue[] = [];
  for (const c of out) {
    for (const side of ['a', 'b'] as const) {
      const dev = byId.get(side === 'a' ? c.aDeviceId : c.bDeviceId);
      const peer = byId.get(side === 'a' ? c.bDeviceId : c.aDeviceId);
      if (!dev || !peer) continue;
      const ports = portsOf(dev, products);
      const mine = side === 'a' ? c.aPorts : c.bPorts;
      if (!ports.length) continue; // unknown port model => cannot allocate; validation reports it
      const need = c.count - mine.length;
      if (need <= 0) continue;
      const taken = usedPorts(dev.id, out);
      const prefs = rolePrefs(dev, side, c.purpose);
      // switches: never spill access traffic onto uplink ports (reserved) — report a shortage instead
      const free = ports.filter((p) => !taken.has(p.index) && (dev.type !== 'switch' || prefs.includes(p.role)));
      // Prefer a medium the other end can actually use, including a pinned peer port.
      const peerPorts = portsOf(peer, products);
      const theirs = side === 'a' ? c.bPorts : c.aPorts;
      const peerTaken = usedPorts(peer.id, out);
      const peerRoles = rolePrefs(peer, side === 'a' ? 'b' : 'a', c.purpose);
      const peerMedia = new Set(peerPorts.filter(p => theirs.includes(p.index) ||
        (theirs.length < c.count && !peerTaken.has(p.index) && (peer.type !== 'switch' || peerRoles.includes(p.role)))
      ).map(p => p.media));
      const peerNeedsPoe = peer.poePowered;
      const peerReq = peerNeedsPoe ? POE_RANK[poeDraw(peer, products).requires ?? 'af'] : 0;
      const score = (p: PortInfo) => {
        let s = 0;
        const r = prefs.indexOf(p.role);
        s += r === -1 ? 1000 : r * 100;
        const wantMedia = c.mediaPref ?? (c.cableType?.startsWith('fiber') ? 'fiber' : null);
        if (wantMedia && p.media !== wantMedia) s += 500;
        if (!wantMedia && peerMedia.size && !peerMedia.has(p.media)) s += 500;
        if (peerNeedsPoe && dev.type === 'switch') {
          if (POE_RANK[p.poe] === 0) s += 2000; // would be a hard failure
          else if (POE_RANK[p.poe] < peerReq) s += 1500;
          else s += (POE_RANK[p.poe] - peerReq) * 5; // prefer lowest sufficient class
        } else if (dev.type === 'switch' && p.poe !== 'none' && p.role === 'access') s += 10; // keep PoE ports for powered devices
        s += p.index / 1000;
        return s;
      };
      const picked = [...free].sort((a, b) => score(a) - score(b)).slice(0, need);
      mine.push(...picked.map((p) => p.index));
      if (picked.length < need) issues.push({ connectionId: c.id, deviceId: dev.id, message: `${dev.name}: only ${picked.length} of ${need} required free ports available.` });
    }
  }
  return { connections: out, issues };
}

export interface PortRow { port: PortInfo; connectionId: string | null; peerName: string | null; peerPort: number | null; duplicate: boolean }
export function portTable(d: Device, devices: Device[], connections: Connection[], products: ProductMap): PortRow[] {
  const byId = new Map(devices.map((x) => [x.id, x]));
  const ports = portsOf(d, products);
  const rows: PortRow[] = ports.map((port) => ({ port, connectionId: null, peerName: null, peerPort: null, duplicate: false }));
  for (const c of connections) {
    for (const side of ['a', 'b'] as const) {
      if ((side === 'a' ? c.aDeviceId : c.bDeviceId) !== d.id) continue;
      const mine = side === 'a' ? c.aPorts : c.bPorts;
      const theirs = side === 'a' ? c.bPorts : c.aPorts;
      const peer = byId.get(side === 'a' ? c.bDeviceId : c.aDeviceId);
      mine.forEach((p, i) => {
        const row = rows[p - 1];
        if (!row) return;
        if (row.connectionId) row.duplicate = true;
        row.connectionId = c.id;
        row.peerName = peer?.name ?? '?';
        row.peerPort = theirs[i] ?? null;
      });
    }
  }
  return rows;
}

export interface PortSummary { deviceId: string; total: number; used: number; available: number; required: number; shortage: number; known: boolean }
export function portSummary(d: Device, connections: Connection[], products: ProductMap): PortSummary {
  const ports = portsOf(d, products);
  const used = usedPorts(d.id, connections).size;
  let required = 0;
  for (const c of connections) if (c.aDeviceId === d.id || c.bDeviceId === d.id) required += c.count;
  return { deviceId: d.id, total: ports.length, used, available: Math.max(0, ports.length - used), required, shortage: ports.length ? Math.max(0, required - ports.length) : 0, known: ports.length > 0 };
}

// ---------------- PoE ----------------
export interface PoeReport {
  deviceId: string;
  budgetW: number | null;
  poePorts: number;
  poePortsUsed: number;
  loadW: number; // known load only
  unknownUnits: number; // powered ports whose draw is unknown
  remainingW: number | null;
  loads: { peerId: string; peerName: string; count: number; wattsEach: number | null; source: 'technician' | 'catalog' | 'unknown' }[];
  portIssues: { portIndex: number; peerName: string; message: string }[];
}

export function poeReports(devices: Device[], connections: Connection[], products: ProductMap): PoeReport[] {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const reports: PoeReport[] = [];
  for (const d of devices) {
    if (d.type !== 'switch' && d.type !== 'router' && d.type !== 'firewall') continue;
    const specs = specsOf(d, products);
    const ports = portsOf(d, products);
    const poePorts = ports.filter((p) => p.poe !== 'none').length;
    const budgetW = specs.poeBudgetW ?? null;
    const rep: PoeReport = { deviceId: d.id, budgetW, poePorts, poePortsUsed: 0, loadW: 0, unknownUnits: 0, remainingW: null, loads: [], portIssues: [] };
    for (const c of connections) {
      const side = c.aDeviceId === d.id ? 'a' : c.bDeviceId === d.id ? 'b' : null;
      if (!side) continue;
      const peer = byId.get(side === 'a' ? c.bDeviceId : c.aDeviceId);
      if (!peer || !peer.poePowered) continue;
      const draw = poeDraw(peer, products);
      rep.poePortsUsed += c.count;
      if (draw.watts == null) rep.unknownUnits += c.count;
      else rep.loadW += draw.watts * c.count;
      rep.loads.push({ peerId: peer.id, peerName: peer.name, count: c.count, wattsEach: draw.watts, source: draw.source });
      const mine = side === 'a' ? c.aPorts : c.bPorts;
      for (const pi of mine) {
        const port = ports[pi - 1];
        if (!port) continue;
        if (port.poe === 'none') rep.portIssues.push({ portIndex: pi, peerName: peer.name, message: `${peer.name} needs PoE but port ${port.label} on ${d.name} does not supply PoE.` });
        else if (draw.requires && POE_RANK[port.poe] < POE_RANK[draw.requires]) rep.portIssues.push({ portIndex: pi, peerName: peer.name, message: `${peer.name} requires ${POE_LABEL[draw.requires]} but port ${port.label} supplies only ${POE_LABEL[port.poe]}.` });
      }
    }
    if (budgetW != null && rep.unknownUnits === 0) rep.remainingW = budgetW - rep.loadW;
    if (rep.loads.length || budgetW != null || poePorts) reports.push(rep);
  }
  return reports;
}
