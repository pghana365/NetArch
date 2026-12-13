import type { Criteria } from './matching.ts';
import type { ProjectSettings, ProductCategory, Requirement } from './types.ts';
import { reqBool, reqNumber, reqText } from './requirements.ts';

// The catalog checks one unit. The planner distributes the actual loads across floors and switches.
export function projectCriteria(category: ProductCategory, reqs: Requirement[], s: ProjectSettings, single = true, coverageCount = 0): Criteria {
  const c: Criteria = { category, priorities: {}, currency: s.currency };
  const num = (key: string) => reqNumber(reqs, key)?.value;
  const text = (key: string) => reqText(reqs, key)?.trim();
  const list = (key: string) => text(key)?.split(/[,;]/).map(v => v.trim()).filter(Boolean);
  c.manufacturers = list('pref.manufacturer');
  c.excludeManufacturers = list('pref.exclude');
  c.priorities.manufacturers = reqs.some(r => r.key === 'pref.manufacturer' && r.status === 'accepted' && r.priority === 'mandatory') ? 'mandatory' : 'preferred';
  c.maxPrice = num('budget.component-max');
  if (!reqNumber(reqs, 'budget.component-max')?.mandatory) c.priorities.maxPrice = 'preferred';
  const clients = num('endpoints.wireless-clients');
  const coverage = clients || reqBool(reqs, 'tech.wifi-coverage') ? coverageCount : 0;
  const aps = num('equipment.access-point') ?? (Math.max(coverage, Math.ceil((clients ?? 0) / s.clientsPerAp)) || undefined);
  if (category === 'switch') {
    c.managed = true;
    c.vlan = reqBool(reqs, 'tech.segmentation') || reqBool(reqs, 'tech.guest-network') || undefined;
    c.minUplinks = num('tech.uplinks') ?? 1;
    c.minUplinkSpeedMbps = num('tech.uplink-mbps');
    c.minSwitchingGbps = num('tech.switching-gbps');
    c.rackMountable = reqBool(reqs, 'tech.rack-switch') || undefined;
    if (single) {
      const wired = ['desktop','laptop','printer','ip-camera','voip-phone','server','other']
        .reduce((sum, key) => sum + (num('endpoints.' + key) ?? 0), 0);
      const expansion = num('tech.expansion-percent') ?? s.expansionPercent;
      c.minAccessPorts = Math.ceil((wired + (aps ?? 0)) * (100 + expansion) / 100) || undefined;
      const cameras = num('endpoints.ip-camera') ?? 0, phones = num('endpoints.voip-phone') ?? 0;
      c.minPoePorts = cameras + phones + (aps ?? 0) || undefined;
      c.poe = !!c.minPoePorts || reqBool(reqs, 'tech.poe') || undefined;
      const loads = [[cameras, num('endpoint.ip-camera.poeW')], [phones, num('endpoint.voip-phone.poeW')],
        [aps ?? 0, num('tech.ap-watts')]] as const;
      c.unknownLoad = loads.some(([count, watts]) => count > 0 && watts == null);
      c.minPoeBudgetW = loads.reduce((sum, [count, watts]) => sum + count * (watts ?? 0), 0) || undefined;
    }
  }
  if (category === 'access-point') {
    c.wifiStandard = text('tech.wifi-standard');
    c.bands = list('tech.bands');
    c.minClients = clients ? Math.ceil(clients / Math.max(1, aps ?? 1)) : undefined;
    c.poweredByPoe = reqBool(reqs, 'tech.poe') || undefined;
    c.standalone = reqBool(reqs, 'tech.standalone') || undefined;
    c.controllerFamily = text('tech.controller');
    c.maxDrawW = num('tech.ap-watts');
  }
  if (category === 'controller') { c.minAps = aps; c.controllerFamily = text('tech.controller'); }
  if (category === 'ups') c.minOutputW = num('tech.ups-watts');
  if (category === 'router' || category === 'firewall') {
    c.minThroughputMbps = num('tech.internet-mbps');
    c.minPorts = num('tech.interfaces');
    c.minWanPorts = num('tech.wan') ?? 1;
    if (category === 'router') c.layer3 = true;
    else {
      c.minInspectionMbps = num('tech.inspection');
      c.minSessions = num('tech.sessions');
      c.vpn = reqBool(reqs, 'tech.vpn') || undefined;
    }
  }
  return c;
}
