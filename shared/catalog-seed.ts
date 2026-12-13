import type { PortGroup, Product, ProductCategory, ProductSpecs } from './types.ts';

/**
 * DEMONSTRATION PROFILES ONLY.
 * These are generic, illustrative equipment profiles so that the planning engine can be exercised
 * before a real catalog is loaded. They are NOT real products: no manufacturer, no SKU, no URL, no price.
 * Real products must be added through the catalog editor / import with their official URLs and verification dates.
 */
const g = (count: number, media: 'copper' | 'fiber', speedMbps: number, role: PortGroup['role'], poe: PortGroup['poe'] = 'none'): PortGroup => ({ count, media, speedMbps, role, poe });

function demo(id: string, category: ProductCategory, model: string, specs: ProductSpecs, notes = ''): Product {
  return {
    id, manufacturer: 'Generic (demo)', model: `${model} [DEMO PROFILE]`, sku: '', category, specs,
    compatibility: 'Demonstration profile. Not a real product.',
    officialUrl: null, datasheetUrl: null, price: null, availability: 'unknown', warranty: null, lastVerified: null,
    verification: 'demo', notes: notes || 'Illustrative values for software demonstration. Replace with real, verified products.',
  };
}

export const DEMO_CATALOG: Product[] = [
  demo('demo-sw-24-poe', 'switch', '24-port GbE PoE+ managed switch', {
    portGroups: [g(24, 'copper', 1000, 'access', 'at'), g(4, 'fiber', 10000, 'uplink')],
    managed: true, layer3: false, poeBudgetW: 370, switchingCapacityGbps: 128, rackMountable: true, rackU: 1, powerW: null,
  }),
  demo('demo-sw-48-poe', 'switch', '48-port GbE PoE+ managed switch', {
    portGroups: [g(48, 'copper', 1000, 'access', 'at'), g(4, 'fiber', 10000, 'uplink')],
    managed: true, layer3: false, poeBudgetW: 740, switchingCapacityGbps: 176, rackMountable: true, rackU: 1,
  }),
  demo('demo-sw-24', 'switch', '24-port GbE managed switch (no PoE)', {
    portGroups: [g(24, 'copper', 1000, 'access'), g(4, 'fiber', 10000, 'uplink')],
    managed: true, layer3: false, poeBudgetW: null, switchingCapacityGbps: 128, rackMountable: true, rackU: 1,
  }),
  demo('demo-sw-48', 'switch', '48-port GbE managed switch (no PoE)', {
    portGroups: [g(48, 'copper', 1000, 'access'), g(4, 'fiber', 10000, 'uplink')],
    managed: true, layer3: false, poeBudgetW: null, switchingCapacityGbps: 176, rackMountable: true, rackU: 1,
  }),
  demo('demo-sw-8-unmanaged', 'switch', '8-port GbE unmanaged desktop switch', {
    portGroups: [g(8, 'copper', 1000, 'access')], managed: false, layer3: false, poeBudgetW: null, rackMountable: false, switchingCapacityGbps: 16,
  }),
  demo('demo-sw-core-24x10g', 'switch', '24-port 10G SFP+ Layer 3 core switch', {
    portGroups: [g(24, 'fiber', 10000, 'uplink')], managed: true, layer3: true, poeBudgetW: null, switchingCapacityGbps: 480, rackMountable: true, rackU: 1,
  }),
  demo('demo-rt-1', 'router', 'Dual-WAN gigabit router', {
    portGroups: [g(2, 'copper', 1000, 'wan'), g(4, 'copper', 1000, 'lan')], throughputMbps: 900, rackMountable: true, rackU: 1, layer3: true,
  }),
  demo('demo-fw-1', 'firewall', 'Gigabit firewall (4×GbE + 2×SFP+)', {
    portGroups: [g(1, 'copper', 1000, 'wan'), g(3, 'copper', 1000, 'lan'), g(2, 'fiber', 10000, 'lan')], throughputMbps: 2000, rackMountable: true, rackU: 1,
  }),
  demo('demo-ap-wifi6', 'access-point', 'Wi-Fi 6 ceiling access point, PoE (802.3af)', {
    portGroups: [g(1, 'copper', 1000, 'lan', 'none')], wifiStandard: 'Wi-Fi 6', wifiBands: ['2.4', '5'], maxClients: 100, poeDrawW: 13, poeRequires: 'af', rackMountable: false,
  }, 'Illustrative PoE draw (13 W). Real APs differ — verify on the datasheet.'),
  demo('demo-rack-42u', 'rack', '42U floor-standing rack', { totalU: 42, widthMm: 600, depthMm: 1000, rackMountable: false }),
  demo('demo-rack-12u', 'rack', '12U wall-mount rack', { totalU: 12, widthMm: 600, depthMm: 450, rackMountable: false }),
  demo('demo-pp-24', 'patch-panel', '24-port 1U Cat6 patch panel', { rackMountable: true, rackU: 1, patchPorts: 24 }),
];
