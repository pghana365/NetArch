import { spanDifference } from './planEvidence.ts';
import { statusOf, captureEvidence, reviewDate } from './evidence.ts';
import type { Product, ProjectBundle, ValidationResult } from './types.ts';
import { baselineLabel, CABLE_LABEL, buildEquipmentList, costReport, estimateLength, type CostReport, type EquipmentLine } from './cabling.ts';
import { poeReports, portTable, portsOf, speedLabel, toProductMap, POE_LABEL, type PoeReport } from './ports.ts';
import { rackSummary, type RackSummary } from './racks.ts';
import { summarize, validate } from './validation.ts';
import { matchesFloor, analyzeSurvey, interpretationStats, recommendAps, recommendFromInterpretation, type Analysis, type ApRecommendation } from './wifi.ts';
import { round } from './geometry.ts';

export type Row = (string | number)[];
export interface Table { title: string; columns: string[]; rows: Row[]; note?: string }

export function formatPorts(ports: number[], labels: string[]): string {
  if (!ports.length) return '—';
  const s = [...ports].sort((a, b) => a - b);
  const out: string[] = [];
  let start = s[0], prev = s[0];
  const flush = () => out.push(start === prev ? labels[start - 1] ?? String(start) : `${labels[start - 1] ?? start}–${labels[prev - 1] ?? prev}`);
  for (let i = 1; i < s.length; i++) { if (s[i] === prev + 1) { prev = s[i]; continue; } flush(); start = prev = s[i]; }
  flush();
  return out.join(', ');
}

export interface WifiFloorReport { floorId: string; floorName: string; surveys: { name: string; type: string; synthetic: boolean; points: number; note: string }[]; analysis: Analysis | null; recommendations: ApRecommendation[]; imageSummary: string | null }

export interface ReportModel {
  generatedAt: string;
  bundle: ProjectBundle;
  equipment: EquipmentLine[];
  cost: CostReport;
  validation: ValidationResult[];
  summary: ReturnType<typeof summarize>;
  evidence: Table;
  cableSchedule: Table;
  ports: Table[];
  poe: { report: PoeReport; name: string }[];
  racks: { rack: ProjectBundle['racks'][number]; summary: RackSummary }[];
  networks: Table;
  wifi: WifiFloorReport[];
  products: Map<string, Product>;
}

