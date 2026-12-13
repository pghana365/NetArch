import { validLink, checkedDate, verifiedSpecs } from '../shared/evidence.ts';
import { z } from 'zod';

const num = z.number().finite();
const id = z.string().min(1).max(64);
const str = (max = 2000) => z.string().max(max);
const pt = z.object({ x: num, y: num });
const url = z.string().max(2000).refine(validLink, 'Enter a valid HTTP(S) URL without credentials').nullable();
const checked = z.string().refine(checkedDate, 'Enter a valid verification date through today (YYYY-MM-DD)');
const poe = z.enum(['none', 'af', 'at', 'bt']);

export const portGroupS = z.object({
  count: z.number().int().min(1).max(2000), media: z.enum(['copper', 'fiber']), speedMbps: z.number().positive().max(1_000_000), poe, role: z.enum(['access', 'uplink', 'wan', 'lan', 'mgmt']),
});
const nn = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional();
export const specsS = z.object({
  vlan: nn(z.boolean()), vpn: nn(z.boolean()), inspectionMbps: nn(num.positive()), maxSessions: nn(num.int().positive()),
  controllerRequired: nn(z.boolean()), controllerFamily: nn(str(200)), maxAps: nn(num.int().positive()),
  outputW: nn(num.positive()), outputVA: nn(num.positive()),
  portGroups: z.array(portGroupS).max(40).optional(),
  managed: nn(z.boolean()), layer3: nn(z.boolean()), poeBudgetW: nn(num.min(0)), switchingCapacityGbps: nn(num.min(0)), throughputMbps: nn(num.min(0)),
  rackMountable: nn(z.boolean()), rackU: nn(num.min(0).max(100)), totalU: nn(num.int().min(1).max(100)), widthMm: nn(num.min(0)), weightKg: nn(num.positive()), depthMm: nn(num.min(0)), heightMm: nn(num.min(0)),
  powerW: nn(num.min(0)), poeDrawW: nn(num.min(0)), poeRequires: nn(poe), wifiStandard: nn(str(40)), wifiBands: nn(z.array(z.enum(['2.4','5','6','60'])).max(4)), maxClients: nn(num.min(0)), patchPorts: nn(num.min(0)),
});

export const settingsS = z.object({
  expansionPercent: num.min(0).max(500), apCoverageAreaM2: num.positive().max(100000), clientsPerAp: num.positive().max(10000), rssiThresholdDbm: num.min(-120).max(0),
  surveyInterpolationRadiusM: num.positive().max(1000), cableSlackFactor: num.min(1).max(5), serviceLoopM: num.min(0).max(100), dropHeightM: num.min(0).max(100),
  defaultRackU: num.int().min(1).max(100), copperMaxM: num.positive().max(1000),
  cablePricePerM: z.record(z.string(), num.min(0)), currency: z.string().min(1).max(8),
  installationBudget: num.min(0).nullable(), hardwareBudget: num.min(0).nullable(),
});

export const projectInS = z.object({
  name: str(200).min(1), organization: str(200).default(''), description: str(5000).default(''), budget: num.min(0).nullable().default(null),
  location: str(500).default(''), existingInfrastructure: str(5000).default(''), settings: settingsS.optional(),
  building: z.object({ name: str(200).default(''), buildingType: str(100).default(''), floorCount: z.number().int().min(1).max(200).default(1), info: str(5000).default('') }).optional(),
});

const span = z.object({
  reference: str(240).trim().optional(), method: str(120).trim().optional(), measuredOn: checked.optional(),
  a: pt, b: pt, meters: num.positive(), unit: z.literal('m').optional(),
});

export const floorPatchS = z.object({
  name: str(100).min(1).optional(), level: z.number().int().min(-20).max(200).optional(), pxPerM: num.positive().nullable().optional(),
  scaleSource: z.enum(['calibrated']).nullable().optional(), calibration: span.nullable().optional(),
  dimensionCheck: span.extend({ reference: str(240).trim().min(1), method: str(120).trim().min(1), measuredOn: checked }).optional(),
  floorHeightM: num.positive().max(30).optional(),
  alignment: z.object({ x: num, y: num, scale: num.positive().max(100), rotationDeg: num.min(-360).max(360), opacity: num.min(0).max(1) }).optional(),
});

export const roomS = z.object({
  id, projectId: id, floorId: id, name: str(200), roomType: z.enum(['classroom', 'laboratory', 'office', 'equipment', 'server-room', 'corridor', 'common', 'storage', 'other']),
  geometry: z.object({ type: z.literal('rect'), x: num, y: num, w: num.min(0), h: num.min(0) }),
  constraints: z.object({ noInstall: z.boolean(), notes: str() }), source: z.literal('technician'),
});
export const annotationS = z.object({ id, projectId: id, floorId: id, kind: z.enum(['restricted', 'tray', 'conduit', 'riser', 'existing-route']), label: str(200), reference: str(240).optional(), capacity: num.int().positive().optional(), shaft: str(64).optional(), points: z.array(pt).max(500) });

export const deviceS = z.object({
  id, projectId: id, name: str(100).min(1), type: z.enum(['controller', 'ups', 'internet', 'router', 'firewall', 'switch', 'access-point', 'server', 'patch-panel', 'endpoint']),
  endpointKind: z.enum(['desktop', 'laptop', 'printer', 'ip-camera', 'voip-phone', 'other']).optional(), role: z.enum(['core', 'access', 'edge']).nullable().optional(),
  productId: id.nullable(), manufacturer: str(200), model: str(300), sku: str(200), quantity: z.number().int().min(1).max(100000),
  quantitySource: z.enum(['fixed', 'estimate', 'calculated', 'technician']), floorId: id.nullable(), x: num, y: num,
  status: z.enum(['proposed', 'existing', 'reuse']), origin: z.enum(['generated', 'manual', 'modified']), poePowered: z.boolean(), powerDrawW: num.min(0).max(1000).nullable(),
  networkIds: z.array(id).max(50), logicalPos: pt.nullable().optional(), notes: str(), customSpecs: specsS.nullable().optional(),
});

