import type { PoeClass, Product, ProductCategory } from './types.ts';
import { verifiedSpecs, priceEvidence } from './evidence.ts';
import { POE_RANK } from './ports.ts';

export type Priority = 'mandatory' | 'preferred' | 'off';

/** Technician-facing criteria. Each criterion has a value and a priority (mandatory / preferred / off). */
export interface Criteria {
  category: ProductCategory;
  vlan?: boolean;
  vpn?: boolean;
  poweredByPoe?: boolean;
  standalone?: boolean;
  controllerFamily?: string;
  bands?: string[];
  minClients?: number;
  minInspectionMbps?: number;
  minSessions?: number;
  minAps?: number;
  minOutputW?: number;
  maxDrawW?: number;
  unknownLoad?: boolean;
  minPorts?: number; // total ports
  minAccessPorts?: number; // copper access ports
  minPortSpeedMbps?: number; // access port speed
  poe?: boolean;
  minPoeClass?: PoeClass;
  minPoePorts?: number;
  minPoeBudgetW?: number;
  managed?: boolean;
  layer3?: boolean;
  rackMountable?: boolean;
  minUplinks?: number;
  minUplinkSpeedMbps?: number;
  minSwitchingGbps?: number;
  minThroughputMbps?: number;
  minWanPorts?: number;
  wifiStandard?: string;
  minTotalU?: number;
  maxPrice?: number;
  currency?: string;
  manufacturers?: string[]; // allow-list
  excludeManufacturers?: string[];
  priorities: Partial<Record<keyof Criteria, Priority>>;
}

export interface CriterionResult {
  key: string;
  label: string;
  required: string;
  actual: string;
  result: 'pass' | 'fail' | 'unknown';
  priority: 'mandatory' | 'preferred';
}

export interface MatchResult {
  product: Product;
  results: CriterionResult[];
  qualified: boolean; // all mandatory criteria pass
  unconfirmed: boolean; // no mandatory fail but at least one mandatory unknown
  disqualifiedBy: string[];
  preferredScore: number; // 0..1
  score: number;
}

const WIFI_RANK: Record<string, number> = { 'wi-fi 4': 4, 'wi-fi 5': 5, 'wi-fi 6': 6, 'wi-fi 6e': 6.5, 'wi-fi 7': 7 };

function groups(p: Product) { return p.specs.portGroups ?? []; }
const count = (p: Product, f: (g: NonNullable<Product['specs']['portGroups']>[number]) => boolean) => groups(p).filter(f).reduce((s, g) => s + g.count, 0);

