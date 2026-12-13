import type { Requirement, RequirementDef } from './types.ts';
import { uid } from './geometry.ts';

/** Registry of requirement kinds. The UI builds its forms from this; the planner reads values by key. */
export const REQUIREMENT_DEFS: RequirementDef[] = [
  // endpoints
  { key: 'endpoints.desktop', label: 'Desktop computers (wired)', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.laptop', label: 'Laptops (wired docks)', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.printer', label: 'Network printers', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.ip-camera', label: 'IP cameras (CCTV)', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.voip-phone', label: 'VoIP phones', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.server', label: 'Servers', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.other', label: 'Other wired devices', category: 'endpoints', valueType: 'number', unit: 'units', quantity: true },
  { key: 'endpoints.wireless-clients', label: 'Concurrent wireless clients', category: 'endpoints', valueType: 'number', unit: 'clients', help: 'Peak devices expected on Wi-Fi at the same time.' },
  { key: 'users.total', label: 'Total users', category: 'endpoints', valueType: 'number', unit: 'users' },
  { key: 'endpoint.ip-camera.poeW', label: 'PoE draw per IP camera (from datasheet)', category: 'endpoints', valueType: 'number', unit: 'W', help: 'If unknown leave empty: PoE validation will report it as unverified.' },
  { key: 'endpoint.voip-phone.poeW', label: 'PoE draw per VoIP phone (from datasheet)', category: 'endpoints', valueType: 'number', unit: 'W' },
  // equipment (fixed / estimate quantities)
  { key: 'equipment.switch', label: 'Switches (access)', category: 'equipment', valueType: 'number', unit: 'units', quantity: true },
  { key: 'equipment.access-point', label: 'Wireless access points', category: 'equipment', valueType: 'number', unit: 'units', quantity: true },
  { key: 'equipment.router', label: 'Routers', category: 'equipment', valueType: 'number', unit: 'units', quantity: true },
  { key: 'equipment.firewall', label: 'Firewalls', category: 'equipment', valueType: 'number', unit: 'units', quantity: true },
  { key: 'equipment.rack', label: 'Racks', category: 'equipment', valueType: 'number', unit: 'units', quantity: true },
  // technical
  { key: 'tech.uplinks', label: 'Minimum switch uplinks', category: 'technical', valueType: 'number' },
  { key: 'tech.uplink-mbps', label: 'Minimum uplink speed (Mbps)', category: 'technical', valueType: 'number' },
  { key: 'tech.switching-gbps', label: 'Minimum switching capacity (Gbps)', category: 'technical', valueType: 'number' },
  { key: 'tech.rack-switch', label: 'Rack-mounted access switches', category: 'technical', valueType: 'boolean' },
  { key: 'tech.wifi-standard', label: 'Minimum Wi-Fi standard (e.g. Wi-Fi 6)', category: 'technical', valueType: 'text' },
  { key: 'tech.bands', label: 'Wi-Fi bands in GHz (comma separated)', category: 'technical', valueType: 'text' },
  { key: 'tech.standalone', label: 'AP operation without controller', category: 'technical', valueType: 'boolean' },
  { key: 'tech.controller', label: 'Required controller family', category: 'technical', valueType: 'text' },
  { key: 'tech.ap-watts', label: 'PoE power allowance per AP (W)', category: 'technical', valueType: 'number' },
  { key: 'tech.wan', label: 'WAN interfaces required', category: 'technical', valueType: 'number' },
  { key: 'tech.interfaces', label: 'Total edge interfaces required', category: 'technical', valueType: 'number' },
  { key: 'tech.vpn', label: 'Firewall VPN support', category: 'technical', valueType: 'boolean' },
  { key: 'tech.inspection', label: 'Security inspection throughput (Mbps)', category: 'technical', valueType: 'number' },
  { key: 'tech.sessions', label: 'Concurrent firewall sessions', category: 'technical', valueType: 'number' },
  { key: 'tech.ups-watts', label: 'Minimum UPS output (W)', category: 'technical', valueType: 'number' },
  { key: 'tech.wifi-coverage', label: 'Wi-Fi coverage throughout building', category: 'technical', valueType: 'boolean' },
  { key: 'tech.wired-all-rooms', label: 'Wired connectivity in all classrooms/labs', category: 'technical', valueType: 'boolean' },
  { key: 'tech.internet-mbps', label: 'Internet bandwidth', category: 'technical', valueType: 'number', unit: 'Mbps' },
  { key: 'tech.poe', label: 'PoE required for APs/cameras/phones', category: 'technical', valueType: 'boolean' },
  { key: 'tech.guest-network', label: 'Separate guest network', category: 'technical', valueType: 'boolean' },
  { key: 'tech.segmentation', label: 'Network segmentation (VLANs)', category: 'technical', valueType: 'boolean' },
  { key: 'tech.redundancy', label: 'Redundancy requirement', category: 'technical', valueType: 'text', help: 'Not modelled automatically; recorded and flagged in validation.' },
  { key: 'tech.security', label: 'Security requirements', category: 'technical', valueType: 'text' },
  { key: 'tech.expansion-percent', label: 'Future expansion headroom', category: 'technical', valueType: 'number', unit: '%' },
  // preferences
  { key: 'pref.manufacturer', label: 'Preferred manufacturer', category: 'preferences', valueType: 'text' },
  { key: 'pref.model', label: 'Preferred model', category: 'preferences', valueType: 'text' },
  { key: 'pref.reuse', label: 'Existing hardware that must be reused', category: 'preferences', valueType: 'text' },
  { key: 'pref.exclude', label: 'Manufacturer/model that must not be selected', category: 'preferences', valueType: 'text' },
  // constraints
  { key: 'con.equipment-room', label: 'Equipment-room location notes', category: 'constraints', valueType: 'text' },
  { key: 'con.cable-routes', label: 'Existing cable routes', category: 'constraints', valueType: 'text' },
  { key: 'con.restricted', label: 'Restricted installation areas', category: 'constraints', valueType: 'text' },
  { key: 'con.rack-space', label: 'Available rack space', category: 'constraints', valueType: 'text' },
  // budget
  { key: 'budget.component-max', label: 'Max price for an individual component', category: 'budget', valueType: 'number', unit: 'currency' },
];