function evidenceTable(b: ProjectBundle, products: Map<string,Product>): Table {
  const rows: Row[] = [];
  const floor = (id: string|null) => b.floors.find(f=>f.id===id)?.name ?? 'unplaced';
  const ref = (value?: string) => value?.trim() || 'Missing reference';
  rows.push(['Building', b.building?.name || 'Unknown', 'Technician entry', b.building?.buildingType || 'Unknown', 'Confirm on site']);
  for (const floorRecord of b.floors) {
    const current = { ...floorRecord, archivedAt: '', rooms: b.rooms.filter(r=>r.floorId===floorRecord.id),
      restrictions: b.annotations.filter(a=>a.floorId===floorRecord.id && a.kind==='restricted') };
    for (const f of [...(floorRecord.history ?? []), current]) {
      const scope = f.name+' L'+f.level+' · '+(f.archivedAt ? 'Archived '+f.archivedAt : 'Current');
      const cal = f.calibration;
      rows.push(['Plan',scope,f.file?.originalName ?? 'No plan',f.file?.storedName ?? 'Blank canvas',
        f.widthPx+' x '+f.heightPx+' px · check revision and distortion']);
      rows.push(['Alignment',scope, f.previewName || 'No preview', JSON.stringify(f.alignment), 'Canvas pixels']);
      rows.push(['Scale',scope,ref(cal?.reference),f.pxPerM ? f.pxPerM+' px/m' : 'unknown',
        cal && f.pxPerM ? 'Technician entry · '+cal.meters+' m baseline · Unverified' : 'Unverified']);
      for (const span of [...(cal ? [cal] : []), ...(f.checks ?? [])]) {
        const result = spanDifference(f.pxPerM,span);
        rows.push([span===cal?'Baseline':'Independent span',scope,ref(span.reference),
          JSON.stringify([span.a,span.b])+' px', (span.method || 'Unknown method')+' · '+(span.measuredOn || 'undated')]);
        if (span!==cal) rows.push(['Dimension check',scope,ref(span.reference),
          'Independent '+span.meters+' m · calculated '+(result ? result.calculated+' m' : 'unknown'),
          'Calculated minus independent '+(result ? result.difference+' m' : 'unknown')+' · Unverified']);
      }
      for (const r of f.rooms) rows.push(['Room',scope+' / '+r.name,ref(r.constraints.notes),
        r.roomType+' · '+JSON.stringify(r.geometry)+' px','Technician drawing · '+(r.constraints.noInstall?'No installation':'No restriction recorded')]);
      for (const a of f.restrictions) a.points.forEach((point,i)=>rows.push(['Restricted',scope+' / '+a.label,
        ref(a.reference), JSON.stringify(point)+' px','Technician vertex '+(i+1)]));
    }
    rows.push(['Storey height',floorRecord.name,'Project setting',floorRecord.floorHeightM+' m','Assumption until field checked']);
  }
  for (const q of b.requirements) rows.push(['Requirement',q.key+(q.floorId?' / '+floor(q.floorId):''),q.source+' · '+q.description,
    String(q.value??'unknown'),q.status+' · '+(q.quantityKind??q.priority)]);
  for (const n of b.networks) rows.push(['Network',n.name,ref(n.assumption),n.subnet,n.origin+' · confirm configuration']);
  const selected = new Set<string>();
  for (const d of b.devices) {
    if (d.productId) selected.add(d.productId);
    rows.push(['Device',d.name,ref(d.notes),floor(d.floorId)+' · '+d.status+' · '+d.quantity+' unit(s)',
      d.origin+' · '+d.quantitySource+(d.powerDrawW!=null?' · entered '+d.powerDrawW+' W':'')+(d.customSpecs?' · custom specifications':'')]);
  }
  for (const a of b.annotations) rows.push([a.kind,floor(a.floorId)+' / '+a.label,ref(a.reference),
    a.kind==='restricted'?'No installation':(a.capacity??'unknown')+' cables','Technician drawing']);
  for (const c of b.connections) rows.push(['Cable group','C-'+c.id,ref(c.notes),
    c.lengthOverrideM==null?'See schedule':c.lengthOverrideM+' m entered per cable',c.status+' · verify length separately '+baselineLabel(c)]);
  for (const r of b.racks) {
    if (r.productId) selected.add(r.productId);
    rows.push(['Rack',r.name,ref(r.reference),
      (r.maxKg??'?')+' kg, supply '+(r.supplyW??'?')+' W, cooling '+(r.coolingW??'?')+' W',r.origin+' · confirm limits']);
  }
  for (const id of selected) {
    const p = products.get(id);
    if (!p) { rows.push(['Hardware',id,'Missing catalog entry','unknown','Unverified']); continue; }
    const name = p.manufacturer+' '+p.model;
    rows.push(['Hardware',name,p.specSource || 'Missing reference',p.lastVerified || 'unknown',statusOf(p)+' · '+reviewDate(p.lastVerified,365)]);
    if (p.price) rows.push(['Price',name,p.price.sourceType+' · '+p.price.source,p.price.verifiedOn,reviewDate(p.price.verifiedOn,30)]);
    if (p.availability!=='unknown') rows.push(['Stock',name,p.availabilitySource || 'Missing reference',
      p.availability+' · '+(p.availabilityChecked??'unknown'),reviewDate(p.availabilityChecked,30)]);
  }
  for (const s of b.surveys) {
    const f = b.floors.find(x=>x.id===s.floorId);
    const times = captureEvidence(s.measurements);
    if (s.parseNotes.length) rows.push(['Import notes',s.name,s.file?.originalName??'Missing file',s.parseNotes.join(' '),'Check rejected records']);
    const frame = !f || !s.frame ? 'frame unverified' : matchesFloor(s,f) ? 'frame matches' : 'frame mismatch';
    rows.push(['Wi-Fi',floor(s.floorId)+' / '+s.name,s.file?.originalName??'Missing file',
      s.measurements.length ? times.range : 'No structured readings',
      s.synthetic?'Synthetic':s.measurements.length ? times.status+' · '+frame+' · '+times.dated+'/'+s.measurements.length+' dated' : 'Reference only · '+frame]);
  }
  return {title:'Engineering evidence',columns:['Item','Scope','Source or field reference','Value or capture time','Basis and review'],rows,
    note:'Technician references are declarations. Confirm originals and revisions. Review prompts use 365 days for specifications and surveys, 30 days for prices and stock. Recheck after site changes regardless of age. Missing values remain unverified.'};
}