export function evaluate(p: Product, c: Criteria, demoPlan = false): MatchResult {
  const results: CriterionResult[] = [];
  const pr = (k: keyof Criteria): 'mandatory' | 'preferred' | null => {
    const v = c.priorities[k];
    return v === 'off' ? null : (v ?? 'mandatory');
  };
  const add = (k: keyof Criteria, label: string, required: string, actual: string, result: CriterionResult['result']) => {
    const priority = pr(k);
    if (!priority) return;
    results.push({ key: k, label, required, actual, result, priority });
  };
  const hasPorts = groups(p).length > 0;
  const num = (v: number | null | undefined, pass: (n: number) => boolean, fmt = (n: number) => String(n)): [string, CriterionResult['result']] =>
    v == null ? ['not recorded', 'unknown'] : [fmt(v), pass(v) ? 'pass' : 'fail'];

  const essential = (label: string, known: boolean, actual = 'not recorded') => {
    if (!known) results.push({ key: label, label, required: 'documented', actual, result: 'unknown', priority: 'mandatory' });
  };
  if (!(demoPlan && p.verification === 'demo')) {
    essential('Manufacturer evidence', verifiedSpecs(p), p.verification === 'demo' ? 'demo' : 'unverified');
    const sp = p.specs;
    if (['switch','firewall','router','access-point'].includes(p.category)) essential('Interface specifications', hasPorts);
    if (p.category === 'switch') {
      essential('Management', sp.managed != null);
      if (c.poe || c.minPoePorts || c.minPoeClass || groups(p).some(g => g.poe !== 'none')) essential('PoE supply', !!sp.poeBudgetW);
    }
    if (p.category === 'router' || p.category === 'firewall') essential('Throughput', !!sp.throughputMbps);
    if (p.category === 'access-point') {
      essential('Wireless standard and bands', !!sp.wifiStandard && !!sp.wifiBands?.length);
      essential('Controller requirements', sp.controllerRequired != null && (!sp.controllerRequired || !!sp.controllerFamily));
      essential('Power input', sp.poeRequires === 'none' ? !!sp.powerW : !!sp.poeRequires && !!sp.poeDrawW);
    }
    if (p.category === 'controller') essential('Controller family and AP limit', !!sp.controllerFamily && !!sp.maxAps);
    if (p.category === 'rack') essential('Rack dimensions', !!sp.totalU && !!sp.widthMm && !!sp.depthMm);
    if (p.category === 'server') essential('Server interfaces and input power', hasPorts && !!sp.powerW);
    if (p.category === 'patch-panel') essential('Patch capacity', !!sp.patchPorts);
    if (p.category === 'ups') essential('UPS capacity', !!sp.outputW && !!sp.outputVA);
    if (c.rackMountable && pr('rackMountable') === 'mandatory') essential('Mounting dimensions', !!sp.rackU && !!sp.depthMm && !!sp.widthMm);
    if (c.unknownLoad) essential('Required PoE load', false, 'device draw missing');
  }
  for (const [key, label, actual] of [
    ['minInspectionMbps','Inspection Mbps',p.specs.inspectionMbps], ['minSessions','Concurrent sessions',p.specs.maxSessions],
    ['minClients','Clients per AP',p.specs.maxClients], ['minAps','Controlled APs',p.specs.maxAps],
    ['minOutputW','UPS watts',p.specs.outputW],
  ] as const) {
    const needed = c[key];
    if (needed != null) add(key, label, `≥ ${needed}`, ...num(actual, n => n >= needed));
  }
  if (c.maxDrawW != null) add('maxDrawW', 'AP PoE draw', `≤ ${c.maxDrawW} W`, ...num(p.specs.poeDrawW, n => n <= c.maxDrawW!));
  for (const [key, label, actual] of [
    ['vlan','VLAN support',p.specs.vlan], ['vpn','VPN support',p.specs.vpn],
    ['poweredByPoe','PoE input',p.specs.poeRequires == null ? null : p.specs.poeRequires !== 'none'],
    ['standalone','Standalone AP',p.specs.controllerRequired == null ? null : !p.specs.controllerRequired],
  ] as const) {
    if (c[key] != null) add(key, label, String(c[key]), String(actual ?? 'unknown'), actual == null ? 'unknown' : actual === c[key] ? 'pass' : 'fail');
  }
  if (c.controllerFamily) add('controllerFamily','Controller family',c.controllerFamily,p.specs.controllerFamily ?? 'unknown',
    !p.specs.controllerFamily ? 'unknown' : p.specs.controllerFamily.toLowerCase() === c.controllerFamily.toLowerCase() ? 'pass' : 'fail');
  if (c.bands?.length) add('bands','Radio bands (GHz)',c.bands.join(', '),p.specs.wifiBands?.join(', ') || 'unknown',
    !p.specs.wifiBands?.length ? 'unknown' : c.bands.every(b => p.specs.wifiBands!.includes(b)) ? 'pass' : 'fail');
  if (c.minPorts != null) {
    const n = count(p, () => true);
    add('minPorts', 'Total ports', `≥ ${c.minPorts}`, hasPorts ? String(n) : 'not recorded', !hasPorts ? 'unknown' : n >= c.minPorts ? 'pass' : 'fail');
  }
  if (c.minAccessPorts != null) {
    const n = count(p, g => (g.role === 'access' || g.role === 'lan') && g.media === 'copper' &&
      (pr('minPortSpeedMbps') !== 'mandatory' || g.speedMbps >= (c.minPortSpeedMbps ?? 0)));
    add('minAccessPorts', 'Access ports', `≥ ${c.minAccessPorts}`, hasPorts ? String(n) : 'not recorded', !hasPorts ? 'unknown' : n >= c.minAccessPorts ? 'pass' : 'fail');
  }
  if (c.minPortSpeedMbps != null) {
    const best = Math.max(0, ...groups(p).filter((g) => g.role === 'access' || g.role === 'lan').map((g) => g.speedMbps));
    add('minPortSpeedMbps', 'Access port speed', `≥ ${c.minPortSpeedMbps} Mbps`, hasPorts ? `${best} Mbps` : 'not recorded', !hasPorts ? 'unknown' : best >= c.minPortSpeedMbps ? 'pass' : 'fail');
  }
  if (c.poe) {
    const n = count(p, g => g.poe !== 'none' && g.media === 'copper' && (g.role === 'access' || g.role === 'lan') &&
      POE_RANK[g.poe] >= POE_RANK[pr('minPoeClass') === 'mandatory' ? c.minPoeClass ?? 'af' : 'af'] && (pr('minPortSpeedMbps') !== 'mandatory' || g.speedMbps >= (c.minPortSpeedMbps ?? 0)));
    add('poe', 'PoE support', 'yes', hasPorts ? (n ? `${n} PoE ports` : 'none') : 'not recorded', !hasPorts ? 'unknown' : n > 0 ? 'pass' : 'fail');
  }
  if (c.minPoeClass) {
    const best = Math.max(0, ...groups(p).map((g) => POE_RANK[g.poe]));
    add('minPoeClass', 'PoE standard', `≥ ${c.minPoeClass}`, hasPorts ? String(['none', 'af', 'at', 'bt'][best]) : 'not recorded', !hasPorts ? 'unknown' : best >= POE_RANK[c.minPoeClass] ? 'pass' : 'fail');
  }
  if (c.minPoePorts != null) {
    const n = count(p, g => g.poe !== 'none' && g.media === 'copper' && (g.role === 'access' || g.role === 'lan') &&
      POE_RANK[g.poe] >= POE_RANK[pr('minPoeClass') === 'mandatory' ? c.minPoeClass ?? 'af' : 'af'] && (pr('minPortSpeedMbps') !== 'mandatory' || g.speedMbps >= (c.minPortSpeedMbps ?? 0)));
    add('minPoePorts', 'PoE ports', `≥ ${c.minPoePorts}`, hasPorts ? String(n) : 'not recorded', !hasPorts ? 'unknown' : n >= c.minPoePorts ? 'pass' : 'fail');
  }
  if (c.minPoeBudgetW != null) { const [a, r] = num(p.specs.poeBudgetW, (n) => n >= c.minPoeBudgetW!, (n) => `${n} W`); add('minPoeBudgetW', 'PoE power budget', `≥ ${c.minPoeBudgetW} W`, a, r); }
  if (c.managed != null) add('managed', 'Managed', c.managed ? 'yes' : 'no', p.specs.managed == null ? 'not recorded' : p.specs.managed ? 'yes' : 'no', p.specs.managed == null ? 'unknown' : p.specs.managed === c.managed ? 'pass' : 'fail');
  if (c.layer3 != null) add('layer3', 'Layer 3 routing', c.layer3 ? 'yes' : 'no', p.specs.layer3 == null ? 'not recorded' : p.specs.layer3 ? 'yes' : 'no', p.specs.layer3 == null ? 'unknown' : p.specs.layer3 === c.layer3 ? 'pass' : 'fail');
  if (c.rackMountable != null) add('rackMountable', 'Rack-mountable', c.rackMountable ? 'yes' : 'no', p.specs.rackMountable == null ? 'not recorded' : p.specs.rackMountable ? 'yes' : 'no', p.specs.rackMountable == null ? 'unknown' : p.specs.rackMountable === c.rackMountable ? 'pass' : 'fail');
  if (c.minUplinkSpeedMbps != null) {
    const fastest = Math.max(0, ...groups(p).filter(g => g.role === 'uplink').map(g => g.speedMbps));
    add('minUplinkSpeedMbps','Uplink Mbps',`≥ ${c.minUplinkSpeedMbps}`, ...num(hasPorts ? fastest : null, n => n >= c.minUplinkSpeedMbps!));
  }
  if (c.minUplinks != null) {
    const n = count(p, (g) => g.role === 'uplink' && (pr('minUplinkSpeedMbps') !== 'mandatory' || !c.minUplinkSpeedMbps || g.speedMbps >= c.minUplinkSpeedMbps));
    add('minUplinks', 'Uplink ports' + (c.minUplinkSpeedMbps ? ` ≥ ${c.minUplinkSpeedMbps / 1000}G` : ''), `≥ ${c.minUplinks}`, hasPorts ? String(n) : 'not recorded', !hasPorts ? 'unknown' : n >= c.minUplinks ? 'pass' : 'fail');
  }
  if (c.minSwitchingGbps != null) { const [a, r] = num(p.specs.switchingCapacityGbps, (n) => n >= c.minSwitchingGbps!, (n) => `${n} Gbps`); add('minSwitchingGbps', 'Switching capacity', `≥ ${c.minSwitchingGbps} Gbps`, a, r); }
  if (c.minThroughputMbps != null) { const [a, r] = num(p.specs.throughputMbps, (n) => n >= c.minThroughputMbps!, (n) => `${n} Mbps`); add('minThroughputMbps', 'Throughput', `≥ ${c.minThroughputMbps} Mbps`, a, r); }
  if (c.minWanPorts != null) {
    const n = count(p, (g) => g.role === 'wan');
    add('minWanPorts', 'WAN ports', `≥ ${c.minWanPorts}`, hasPorts ? String(n) : 'not recorded', !hasPorts ? 'unknown' : n >= c.minWanPorts ? 'pass' : 'fail');
  }
  if (c.wifiStandard) {
    const have = p.specs.wifiStandard?.toLowerCase();
    const want = WIFI_RANK[c.wifiStandard.toLowerCase()] ?? 0;
    add('wifiStandard', 'Wi-Fi standard', `≥ ${c.wifiStandard}`, p.specs.wifiStandard ?? 'not recorded', !want || !have || !WIFI_RANK[have] ? 'unknown' : (WIFI_RANK[have] ?? 0) >= want ? 'pass' : 'fail');
  }
  if (c.minTotalU != null) { const [a, r] = num(p.specs.totalU, (n) => n >= c.minTotalU!, (n) => `${n}U`); add('minTotalU', 'Rack capacity', `≥ ${c.minTotalU}U`, a, r); }
  if (c.maxPrice != null) {
    const pp = priceEvidence(p);
    add('maxPrice', 'Price', `≤ ${c.maxPrice} ${c.currency ?? ''}`.trim(), pp ? `${pp.amount} ${pp.currency}` : 'no verified price',
      !pp ? 'unknown' : c.currency && pp.currency !== c.currency ? 'unknown' : pp.amount <= c.maxPrice ? 'pass' : 'fail');
  }
  if (c.manufacturers?.length) {
    const ok = c.manufacturers.some((m) => p.manufacturer.toLowerCase() === m.toLowerCase());
    add('manufacturers', 'Manufacturer', c.manufacturers.join(' / '), p.manufacturer, ok ? 'pass' : 'fail');
  }
  if (c.excludeManufacturers?.length) {
    const bad = c.excludeManufacturers.some((m) => p.manufacturer.toLowerCase().includes(m.toLowerCase()) || p.model.toLowerCase().includes(m.toLowerCase()));
    add('excludeManufacturers', 'Not excluded', `not ${c.excludeManufacturers.join(', ')}`, p.manufacturer, bad ? 'fail' : 'pass');
  }

  const mand = results.filter((r) => r.priority === 'mandatory');
  const pref = results.filter((r) => r.priority === 'preferred');
  const disqualifiedBy = mand.filter((r) => r.result === 'fail').map((r) => `${r.label}: need ${r.required}, has ${r.actual}`);
  const unconfirmed = disqualifiedBy.length === 0 && mand.some((r) => r.result === 'unknown');
  const preferredScore = pref.length ? pref.filter((r) => r.result === 'pass').length / pref.length : 1;
  return {
    product: p, results, disqualifiedBy, unconfirmed,
    qualified: p.category === c.category && disqualifiedBy.length === 0 && !unconfirmed,
    preferredScore, score: preferredScore * 100 + (p.verification === 'verified' ? 5 : 0),
  };
}

