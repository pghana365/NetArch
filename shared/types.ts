// Shared domain model. Used by the server (persistence, reports) and the client (UI, live engine).

export type Pt = { x: number; y: number };

/** Where a piece of information comes from. Used everywhere to keep the UI honest. */
export type Provenance = 'technician' | 'calculated' | 'measured' | 'generated' | 'ai' | 'assumption' | 'unverified';

// ---------- Project ----------
export type CableType = 'cat5e' | 'cat6' | 'cat6a' | 'fiber-mm' | 'fiber-sm';

export interface ProjectSettings {
  /** Planning assumptions. All editable, all reported as assumptions. */
  expansionPercent: number; // spare ports target
  apCoverageAreaM2: number; // area one AP is assumed to cover (planning assumption, NOT measured)
  clientsPerAp: number; // planning assumption for capacity
  rssiThresholdDbm: number; // weak-coverage threshold for survey analysis
  surveyInterpolationRadiusM: number;
  cableSlackFactor: number; // multiplies routed length
  serviceLoopM: number; // added per cable end
  dropHeightM: number; // vertical drop per end (ceiling/rack to device)
  defaultRackU: number;
  copperMaxM: number;
  /** Cable price per metre by type (technician-provided). Missing => cost unknown. */
  cablePricePerM: Partial<Record<CableType, number>>;
  currency: string;
  installationBudget: number | null;
  hardwareBudget: number | null;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  expansionPercent: 20,
  apCoverageAreaM2: 150,
  clientsPerAp: 25,
  rssiThresholdDbm: -67,
  surveyInterpolationRadiusM: 8,
  cableSlackFactor: 1.15,
  serviceLoopM: 3,
  dropHeightM: 3,
  defaultRackU: 42,
  copperMaxM: 90,
  cablePricePerM: {},
  currency: 'INR',
  installationBudget: null,
  hardwareBudget: null,
};