export const connectionS = z.object({
  id, projectId: id, aDeviceId: id, bDeviceId: id, count: z.number().int().min(1).max(10000), aPorts: z.array(z.number().int().min(1).max(10000)).max(10000), bPorts: z.array(z.number().int().min(1).max(10000)).max(10000),
  cableType: z.enum(['cat5e', 'cat6', 'cat6a', 'fiber-mm', 'fiber-sm']).nullable(), cableTypeSource: z.enum(['technician', 'suggested']), cableRationale: str(), mediaPref: z.enum(['fiber', 'copper']).nullable(),
  pathIds: z.array(id).max(30).refine(ids => new Set(ids).size === ids.length).optional(), shaft: str(64).optional(), routeProof: str(1000000).optional(),
  preOverrideM: num.min(0).nullable().optional(),
  lengthOverrideM: num.min(0).max(100000).nullable(), purpose: z.enum(['wan', 'uplink', 'access', 'server', 'inter-floor', 'management', 'other']), status: z.enum(['planned', 'existing', 'installed']), notes: str(),
});

export const rackS = z.object({
  id, projectId: id, name: str(100).min(1), productId: id.nullable(), totalU: z.number().int().min(1).max(100), widthMm: num.min(0), depthMm: num.min(0), floorId: id.nullable(), x: num, y: num,
  reference: str(240).optional(), positionKnown: z.boolean().optional(), clearanceMm: num.min(0).optional(), maxKg: num.positive().optional(), supplyW: num.positive().optional(), coolingW: num.positive().optional(),
  items: z.array(z.object({ face: z.enum(['front','rear']).optional(), deviceId: id, uStart: z.number().int().min(-100).max(200) })).max(200), origin: z.enum(['generated', 'manual']),
});

export const networkS = z.object({
  id, projectId: id, name: str(100).min(1), vlanId: z.number().int().min(1).max(4094).nullable(), subnet: str(64), gateway: str(64), purpose: str(), assumption: str(), origin: z.enum(['generated', 'technician']),
});

export const requirementS = z.object({
  id, projectId: id, key: str(100).min(1), description: str(), value: z.union([num, str(), z.boolean()]).nullable(), priority: z.enum(['mandatory', 'preferred']),
  quantityKind: z.enum(['fixed', 'estimate']).nullable(), source: z.enum(['technician', 'ai', 'keyword']), status: z.enum(['accepted', 'candidate']), floorId: id.nullable(),
});

export const collectionSchemas = {
  rooms: roomS, annotations: annotationS, devices: deviceS, connections: connectionS, racks: rackS, networks: networkS, requirements: requirementS,
} as const;

export const productS = z.object({
  description: str().optional(), specSource: url.optional(), availabilitySource: str(500).nullable().optional(),
  availabilityChecked: checked.nullable().optional(),
  id: id.optional(), manufacturer: str(200).trim().min(1), model: str(300).trim().min(1), sku: str(200).default(''),
  category: z.enum(['controller', 'ups', 'switch', 'router', 'firewall', 'access-point', 'server', 'rack', 'patch-panel', 'cable', 'fiber', 'accessory']),
  specs: specsS.default({}), compatibility: str().default(''), officialUrl: url.default(null), datasheetUrl: url.default(null),
  price: z.object({ amount: num.positive(), currency: z.string().regex(/^[A-Z]{3}$/), source: str(500).trim().min(1), sourceType: z.enum(['manufacturer', 'retailer', 'quote', 'technician']), verifiedOn: checked }).nullable().default(null),
  availability: z.enum(['in-stock', 'out-of-stock', 'unknown']).default('unknown'), warranty: str(300).nullable().default(null), lastVerified: checked.nullable().default(null),
  verification: z.enum(['demo', 'unverified', 'verified']).default('unverified'), notes: str().default(''),
}).superRefine((p, ctx) => {
  if (p.specs.portGroups?.some(g => g.media === 'fiber' && g.poe !== 'none'))
    ctx.addIssue({ code: 'custom', message: 'Optical ports cannot deliver PoE.' });
  if (p.verification === 'verified' && !verifiedSpecs(p))
    ctx.addIssue({ code: 'custom', message: 'Verification requires SKU, manufacturer page, datasheet, specification source, recorded specifications and check date.' });
  if (p.availability !== 'unknown' && (!p.availabilitySource?.trim() || !p.availabilityChecked))
    ctx.addIssue({ code: 'custom', message: 'Availability needs a dated source.' });
  if (p.verification === 'demo' && (p.price || p.availability !== 'unknown'))
    ctx.addIssue({ code: 'custom', message: 'Demo profiles cannot carry commercial prices or stock claims.' });
});

export const surveyPatchS = z.object({
  name: str(200).min(1).optional(), notes: str().optional(),
  alignment: z.object({ x: num, y: num, scale: num.positive().max(1000), rotationDeg: num.min(-360).max(360), opacity: num.min(0).max(1) }).optional(),
  interpretation: z.object({ legend: z.enum(['warm-strong', 'cool-strong']), cols: z.number().int().min(1).max(500), rows: z.number().int().min(1).max(500), cells: z.string().max(250000).regex(/^[SMWN]*$/), imageW: num, imageH: num, note: str() }).nullable().optional(),
});