export const defOf = (key: string) => REQUIREMENT_DEFS.find((d) => d.key === key);

/** Latest accepted numeric value for a key (optionally for a floor). */
export function reqNumber(reqs: Requirement[], key: string, floorId?: string | null): { value: number; kind: Requirement['quantityKind']; mandatory: boolean; id: string } | null {
  const rs = reqs.filter((r) => r.key === key && r.status === 'accepted' && typeof r.value === 'number' && (floorId === undefined || r.floorId === null || r.floorId === floorId));
  if (!rs.length) return null;
  const value = floorId === undefined ? rs.reduce((s, r) => s + (r.value as number), 0) : (rs[rs.length - 1].value as number);
  const r = rs[rs.length - 1];
  return { value, kind: r.quantityKind, mandatory: r.priority === 'mandatory', id: r.id };
}
export function reqBool(reqs: Requirement[], key: string): boolean | null {
  const r = [...reqs].reverse().find((x) => x.key === key && x.status === 'accepted');
  if (!r) return null;
  return r.value === true || r.value === 'true' || r.value === 1;
}
export function reqText(reqs: Requirement[], key: string): string | null {
  const r = [...reqs].reverse().find((x) => x.key === key && x.status === 'accepted' && typeof x.value === 'string' && x.value);
  return r ? (r.value as string) : null;
}

export function newRequirement(projectId: string, key: string, value: Requirement['value'], extra: Partial<Requirement> = {}): Requirement {
  const def = defOf(key);
  return {
    id: uid(), projectId, key, description: extra.description ?? def?.label ?? key, value,
    priority: 'preferred', quantityKind: def?.quantity ? 'estimate' : null, source: 'technician', status: 'accepted', floorId: null, ...extra,
  };
}

/**
 * Deterministic fallback used when no AI provider is configured.
 * It only pattern-matches explicit numbers/keywords. Everything it produces is a *candidate* that
 * the technician must accept.
 */
export function keywordExtract(projectId: string, text: string): Requirement[] {
  const out: Requirement[] = [];
  const t = text.toLowerCase();
  const num = (s: string) => Number(s.replace(/,/g, ''));
  const counts: [RegExp, string][] = [
    [/(\d[\d,]*)\s*(?:wired\s+)?(?:desktops?|pcs?|computers?|workstations?)/g, 'endpoints.desktop'],
    [/(\d[\d,]*)\s*laptops?/g, 'endpoints.laptop'],
    [/(\d[\d,]*)\s*printers?/g, 'endpoints.printer'],
    [/(\d[\d,]*)\s*(?:ip\s+)?(?:cameras?|cctv(?:\s+cameras?)?)/g, 'endpoints.ip-camera'],
    [/(\d[\d,]*)\s*(?:voip\s+|ip\s+)?phones?/g, 'endpoints.voip-phone'],
    [/(\d[\d,]*)\s*servers?/g, 'endpoints.server'],
    [/(\d[\d,]*)\s*(?:wireless\s+clients|wifi\s+clients|wi-fi\s+clients|wireless\s+devices)/g, 'endpoints.wireless-clients'],
    [/(\d[\d,]*)\s*(?:users|students|staff|employees)/g, 'users.total'],
    [/(\d[\d,]*)\s*(?:access\s+points?|aps)\b/g, 'equipment.access-point'],
    [/(\d[\d,]*)\s*switch(?:es)?/g, 'equipment.switch'],
    [/(\d[\d,]*)\s*racks?/g, 'equipment.rack'],
    [/(\d[\d,]*)\s*(?:routers?)/g, 'equipment.router'],
    [/(\d[\d,]*)\s*firewalls?/g, 'equipment.firewall'],
  ];
  for (const [re, key] of counts) {
    for (const m of t.matchAll(re)) {
      const def = defOf(key)!;
      out.push(newRequirement(projectId, key, num(m[1]), {
        source: 'keyword', status: 'candidate', description: `${def.label}: ${num(m[1])} (matched "${m[0].trim()}")`,
        quantityKind: key.startsWith('equipment.') ? 'fixed' : 'estimate',
      }));
    }
  }
  const bw = t.match(/(\d[\d,.]*)\s*(gbps|gb\/s|mbps|mb\/s)/);
  if (bw) out.push(newRequirement(projectId, 'tech.internet-mbps', /g/.test(bw[2]) ? num(bw[1]) * 1000 : num(bw[1]), { source: 'keyword', status: 'candidate', description: `Internet bandwidth (matched "${bw[0]}")` }));
  const flags: [RegExp, string][] = [
    [/wi-?fi|wireless|access points?/, 'tech.wifi-coverage'],
    [/guest/, 'tech.guest-network'],
    [/vlan|segment/, 'tech.segmentation'],
    [/\bpoe\b|power over ethernet|cctv|ip camera/, 'tech.poe'],
  ];
  for (const [re, key] of flags) if (re.test(t)) out.push(newRequirement(projectId, key, true, { source: 'keyword', status: 'candidate', priority: 'mandatory' }));
  if (/classrooms?|labs?|laborator/.test(t) && /wired|ethernet|lan/.test(t)) out.push(newRequirement(projectId, 'tech.wired-all-rooms', true, { source: 'keyword', status: 'candidate' }));
  return out;
}
