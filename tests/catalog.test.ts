import { describe, expect, it } from 'vitest';
import { DEMO_CATALOG } from '../shared/catalog-seed.ts';
import { DEFAULT_SETTINGS, type Device, type Product } from '../shared/types.ts';
import { productS } from '../server/schemas.ts';
import { recommend, evaluate } from '../shared/matching.ts';
import { projectCriteria } from '../shared/project-criteria.ts';
import { newRequirement } from '../shared/requirements.ts';
import { costReport } from '../shared/cabling.ts';
import { toProductMap } from '../shared/ports.ts';
import { validate } from '../shared/validation.ts';

// Ephemeral validation fixtures only. Reserved .invalid addresses never enter the application catalog.
const fixture: Product = {
  ...DEMO_CATALOG[0], id: 'test', manufacturer: 'TEST ONLY', model: 'fixture', sku: 'fixture',
  officialUrl: 'https://test.invalid/product', datasheetUrl: 'https://test.invalid/data',
  specSource: 'https://test.invalid/spec', verification: 'verified', lastVerified: '2025-01-01',
  price: { amount: 1, currency: 'INR', source: 'unit test', sourceType: 'quote', verifiedOn: '2025-01-01' },
};
const sw: Device = { id: 'sw', projectId: 'p', name: 'S', type: 'switch', productId: fixture.id, manufacturer: '', model: '', sku: '',
  quantity: 1, quantitySource: 'technician', floorId: null, x: 0, y: 0, status: 'proposed', origin: 'manual', poePowered: false,
  powerDrawW: null, networkIds: [], notes: '' };
const req = (key: string, value: number | boolean | string) => newRequirement('p', key, value);
const settings = DEFAULT_SETTINGS;

describe('catalog evidence and compatibility', () => {
  it('requires manufacturer evidence and real calendar dates for declarations', () => {
    expect(productS.safeParse(fixture).success).toBe(true);
    for (const patch of [{ officialUrl: null }, { officialUrl: 'javascript:bad' }, { datasheetUrl: 'https://' },
      { specSource: null }, { sku: ' ' }, { lastVerified: '2025-02-30' }, { availability: 'in-stock' },
      { price: { ...fixture.price, source: ' ' } }, { price: { ...fixture.price, verifiedOn: 'invalid' } }])
      expect(productS.safeParse({ ...fixture, ...patch }).success).toBe(false);
  });

  it('keeps demos, unevidenced records and missing specs out of commercial picks', () => {
    const result = recommend([...DEMO_CATALOG, { ...fixture, verification: 'unverified' }, { ...fixture, specs: {} }],
      { category: 'switch', priorities: {} });
    expect(result.qualified).toEqual([]);
    expect(result.picks.overall.match).toBeNull();
    expect(result.unconfirmed.length).toBeGreaterThan(1);
  });

  it('combines endpoint expansion, uplink speed, VLAN and PoE requirements', () => {
    const rules = projectCriteria('switch', [req('endpoints.desktop', 16), req('endpoints.ip-camera', 4),
      req('endpoint.ip-camera.poeW', 12), req('tech.segmentation', true), req('tech.uplink-mbps', 10000)], settings);
    expect(rules).toMatchObject({ minAccessPorts: 24, minPoePorts: 4, minPoeBudgetW: 48, vlan: true });
    expect(evaluate(fixture, rules).unconfirmed).toBe(true);
    const p = { ...fixture, specs: { ...fixture.specs, vlan: true } };
    expect(evaluate(p, rules).qualified).toBe(true);
    expect(evaluate(p, { ...rules, minUplinkSpeedMbps: 25000 }).qualified).toBe(false);
    expect(evaluate(p, { ...rules, minPoeClass: 'bt' }).qualified).toBe(false);
    expect(evaluate(p, projectCriteria('switch', [req('endpoints.ip-camera', 2)], settings)).unconfirmed).toBe(true);
  });

  it('does not count slow ports against a combined gigabit and port-count requirement', () => {
    const [access] = fixture.specs.portGroups!;
    const p = { ...fixture, specs: { ...fixture.specs, portGroups: [{ ...access, count: 1 }, { ...access, speedMbps: 100 }] } };
    expect(evaluate(p, { category: 'switch', minAccessPorts: 2, minPortSpeedMbps: 1000, priorities: {} }).qualified).toBe(false);
  });

  it('checks radio bands, client load, controller needs and security inspection independently', () => {
    const c = projectCriteria('access-point', [req('tech.bands', '5,6'), req('endpoints.wireless-clients', 40),
      req('equipment.access-point', 2), req('tech.standalone', true)], settings);
    expect(c.minClients).toBe(20);
    const radio = { ...fixture, category: 'access-point' as const, specs: { ...DEMO_CATALOG.find(p => p.category === 'access-point')!.specs, controllerRequired: true } };
    expect(evaluate(radio, c).disqualifiedBy).toHaveLength(2);
    const powered = projectCriteria('access-point', [req('tech.poe', true), req('endpoints.wireless-clients', 40)], settings, true, 10);
    expect(powered.minClients).toBe(4);
    expect(evaluate({ ...radio, specs: { ...radio.specs, poeRequires: 'none', powerW: 10 } }, powered).disqualifiedBy).toHaveLength(1);
    const edge = projectCriteria('firewall', [req('tech.internet-mbps', 100), req('tech.vpn', true), req('tech.inspection', 200)], settings);
    const firewall = { ...fixture, category: 'firewall' as const, specs: DEMO_CATALOG.find(p => p.category === 'firewall')!.specs };
    expect(evaluate(firewall, edge).unconfirmed).toBe(true);
    expect(evaluate({ ...firewall, specs: { ...firewall.specs, vpn: true, inspectionMbps: 200 } }, edge).qualified).toBe(true);
  });

  it('excludes estimates and different currencies from cost and price rankings', () => {
    const costs = (p: Product) => costReport([sw], [], [], [], [], toProductMap([p]), settings, null);
    expect(costs(fixture).hardwareTotal).toBe(1);
    for (const price of [{ ...fixture.price!, currency: 'USD' }, { ...fixture.price!, sourceType: 'technician' as const }]) {
      const p = { ...fixture, price };
      expect(costs(p).complete).toBe(false);
      expect(recommend([p], { category: 'switch', currency: 'INR', priorities: {} }).picks.budget.match).toBeNull();
    }
  });

  it('flags media, speed and PoE class conflicts on assigned ports', () => {
    const ap: Device = { ...sw, id: 'ap', type: 'access-point', productId: null, poePowered: true,
      customSpecs: { poeRequires: 'bt', poeDrawW: 30, portGroups: [{ count: 1, role: 'lan', speedMbps: 2500, media: 'fiber', poe: 'none' }] } };
    const results = validate({ settings, budget: null, catalog: [fixture], devices: [sw, ap], requirements: [], surveys: [], floors: [], rooms: [], racks: [], annotations: [],
      connections: [{ id: 'link', projectId: 'p', aDeviceId: 'sw', bDeviceId: 'ap', count: 1, aPorts: [1], bPorts: [1], cableType: 'cat6', cableTypeSource: 'suggested', cableRationale: '', mediaPref: null, lengthOverrideM: null, purpose: 'access', status: 'planned', notes: '' }] });
    expect(results.map(r => r.rule)).toEqual(expect.arrayContaining(['CN-PEER-MEDIA', 'CN-SPEED', 'PW-PORT']));
    expect(results.some(r => r.category === 'power' && r.status === 'pass')).toBe(false);
  });
});