export function buildReport(bundle: ProjectBundle, catalog: Product[]): ReportModel {
  const products = toProductMap(catalog);
  const { project, devices, connections, floors, annotations, racks, rooms, surveys } = bundle;
  const s = project.settings;
  const name = (id: string) => devices.find((d) => d.id === id)?.name ?? '?';
  const validation = validate({ projectId: project.id, settings: s, budget: project.budget, floors, rooms, annotations, devices, connections, racks, networks: bundle.networks, requirements: bundle.requirements, surveys, catalog });

  const cableRows: Row[] = [];
  for (const c of connections) {
    const len = estimateLength(c, devices, floors, annotations, s, {rooms,racks});
    const labels = (id: string) => {
      const d = devices.find(x=>x.id===id);
      return d ? portsOf(d,products).map(p=>p.label) : [];
    };
    const la=labels(c.aDeviceId), lb=labels(c.bDeviceId);
    const type=c.cableType;
    const paths=len.route.ids.map(id=>annotations.find(p=>p.id===id)?.label || id).join(' / ');
    const parts=len.parts;
    for (let i=0; i<c.count; i++) cableRows.push([
      'C-'+c.id+'-'+(i+1),name(c.aDeviceId),la[c.aPorts[i]-1] ?? c.aPorts[i] ?? 'unknown',
      name(c.bDeviceId),lb[c.bPorts[i]-1] ?? c.bPorts[i] ?? 'unknown',
      type ? CABLE_LABEL[type] : 'unknown', type ? type.startsWith('fiber')?'fiber':'copper' : 'unknown',
      len.perCableM ?? 'unknown', len.source, len.route.status,c.status,c.purpose,c.cableTypeSource,
      ...(['horizontal','vertical','drops','loops','slack'] as const).map(k=>parts?round(parts[k],2):'unknown'),
      paths || 'none',[baselineLabel(c), ...len.assumptions].filter(Boolean).join(' ').trim(),
    ]);
  }
  const cableSchedule: Table = {
    title: 'Cable schedule',
    columns: ['ID','From','From port','To','To port','Cable','Media','Length (m)','Basis','Route','Installation','Purpose','Type source',
      'Horizontal (m)','Riser (m)','Drops (m)','Loops (m)','Slack (m)','Pathways','Assumptions'],
    rows: cableRows,
    note: 'One row per cable. Estimated lengths include horizontal slack, risers, drops and loops. Installation and route confirmation do not certify measured length.',
  };

  const ports: Table[] = devices.filter((d) => ['switch', 'router', 'firewall'].includes(d.type) && portsOf(d, products).length).map((d) => ({
    title: `Port allocation — ${d.name}`,
    columns: ['Port', 'Speed', 'Media', 'Role', 'PoE', 'Connected to', 'Remote port'],
    rows: portTable(d, devices, connections, products).map((r) => [r.port.label, speedLabel(r.port.speedMbps), r.port.media, r.port.role, POE_LABEL[r.port.poe], r.duplicate ? 'CONFLICT — see cable schedule' : r.peerName ?? '(free)', r.duplicate ? 'multiple' : r.peerPort ?? '']),
  }));

  const poe = poeReports(devices, connections, products).filter((r) => r.loads.length || r.budgetW != null).map((r) => ({ report: r, name: name(r.deviceId) }));

  const nets: Table = {
    title: 'Logical networks',
    columns: ['Network', 'VLAN', 'Subnet', 'Gateway', 'Purpose', 'Devices', 'Basis'],
    rows: bundle.networks.map((n) => [n.name, n.vlanId ?? '—', n.subnet, n.gateway, n.purpose, devices.filter((d) => d.networkIds.includes(n.id)).map((d) => d.name).join(', '), n.origin === 'generated' ? `ASSUMPTION: ${n.assumption}` : 'technician']),
  };

  const wifi: WifiFloorReport[] = floors.map((f) => {
    const fs = surveys.filter((x) => x.floorId === f.id);
    const structured = fs.filter((x) => !x.synthetic && x.measurements.length);
    const analysis = structured.length ? analyzeSurvey(structured[structured.length - 1], f, rooms, s) : null;
    const recs = analysis ? recommendAps(analysis, f, devices, structured[structured.length - 1].observedAps, s, bundle.requirements, floors.length) : [];
    const img = fs.find((x) => !x.synthetic && x.interpretation && x.frame && matchesFloor(x,f));
    if (img?.interpretation) recs.push(...recommendFromInterpretation(img.interpretation, img, f));
    const st = img?.interpretation ? interpretationStats(img.interpretation) : null;
    return {
      floorId: f.id, floorName: f.name, analysis, recommendations: recs,
      surveys: fs.map((x) => ({ name: x.name, type: x.sourceType, synthetic: x.synthetic, points: x.measurements.length, note: x.sourceType === 'heatmap-image' ? (x.frame && matchesFloor(x,f) ? 'Image only: inferred colours, no measurements' : 'Alignment unverified. Re-import image.') : x.sourceType === 'pdf-report' ? 'Stored for reference; contents not analysed' : structured.at(-1)?.id===x.id ? 'Selected for analysis. Check frame and coverage.' : 'Structured import' })),
      imageSummary: st ? `Image-inferred (not measured): ~${st.weakPct}% of coloured area weak, ${st.mediumPct}% medium, ${st.strongPct}% strong; ${st.coveredPct}% of image covered by heatmap colours.` : null,
    };
  });

  return {
    evidence: evidenceTable(bundle, products), generatedAt: new Date().toISOString(), bundle, equipment: buildEquipmentList(devices, products, racks, s.currency), cost: costReport(devices, connections, racks, floors, annotations, products, s, project.budget, rooms),
    validation, summary: summarize(validation), cableSchedule, ports, poe, racks: racks.map((r) => ({ rack: r, summary: rackSummary(r, devices, products) })), networks: nets, wifi, products,
  };
}

