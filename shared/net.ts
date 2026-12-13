import type { Device, LogicalNetwork } from './types.ts';

export interface Cidr { base: number; prefix: number; size: number }
const ipToInt = (s: string): number | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s.trim());
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((x) => x > 255)) return null;
  return ((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3];
};
export function parseCidr(s: string): Cidr | null {
  const m = /^(.+)\/(\d{1,2})$/.exec(s.trim());
  if (!m) return null;
  const ip = ipToInt(m[1]); const prefix = Number(m[2]);
  if (ip == null || prefix < 0 || prefix > 32) return null;
  const size = 2 ** (32 - prefix);
  return { base: Math.floor(ip / size) * size, prefix, size };
}
export const overlaps = (a: Cidr, b: Cidr) => a.base < b.base + b.size && b.base < a.base + a.size;
export function gatewayInside(subnet: string, gw: string) {
  const c = parseCidr(subnet); const g = ipToInt(gw);
  if (!c || g == null) return null;
  return g >= c.base && g < c.base + c.size;
}
export const usableHosts = (c: Cidr) => (c.prefix >= 31 ? c.size : c.size - 2);

export function assignedHosts(n: LogicalNetwork, devices: Device[]) {
  return devices.reduce((sum, d) => sum + (d.networkIds.includes(n.id) ? d.quantity : 0), 0);
}

export interface NetIssue { networkId: string; level: 'fail' | 'warning'; message: string }
export function checkNetworks(nets: LogicalNetwork[], hostsOf: (n: LogicalNetwork) => number): NetIssue[] {
  const out: NetIssue[] = [];
  const parsed = nets.map((n) => ({ n, c: parseCidr(n.subnet) }));
  for (const { n, c } of parsed) {
    if (!c) { out.push({ networkId: n.id, level: 'fail', message: `${n.name}: "${n.subnet || '(empty)'}" is not a valid IPv4 CIDR (e.g. 10.10.0.0/24).` }); continue; }
    const gi = gatewayInside(n.subnet, n.gateway);
    if (n.gateway && gi === false) out.push({ networkId: n.id, level: 'fail', message: `${n.name}: gateway ${n.gateway} is outside ${n.subnet}.` });
    if (n.gateway && gi === null) out.push({ networkId: n.id, level: 'fail', message: `${n.name}: gateway "${n.gateway}" is not a valid IPv4 address.` });
    const address = ipToInt(n.gateway);
    if (c.prefix < 31 && (address === c.base || address === c.base + c.size - 1))
      out.push({ networkId: n.id, level: 'fail', message: `${n.name}: gateway ${n.gateway} is the network or broadcast address of ${n.subnet}.` });
    const need = hostsOf(n);
    if (need > usableHosts(c)) out.push({ networkId: n.id, level: 'fail', message: `${n.name}: ${need} hosts assigned but ${n.subnet} has only ${usableHosts(c)} usable addresses.` });
  }
  for (let i = 0; i < parsed.length; i++) for (let j = i + 1; j < parsed.length; j++) {
    const a = parsed[i], b = parsed[j];
    if (a.c && b.c && overlaps(a.c, b.c)) out.push({ networkId: a.n.id, level: 'fail', message: `${a.n.name} (${a.n.subnet}) overlaps ${b.n.name} (${b.n.subnet}).` });
    if (a.n.vlanId != null && a.n.vlanId === b.n.vlanId) out.push({ networkId: a.n.id, level: 'fail', message: `VLAN ${a.n.vlanId} is used by both ${a.n.name} and ${b.n.name}.` });
  }
  return out;
}