export function perfMetric(p: Product): number {
  const s = p.specs;
  if (p.category === 'switch') return s.switchingCapacityGbps ?? groups(p).reduce((a, g) => a + g.count * g.speedMbps, 0) / 1000;
  if (p.category === 'ups') return s.outputW ?? 0;
  if (p.category === 'controller') return s.maxAps ?? 0;
  if (p.category === 'rack') return s.totalU ?? 0;
  if (p.category === 'patch-panel') return s.patchPorts ?? 0;
  if (p.category === 'router' || p.category === 'firewall') return (s.throughputMbps ?? 0) / 1000;
  if (p.category === 'access-point') return (WIFI_RANK[s.wifiStandard?.toLowerCase() ?? ''] ?? 0) * 10 + (s.maxClients ?? 0) / 100;
  return groups(p).reduce((a, g) => a + g.count * g.speedMbps, 0) / 1000;
}

export interface Recommendation {
  all: MatchResult[];
  qualified: MatchResult[];
  unconfirmed: MatchResult[];
  rejected: MatchResult[];
  picks: {
    overall: { match: MatchResult | null; note: string };
    budget: { match: MatchResult | null; note: string };
    performance: { match: MatchResult | null; note: string };
    value: { match: MatchResult | null; note: string };
  };
}

export function recommend(catalog: Product[], c: Criteria, demoPlan = false): Recommendation {
  const all = catalog.filter((p) => p.category === c.category).map((p) => evaluate(p, c, demoPlan));
  const qualified = all.filter((m) => m.qualified).sort((a, b) => b.score - a.score || (priceEvidence(a.product)?.currency === c.currency ? a.product.price?.amount ?? Infinity : Infinity) - (priceEvidence(b.product)?.currency === c.currency ? b.product.price?.amount ?? Infinity : Infinity));
  const unconfirmed = all.filter((m) => m.unconfirmed);
  const rejected = all.filter((m) => m.disqualifiedBy.length > 0);
  const priced = qualified.filter((m) => !!c.currency && priceEvidence(m.product)?.currency === c.currency);
  const none = 'No product in the catalog satisfies all mandatory requirements.';
  const noPrice = 'Qualifying products have no verified price in the project currency, so this category cannot be determined.';
  const budget = [...priced].sort((a, b) => a.product.price!.amount - b.product.price!.amount)[0] ?? null;
  const performance = qualified.filter(m => perfMetric(m.product) > 0).sort((a, b) => perfMetric(b.product) - perfMetric(a.product) || b.score - a.score)[0] ?? null;
  const value = priced.filter(m => perfMetric(m.product) > 0).sort((a, b) => perfMetric(b.product) / b.product.price!.amount - perfMetric(a.product) / a.product.price!.amount)[0] ?? null;
  return {
    all, qualified, unconfirmed, rejected,
    picks: {
      overall: { match: qualified[0] ?? null, note: qualified[0] ? 'Highest share of preferred requirements met among products meeting every mandatory requirement.' : none },
      budget: { match: budget, note: budget ? 'Lowest verified price among qualifying products.' : qualified.length ? noPrice : none },
      performance: { match: performance, note: performance ? 'Highest recorded capacity/throughput metric among qualifying products.' : none },
      value: { match: value, note: value ? 'Best capacity-per-price among qualifying products with verified prices.' : qualified.length ? noPrice : none },
    },
  };
}