export function equipmentTable(m: ReportModel): Table {
  const cur = m.cost.currency;
  return {
    title: 'Equipment list',
    columns: ['Item', 'Category', 'Manufacturer', 'Model', 'SKU', 'Qty', 'Specifications', `Unit price (${cur})`, `Total (${cur})`, 'Price source', 'Product page', 'Datasheet', 'Verification', 'Last verified'],
    rows: m.equipment.map((l) => [
      l.deviceNames.length > 3 ? `${l.deviceNames.slice(0, 3).join(', ')} +${l.deviceNames.length - 3}` : l.deviceNames.join(', '), l.category, l.manufacturer || '—', l.model || '—', l.sku || '—', l.qty, l.specsSummary,
      l.unitPrice ?? 'not available', l.total ?? 'not available', l.priceNote, l.product?.officialUrl ?? 'no verified link', [l.product?.datasheetUrl ?? 'no verified link', l.product?.specSource && l.product.specSource !== l.product.datasheetUrl ? 'Specs: ' + l.product.specSource : ''].filter(Boolean).join(' '),
      l.product ? statusOf(l.product).toUpperCase() : 'NO PRODUCT SELECTED', l.product?.lastVerified ?? '—',
    ]),
    note: 'Prices are shown only when recorded in the catalog with a source and date. “not available” means unknown, not free.',
  };
}

export function validationTable(m: ReportModel): Table {
  return {
    title: 'Validation report',
    columns: ['Status', 'Category', 'Rule', 'Finding', 'Detail', 'Recommended correction'],
    rows: m.validation.map((r) => [r.status.toUpperCase(), r.category, r.rule, r.title, r.description, r.recommendation]),
  };
}

export function costTable(m: ReportModel): Table {
  const c = m.cost;
  const rows: Row[] = [];
  for (const l of c.lines.filter((x) => !x.category.startsWith('endpoint'))) rows.push(['Hardware', l.name, l.qty, l.unitPrice ?? 'n/a', l.total ?? 'n/a']);
  for (const k of c.cable) rows.push(['Cable', `${CABLE_LABEL[k.type]} (estimated metres)`, k.metres, k.unitPrice ?? 'n/a', k.total ?? 'n/a']);
  rows.push(['', 'Known hardware total', '', '', round(c.hardwareTotal, 2)]);
  rows.push(['', 'Known cable total', '', '', round(c.cableTotal, 2)]);
  rows.push(['', c.complete ? 'Total estimate' : 'Total of KNOWN items only (lower bound)', '', '', round(c.grandTotalKnown, 2)]);
  if (c.budget != null) rows.push(['', 'Project budget', '', '', c.budget]);
  return { title: 'Cost report', columns: ['Type', 'Item', 'Qty / m', `Unit price (${c.currency})`, `Total (${c.currency})`], rows, note: c.complete ? undefined : `INCOMPLETE: ${c.hardwareMissing} unpriced hardware line(s)${c.cableMissingPrice.length ? `, no rate for ${c.cableMissingPrice.join(', ')}` : ''}${c.cableUnknownLengthConnections ? `, ${c.cableUnknownLengthConnections} connection(s) with unknown length` : ''}. Installation labour is not included.` };
}

export function racksTable(m: ReportModel): Table {
  const rows: Row[] = [];
  for (const { rack, summary } of m.racks) for (const it of [...summary.items].sort((a, b) => b.uStart - a.uStart)) rows.push([rack.name, it.face, `${it.uStart}${it.heightU && it.heightU > 1 ? '–' + (it.uStart + it.heightU - 1) : ''}`, it.device?.name ?? '?', it.heightU != null ? `${it.heightU}U` : 'unknown', `${summary.usedU}/${summary.totalU}U`]);
  return { title: 'Rack elevations', columns: ['Rack', 'Face', 'U position', 'Equipment', 'Height', 'Rack usage (known)'], rows };
}

export function toCsv(t: Table): string {
  const esc = (v: string | number) => {
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formula injection
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [t.columns, ...t.rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