export interface Project {
  id: string;
  name: string;
  organization: string;
  description: string;
  budget: number | null;
  location: string;
  existingInfrastructure: string;
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

export interface Building {
  id: string;
  projectId: string;
  name: string;
  buildingType: string;
  floorCount: number;
  info: string;
}

export interface FileRef {
  originalName: string;
  storedName: string;
  mime: string;
  size: number;
}

export interface FloorAlignment {
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
}

export interface Span {
  a: Pt; b: Pt; meters: number;
  reference?: string; method?: string; measuredOn?: string;
}
export type FloorRevision = Omit<Floor, 'history'> & {
  archivedAt: string; rooms: Room[]; restrictions: Annotation[];
};

export interface Floor {
  id: string;
  projectId: string;
  buildingId: string;
  name: string;
  level: number;
  file: FileRef | null;
  /** raster image shown on canvas (original for PNG/JPG, client-rendered page for PDF) */
  previewName: string | null;
  widthPx: number;
  heightPx: number;
  /** canvas px per metre. null = not calibrated */
  pxPerM: number | null;
  scaleSource: 'calibrated' | null;
  calibration: Span | null;
  checks?: Span[];
  history?: FloorRevision[];
  floorHeightM: number;
  alignment: FloorAlignment;
}

export type RoomType = 'classroom' | 'laboratory' | 'office' | 'equipment' | 'server-room' | 'corridor' | 'common' | 'storage' | 'other';

export interface Room {
  id: string;
  projectId: string;
  floorId: string;
  name: string;
  roomType: RoomType;
  geometry: { type: 'rect'; x: number; y: number; w: number; h: number };
  constraints: { noInstall: boolean; notes: string };
  source: 'technician'; // auto-detection is not implemented; rooms are drawn manually
}

export type AnnotationKind = 'restricted' | 'tray' | 'conduit' | 'riser' | 'existing-route';
export interface Annotation {
  id: string;
  projectId: string;
  floorId: string;
  kind: AnnotationKind;
  label: string;
  reference?: string; capacity?: number; shaft?: string;
  points: Pt[]; // restricted: polygon; tray/conduit/existing-route: polyline; riser: single point
}

// ---------- Catalog ----------
export type ProductCategory = 'controller' | 'ups' | 'switch' | 'router' | 'firewall' | 'access-point' | 'server' | 'rack' | 'patch-panel' | 'cable' | 'fiber' | 'accessory';
export type PoeClass = 'none' | 'af' | 'at' | 'bt'; // 802.3af / at / bt
export type PortRole = 'access' | 'uplink' | 'wan' | 'lan' | 'mgmt';
export interface PortGroup {
  count: number;
  media: 'copper' | 'fiber';
  speedMbps: number;
  poe: PoeClass; // max PoE class supplied
  role: PortRole;
}
export interface ProductSpecs {
  vlan?: boolean | null;
  vpn?: boolean | null;
  inspectionMbps?: number | null;
  maxSessions?: number | null;
  controllerRequired?: boolean | null;
  controllerFamily?: string | null;
  maxAps?: number | null;
  outputW?: number | null;
  outputVA?: number | null;
  portGroups?: PortGroup[];
  managed?: boolean | null;
  layer3?: boolean | null;
  poeBudgetW?: number | null;
  switchingCapacityGbps?: number | null;
  throughputMbps?: number | null; // router/firewall
  rackMountable?: boolean | null;
  rackU?: number | null; // height of the equipment
  totalU?: number | null; // for racks
  widthMm?: number | null;
  weightKg?: number | null;
  depthMm?: number | null;
  heightMm?: number | null;
  powerW?: number | null; // max electrical power draw
  poeDrawW?: number | null; // PoE power the device draws from the switch
  poeRequires?: PoeClass | null;
  wifiStandard?: string | null;
  wifiBands?: string[] | null;
  maxClients?: number | null;
  patchPorts?: number | null;
}
export interface ProductPrice {
  amount: number;
  currency: string;
  source: string; // e.g. URL or "quote #123"
  sourceType: 'manufacturer' | 'retailer' | 'quote' | 'technician';
  verifiedOn: string; // ISO date
}
export interface Product {
  description?: string;
  specSource?: string | null;
  availabilitySource?: string | null;
  availabilityChecked?: string | null;
  id: string;
  manufacturer: string;
  model: string;
  sku: string;
  category: ProductCategory;
  specs: ProductSpecs;
  compatibility: string;
  officialUrl: string | null;
  datasheetUrl: string | null;
  price: ProductPrice | null;
  availability: 'in-stock' | 'out-of-stock' | 'unknown';
  warranty: string | null;
  lastVerified: string | null;
  /** 'demo' = illustrative generic profile, NOT a real product. 'verified' = checked against manufacturer data. */
  verification: 'demo' | 'unverified' | 'verified';
  notes: string;
}

// ---------- Requirements ----------
export type RequirementCategory = 'endpoints' | 'equipment' | 'technical' | 'preferences' | 'constraints' | 'budget';
export interface RequirementDef {
  key: string;
  label: string;
  category: RequirementCategory;
  valueType: 'number' | 'text' | 'boolean';
  unit?: string;
  /** can the technician mark it as fixed quantity vs estimate */
  quantity?: boolean;
  help?: string;
}
export interface Requirement {
  id: string;
  projectId: string;
  key: string;
  description: string;
  value: number | string | boolean | null;
  priority: 'mandatory' | 'preferred';
  quantityKind: 'fixed' | 'estimate' | null;
  source: 'technician' | 'ai' | 'keyword';
  status: 'accepted' | 'candidate';
  floorId: string | null;
}

// ---------- Design ----------
export type DeviceType = 'controller' | 'ups' | 'internet' | 'router' | 'firewall' | 'switch' | 'access-point' | 'server' | 'patch-panel' | 'endpoint';
export type EndpointKind = 'desktop' | 'laptop' | 'printer' | 'ip-camera' | 'voip-phone' | 'other';
export interface Device {
  id: string;
  projectId: string;
  name: string;
  type: DeviceType;
  endpointKind?: EndpointKind;
  role?: 'core' | 'access' | 'edge' | null;
  productId: string | null;
  manufacturer: string;
  model: string;
  sku: string;
  quantity: number; // endpoints: number of units represented by this record; others: 1
  quantitySource: 'fixed' | 'estimate' | 'calculated' | 'technician';
  floorId: string | null;
  x: number;
  y: number;
  status: 'proposed' | 'existing' | 'reuse';
  origin: 'generated' | 'manual' | 'modified';
  poePowered: boolean;
  powerDrawW: number | null; // technician-provided PoE draw per unit (overrides product)
  networkIds: string[];
  logicalPos?: Pt | null;
  notes: string;
  /** spec overrides when no catalog product is selected */
  customSpecs?: ProductSpecs | null;
}

export type ConnectionPurpose = 'wan' | 'uplink' | 'access' | 'server' | 'inter-floor' | 'management' | 'other';
export interface Connection {
  id: string;
  projectId: string;
  aDeviceId: string;
  bDeviceId: string;
  /** number of parallel cables/ports (endpoint groups use >1) */
  count: number;
  aPorts: number[]; // 1-based port indexes, length == count when fully assigned
  bPorts: number[];
  cableType: CableType | null;
  cableTypeSource: 'technician' | 'suggested';
  cableRationale: string;
  mediaPref: 'fiber' | 'copper' | null;
  pathIds?: string[]; shaft?: string; routeProof?: string;
  preOverrideM?: number | null; // First displayed estimate per cable. Null records an unavailable baseline.
  lengthOverrideM: number | null; // technician-measured/entered length per cable
  purpose: ConnectionPurpose;
  status: 'planned' | 'existing' | 'installed';
  notes: string;
}

export interface Rack {
  id: string;
  projectId: string;
  name: string;
  productId: string | null;
  totalU: number;
  widthMm: number;
  depthMm: number;
  floorId: string | null;
  x: number;
  y: number;
  reference?: string; positionKnown?: boolean;
  clearanceMm?: number; maxKg?: number; supplyW?: number; coolingW?: number;
  items: { face?: 'front' | 'rear'; deviceId: string; uStart: number }[]; // uStart = lowest U occupied, 1 = bottom
  origin: 'generated' | 'manual';
}

export interface LogicalNetwork {
  id: string;
  projectId: string;
  name: string;
  vlanId: number | null;
  subnet: string;
  gateway: string;
  purpose: string;
  assumption: string; // why these numbers were chosen
  origin: 'generated' | 'technician';
}

// ---------- Wi-Fi survey ----------
export interface Measurement {
  x: number; // plan-image px
  y: number;
  rssi: number;
  band?: '2.4' | '5' | '6' | null;
  channel?: number | null;
  ssid?: string | null;
  bssid?: string | null;
  timestamp?: string | null;
}
export interface ObservedAp {
  name: string;
  x: number;
  y: number;
  band?: string | null;
  channel?: number | null;
}
export interface SurveyAlignment {
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
}
export interface ImageInterpretation {
  legend: 'warm-strong' | 'cool-strong';
  cols: number;
  rows: number;
  /** class per cell in image pixel space: S strong / M medium / W weak / N no data */
  cells: string;
  imageW: number;
  imageH: number;
  note: string;
}
export type SurveySourceType = 'structured-csv' | 'structured-json' | 'heatmap-image' | 'pdf-report' | 'unsupported';
export interface Survey {
  id: string;
  projectId: string;
  floorId: string;
  name: string;
  sourceType: SurveySourceType;
  file: FileRef | null;
  frame?: { plan: string | null; width: number; height: number; pixelsPerMetre: number | null };
  measurements: Measurement[];
  observedAps: ObservedAp[];
  imageW: number;
  imageH: number;
  alignment: SurveyAlignment;
  interpretation: ImageInterpretation | null;
  parseNotes: string[];
  synthetic: boolean; // true only for clearly-labelled demonstration data
  notes: string;
  createdAt: string;
}

// ---------- Validation ----------
export type ValidationStatus = 'pass' | 'warning' | 'fail' | 'unverified';
export interface ValidationResult {
  id: string;
  rule: string;
  category: 'hardware' | 'connectivity' | 'power' | 'physical' | 'wifi' | 'budget' | 'expansion' | 'overall';
  status: ValidationStatus;
  title: string;
  description: string;
  affected: { kind: 'device' | 'connection' | 'rack' | 'floor' | 'project'; id: string }[];
  recommendation: string;
}

export interface ProjectBundle {
  project: Project;
  building: Building | null;
  floors: Floor[];
  rooms: Room[];
  annotations: Annotation[];
  devices: Device[];
  connections: Connection[];
  racks: Rack[];
  networks: LogicalNetwork[];
  requirements: Requirement[];
  surveys: Survey[];
}

export const COLLECTION_NAMES = ['rooms', 'annotations', 'devices', 'connections', 'racks', 'networks', 'requirements'] as const;
export type CollectionName = (typeof COLLECTION_NAMES)[number];
