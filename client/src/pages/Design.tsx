import { useMemo, useState } from 'react';
import type { Connection, ConnectionPurpose, Device, LogicalNetwork, Pt, Rack, CableType } from '@shared/types.ts';
import { routeCable } from '@shared/routing.ts';
import { generatePlan } from '@shared/planner.ts';
import { allocatePorts, portSummary, portTable, poeReports, POE_LABEL, speedLabel } from '@shared/ports.ts';
import { baselineLabel, lengthEdit, CABLE_LABEL, applyCableSuggestions, buildEquipmentList, estimateLength } from '@shared/cabling.ts';
import { autoPlaceRack, rackHeight, rackSummary } from '@shared/racks.ts';
import { assignedHosts, checkNetworks } from '@shared/net.ts';
import { uid } from '@shared/geometry.ts';
import { useStore } from '../store.ts';
import { useDerived } from '../derived.ts';
import { Badge, Card, Field, NumInput, confirmAction, fmt, money } from '../ui.tsx';
import { DeviceGlyph, planLabels, TYPE_COLOR, TYPE_LABEL } from '../shapes.tsx';
import { DeviceInspector } from '../DeviceInspector.tsx';
import { PlanCanvas } from '../PlanCanvas.tsx';

type Tab = 'generate' | 'topology' | 'map' | 'equipment' | 'connections' | 'ports' | 'racks' | 'networks';
const TABS: [Tab, string][] = [['generate', 'Generate'], ['topology', 'Topology'], ['map', 'Floor map'], ['equipment', 'Equipment & cost'], ['connections', 'Connections'], ['ports', 'Ports & PoE'], ['racks', 'Racks'], ['networks', 'Logical networks']];

export function DesignPage() {
  const [tab, setTab] = useState<Tab>('generate');
  const selected = useStore((s) => s.selected);
  const showInspector = selected?.kind === 'device';
  return (
    <div className="workarea">
      <div className="workspace" style={{ overflow: 'hidden' }}>
        <div className="page" style={{ paddingBottom: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div className="pagehead"><h2>Network design</h2></div>
          <div className="tabs">{TABS.map(([id, label]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>)}</div>
          <div style={{ flex: 1, minHeight: 0, overflowY: tab === 'map' ? 'hidden' : 'auto', paddingBottom: 40, display: tab === 'map' ? 'flex' : 'block', flexDirection: 'column' }}>
            {tab === 'generate' && <GenerateTab />}
            {tab === 'topology' && <TopologyTab />}
            {tab === 'map' && <MapTab />}
            {tab === 'equipment' && <EquipmentTab />}
            {tab === 'connections' && <ConnectionsTab />}
            {tab === 'ports' && <PortsTab />}
            {tab === 'racks' && <RacksTab />}
            {tab === 'networks' && <NetworksTab />}
          </div>
        </div>
      </div>
      {showInspector && <aside className="inspector"><DeviceInspector id={selected!.id} /></aside>}
    </div>
  );
}

// ------------------------------------------------------------------ generate
function GenerateTab() {
  const bundle = useStore((s) => s.bundle)!;
  const catalog = useStore((s) => s.catalog);
  const report = useStore((s) => s.planReport);
  const setReport = useStore((s) => s.setPlanReport);
  const update = useStore((s) => s.update);
  const say = useStore((s) => s.say);
  const go = useStore((s) => s.go);

  const generate = () => {
    const generatedExists = bundle.devices.some((d) => d.origin === 'generated');
    if (generatedExists && !confirmAction('Archive the pilot record in Documentation before regenerating. Regenerate the design? Generated devices, connections and racks are replaced. Devices you created or modified are kept (their connections to generated devices are dropped).')) return;
    const kept = bundle.devices.filter((d) => d.origin !== 'generated');
    const keptIds = new Set(kept.map((d) => d.id));
    const out = generatePlan({ project: bundle.project, floors: bundle.floors, rooms: bundle.rooms, annotations: bundle.annotations, requirements: bundle.requirements.filter((r) => r.status === 'accepted'), surveys: bundle.surveys, catalog, keptDevices: kept, previousNetworks: bundle.networks });
    update('devices', () => [...kept, ...out.devices]);
    update('connections', (cs) => [...cs.filter((c) => keptIds.has(c.aDeviceId) && keptIds.has(c.bDeviceId)), ...out.connections]);
    update('racks', (rs) => [...rs.filter((r) => r.origin === 'manual'), ...out.racks]);
    update('networks', () => out.networks);
    setReport(out.report);
    say(out.devices.length ? `Design generated: ${out.devices.length} devices, ${out.connections.length} connections.` : 'Nothing could be generated — see the report below.', !out.devices.length);
  };

  return (
    <>
      <p className="lead">The generator turns accepted requirements, floor geometry and survey data into a first-draft design using deterministic rules. Every number is labelled as calculated, fixed, estimated or assumed. Review everything: it is a starting point for an engineer, not an approved design.</p>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="btn primary" onClick={generate}>{bundle.devices.some((d) => d.origin === 'generated') ? 'Regenerate design' : 'Generate design'}</button>
        <span className="muted small">{bundle.requirements.filter((r) => r.status === 'accepted').length} accepted requirements · {bundle.floors.length} floors · {catalog.length} catalog products</span>
        {bundle.requirements.filter((r) => r.status === 'accepted').length === 0 && <button className="btn sm" onClick={() => go('requirements')}>Add requirements</button>}
      </div>
      {!report ? (
        <div className="card"><div className="empty">{bundle.devices.length ? `This project already has ${bundle.devices.length} devices. Generate again to see the calculation report.` : 'No design yet. Enter requirements, then generate.'}</div></div>
      ) : (
        <>
          <div className="notice info">Calculations reflect the last generation. Later edits are excluded. Use Documentation for the current saved design.</div>
          {report.conflicts.length > 0 && <div className="notice fail"><strong>Conflicts</strong><ul style={{ margin: '4px 0 0 18px', padding: 0 }}>{report.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
          {report.missing.length > 0 && <div className="notice"><strong>Missing information (nothing was invented to fill these)</strong><ul style={{ margin: '4px 0 0 18px', padding: 0 }}>{report.missing.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
          <Card title="Calculations">
            <table className="t"><thead><tr><th>Quantity</th><th>Value</th><th>Basis</th><th>How</th></tr></thead>
              <tbody>{report.calculations.map((c, i) => <tr key={i}><td>{c.label}</td><td><strong>{c.value}</strong></td><td><Badge kind={c.kind === 'calculated' ? 'calc' : c.kind === 'estimate' ? 'est' : c.kind === 'fixed' ? 'tech' : 'assump'}>{c.kind}</Badge></td><td className="small muted">{c.detail}</td></tr>)}</tbody></table>
          </Card>
          {report.assumptions.length > 0 && <Card title="Assumptions"><ul style={{ margin: 0, paddingLeft: 18 }}>{report.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></Card>}
          {report.notes.length > 0 && <Card title="Notes"><ul style={{ margin: 0, paddingLeft: 18 }}>{report.notes.map((a, i) => <li key={i}>{a}</li>)}</ul></Card>}
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ topology
function TopologyTab() {
  const bundle = useStore((s) => s.bundle)!;
  const select = useStore((s) => s.select);
  const selected = useStore((s) => s.selected);
  const { devices, connections } = bundle;
  const layout = useMemo(() => {
    const pos = new Map<string, Pt>();
    if (!devices.length) return { pos, w: 600, h: 200 };
    const adj = new Map<string, string[]>();
    for (const c of connections) { (adj.get(c.aDeviceId) ?? adj.set(c.aDeviceId, []).get(c.aDeviceId)!).push(c.bDeviceId); (adj.get(c.bDeviceId) ?? adj.set(c.bDeviceId, []).get(c.bDeviceId)!).push(c.aDeviceId); }
    const order: Record<string, number> = { internet: 0, firewall: 1, router: 1, switch: 2, 'patch-panel': 3, server: 4, 'access-point': 5, endpoint: 6 };
    const roots = devices.filter((d) => d.type === 'internet');
    const start = roots.length ? roots : [[...devices].sort((a, b) => order[a.type] - order[b.type])[0]];
    const depth = new Map<string, number>(); const q: string[] = [];
    start.forEach((d) => { depth.set(d.id, 0); q.push(d.id); });
    while (q.length) { const id = q.shift()!; for (const n of adj.get(id) ?? []) if (!depth.has(n)) { depth.set(n, depth.get(id)! + 1); q.push(n); } }
    const maxD = Math.max(0, ...depth.values());
    devices.forEach((d) => { if (!depth.has(d.id)) depth.set(d.id, maxD + 1); });
    const rows = new Map<number, Device[]>();
    devices.forEach((d) => { const k = depth.get(d.id)!; (rows.get(k) ?? rows.set(k, []).get(k)!).push(d); });
    const maxRow = Math.max(...[...rows.values()].map((r) => r.length));
    const w = Math.max(800, maxRow * 110 + 80);
    [...rows.entries()].forEach(([k, r]) => {
      r.sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name));
      r.forEach((d, i) => pos.set(d.id, d.logicalPos ?? { x: (w / (r.length + 1)) * (i + 1), y: 60 + k * 110 }));
    });
    return { pos, w, h: 120 + (rows.size) * 110 };
  }, [devices, connections]);

  if (!devices.length) return <div className="card"><div className="empty">No devices yet. Generate a design or place devices on the floor plan.</div></div>;
  return (
    <div className="card" style={{ overflow: 'auto' }}>
      <div className="ch"><h3>Logical topology</h3><span className="muted small right">Layout is automatic, grouped by hops from the internet edge. Click a device to edit it.</span></div>
      <svg viewBox={`0 0 ${layout.w} ${layout.h}`} style={{ width: '100%', minWidth: Math.min(layout.w, 1400), height: layout.h, background: '#fff' }} role="img" aria-label="Logical topology diagram">
        {connections.map((c) => {
          const a = layout.pos.get(c.aDeviceId), b = layout.pos.get(c.bDeviceId);
          if (!a || !b) return null;
          const fiber = c.cableType?.startsWith('fiber');
          return <g key={c.id}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={fiber ? '#d97706' : '#64748b'} strokeWidth={c.count > 1 ? 2.5 : 1.3} strokeDasharray={c.status === 'existing' ? '5 3' : undefined} />{c.count > 1 && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 3} fontSize={10} textAnchor="middle" fill="#334155" stroke="#fff" strokeWidth={3} paintOrder="stroke">×{c.count}</text>}</g>;
        })}
        {devices.map((d) => <DeviceGlyph key={d.id} d={{ ...d, x: layout.pos.get(d.id)!.x, y: layout.pos.get(d.id)!.y }} k={1} selected={selected?.id === d.id} onPointerDown={() => select({ kind: 'device', id: d.id })} />)}
      </svg>
      <div className="row wrap small muted" style={{ padding: '6px 12px', borderTop: '1px solid var(--line-2)' }}>
        {(Object.keys(TYPE_LABEL) as Device['type'][]).map((t) => <span key={t}><i className="swatch" style={{ background: TYPE_COLOR[t] }} />{TYPE_LABEL[t]}</span>)}
        <span>— solid copper · <span style={{ color: '#d97706' }}>amber fiber</span> · dashed existing · ×N parallel links</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ floor map
function MapTab() {
  const bundle = useStore((s) => s.bundle)!;
  const floorId = useStore((s) => s.floorId);
  const setFloor = useStore((s) => s.setFloor);
  const select = useStore((s) => s.select);
  const selected = useStore((s) => s.selected);
  const floor = bundle.floors.find((f) => f.id === floorId) ?? bundle.floors[0];
  if (!floor) return <div className="card"><div className="empty">Add a floor first.</div></div>;
  const devs = bundle.devices.filter((d) => d.floorId === floor.id);
  return (
    <>
      <div className="toolbar"><select className="input" style={{ width: 180 }} value={floor.id} onChange={(e) => setFloor(e.target.value)} aria-label="Floor">{bundle.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select><span className="muted small">Dashed routes are unverified. Red indicates conflict, green indicates technician confirmation. Edit positions on the Floor plans page.</span></div>
      <PlanCanvas floor={floor} onPlanDown={() => { select(null); return false; }}>
        {({ k }) => (
          <g>
            {bundle.rooms.filter((r) => r.floorId === floor.id).map((r) => <rect key={r.id} x={r.geometry.x} y={r.geometry.y} width={r.geometry.w} height={r.geometry.h} fill="rgba(31,95,191,.07)" stroke="#8fb0e3" strokeWidth={1 / k} />)}
            {bundle.connections.map((c) => {
              const route = routeCable(c,bundle.devices,bundle.floors,bundle.annotations,bundle);
              const leg = route.legs.find(l=>l.floorId===floor.id);
              if (!leg) return null;
              return <polyline key={c.id} points={leg.points.map(p=>p.x+','+p.y).join(' ')} fill="none"
                stroke={route.conflict?'#dc2626':route.status==='verified installed'?'#15803d':'#475569'}
                strokeDasharray={route.status==='verified installed'?undefined:6/k+' '+4/k}
                strokeWidth={(c.count>1?2.5:1.5)/k}><title>{route.status} · {route.notes.join(' ')}</title></polyline>;
            })}
            {bundle.racks.filter(r=>r.floorId===floor.id && (r.positionKnown || r.origin==='generated')).map(r=>
              <text key={r.id} x={r.x} y={r.y} fontSize={12/k}>{r.name}</text>)}
            {planLabels(devs, k).map(({ d, offset }) => <DeviceGlyph key={d.id} d={d} k={k} labelOffset={offset} selected={selected?.id === d.id} onPointerDown={(e) => { e.stopPropagation(); select({ kind: 'device', id: d.id }); }} />)}
          </g>
        )}
      </PlanCanvas>
    </>
  );
}

// ------------------------------------------------------------------ equipment
function EquipmentTab() {
  const bundle = useStore((s) => s.bundle)!;
  const { products, cost } = useDerived();
  const select = useStore((s) => s.select);
  const selected = useStore((s) => s.selected);
  const { project, devices, racks } = bundle;
  const cur = project.settings.currency;
  const lines = useMemo(() => buildEquipmentList(devices, products, racks, cur), [devices, products, racks, cur]);
  return (
    <>
      <Card title={`Devices (${devices.length})`}>
        {devices.length === 0 ? <span className="muted">No devices.</span> : (
          <table className="t"><thead><tr><th>Name</th><th>Type</th><th>Product</th><th className="num">Qty</th><th>Floor</th><th>Status</th><th>Origin</th></tr></thead>
            <tbody>{devices.map((d) => (
              <tr key={d.id} className={`clickable${selected?.id === d.id ? ' sel' : ''}`} onClick={() => select({ kind: 'device', id: d.id })}>
                <td><strong>{d.name}</strong></td><td>{TYPE_LABEL[d.type]}</td><td>{d.manufacturer ? `${d.manufacturer} ${d.model}` : <span className="muted">not selected</span>}</td>
                <td className="num">{d.quantity}{d.type === 'endpoint' && <span className="faint small"> {d.quantitySource}</span>}</td><td>{bundle.floors.find((f) => f.id === d.floorId)?.name ?? '—'}</td><td>{d.status}</td><td><Badge kind={d.origin === 'generated' ? 'gen' : 'tech'}>{d.origin}</Badge></td>
              </tr>))}</tbody></table>
        )}
      </Card>
      <Card title="Bill of materials & cost">
        {!cost || lines.length === 0 ? <span className="muted">Nothing to price yet.</span> : (
          <>
            {!cost.complete && <div className="notice">Cost is <strong>incomplete</strong>: {cost.hardwareMissing > 0 && <>{cost.hardwareMissing} line(s) have no verified price. </>}{cost.cableMissingPrice.length > 0 && <>No price per metre for {cost.cableMissingPrice.map((t) => CABLE_LABEL[t]).join(', ')}. </>}{cost.cableUnknownLengthConnections > 0 && <>{cost.cableUnknownLengthConnections} connection(s) have unknown length (calibrate floor scales or enter lengths). </>}Totals below cover known items only.</div>}
            <table className="t"><thead><tr><th>Item</th><th>Specifications</th><th className="num">Qty</th><th className="num">Unit</th><th className="num">Total</th><th>Price basis</th></tr></thead>
              <tbody>{cost.lines.map((l) => <tr key={l.key}><td><strong>{l.name}</strong><div className="faint small">{l.deviceNames.slice(0, 6).join(', ')}{l.deviceNames.length > 6 ? '…' : ''}</div></td><td className="small">{l.specsSummary}</td><td className="num">{l.qty}</td><td className="num">{money(l.unitPrice, l.currency ?? cur)}</td><td className="num">{money(l.total, l.currency ?? cur)}</td><td className="small muted">{l.priceNote}</td></tr>)}
                {cost.cable.map((c) => <tr key={c.type}><td>{CABLE_LABEL[c.type]} cable</td><td className="small">estimated routed length</td><td className="num">{fmt(c.metres, 0)} m</td><td className="num">{money(c.unitPrice, cur)}</td><td className="num">{money(c.total, cur)}</td><td className="small muted">{c.unitPrice == null ? 'no price entered in Setup' : 'technician price'}</td></tr>)}</tbody>
              <tfoot><tr><td colSpan={4}><strong>Known total</strong></td><td className="num"><strong>{money(cost.grandTotalKnown, cur)}</strong></td><td>{cost.complete ? <Badge kind="pass">complete</Badge> : <Badge kind="warning">incomplete</Badge>}</td></tr>
                {cost.budget != null && <tr><td colSpan={4}>Budget</td><td className="num">{money(cost.budget, cur)}</td><td>{cost.grandTotalKnown > cost.budget ? <Badge kind="fail">exceeded</Badge> : cost.complete ? <Badge kind="pass">within</Badge> : <Badge kind="unverified">cannot confirm</Badge>}</td></tr>}</tfoot></table>
          </>
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ connections
const PURPOSES: ConnectionPurpose[] = ['wan', 'uplink', 'access', 'server', 'inter-floor', 'management', 'other'];

function ConnectionsTab() {
  const bundle = useStore((s) => s.bundle)!;
  const update = useStore((s) => s.update);
  const say = useStore((s) => s.say);
  const { products } = useDerived();
  const { devices, connections, floors, annotations, project } = bundle;
  const [a, setA] = useState(''), [b, setB] = useState(''), [n, setN] = useState<number | null>(1), [purpose, setPurpose] = useState<ConnectionPurpose>('uplink');
  const byId = new Map(devices.map((d) => [d.id, d]));

  const reallocate = (cs: Connection[]) => {
    const al = allocatePorts(devices, cs, products);
    return applyCableSuggestions(al.connections, devices, floors, annotations, products, project.settings, bundle);
  };
  const patch = (id: string, p: Partial<Connection>) => update('connections', (cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const add = () => {
    if (!a || !b || a === b) return say('Choose two different devices.', true);
    const c: Connection = { id: uid(), projectId: project.id, aDeviceId: a, bDeviceId: b, count: Math.max(1, Math.round(n ?? 1)), aPorts: [], bPorts: [], cableType: null, cableTypeSource: 'suggested', cableRationale: '', mediaPref: null, lengthOverrideM: null, purpose, status: 'planned', notes: '' };
    update('connections', (cs) => reallocate([...cs, c]));
  };
  const issuesCount = allocatePorts(devices, connections, products).issues.length;

  return (
    <>
      <Card title="Add connection">
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <div style={{ width: 200 }}><Field label="From"><select className="input" value={a} onChange={(e) => setA(e.target.value)}><option value="">—</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field></div>
          <div style={{ width: 200 }}><Field label="To"><select className="input" value={b} onChange={(e) => setB(e.target.value)}><option value="">—</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field></div>
          <div style={{ width: 80 }}><Field label="Links"><NumInput value={n} min={1} step={1} onChange={setN} /></Field></div>
          <div style={{ width: 140 }}><Field label="Purpose"><select className="input" value={purpose} onChange={(e) => setPurpose(e.target.value as ConnectionPurpose)}>{PURPOSES.map((p) => <option key={p}>{p}</option>)}</select></Field></div>
          <button className="btn primary" style={{ marginBottom: 8 }} onClick={add}>Add &amp; allocate ports</button>
          <button className="btn" style={{ marginBottom: 8 }} onClick={() => update('connections', (cs) => reallocate(cs))} title="Assign free ports and re-suggest cable types where you have not set them">Re-allocate ports &amp; cables</button>
        </div>
        {issuesCount > 0 && <div className="notice">{issuesCount} port-allocation issue(s) — see Validation.</div>}
      </Card>
      <Card title={`Connections (${connections.length})`}>
        {connections.length === 0 ? <span className="muted">No connections.</span> : (
          <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>From</th><th>To</th><th className="num">Links</th><th>Ports</th><th>Purpose</th><th>Cable</th><th className="num">Length / cable</th><th>Status</th><th /></tr></thead>
            <tbody>{connections.map((c) => {
              const A = byId.get(c.aDeviceId), B = byId.get(c.bDeviceId);
              const len = A && B ? estimateLength(c, devices, floors, annotations, project.settings, bundle) : null;
              return (
                <tr key={c.id}>
                  <td>{A?.name ?? '?'}</td><td>{B?.name ?? '?'}</td>
                  <td className="num" style={{ width: 70 }}>{c.count}</td>
                  <td className="mono small">{c.aPorts.length ? c.aPorts.join(',') : '—'} → {c.bPorts.length ? c.bPorts.join(',') : '—'}</td>
                  <td><select className="input" value={c.purpose} onChange={(e) => patch(c.id, { purpose: e.target.value as ConnectionPurpose })}>{PURPOSES.map((p) => <option key={p}>{p}</option>)}</select></td>
                  <td style={{ minWidth: 170 }}>
                    <select className="input" value={c.cableTypeSource === 'technician' ? c.cableType ?? '' : ''} onChange={(e) => patch(c.id, e.target.value ? { cableType: e.target.value as CableType, cableTypeSource: 'technician' } : { cableTypeSource: 'suggested' })} aria-label="Cable type">
                      <option value="">{c.cableType ? `${CABLE_LABEL[c.cableType]} (suggested)` : 'unknown (suggested)'}</option>
                      {(Object.keys(CABLE_LABEL) as CableType[]).map((t) => <option key={t} value={t}>{CABLE_LABEL[t]}</option>)}
                    </select>
                    {c.cableRationale && c.cableTypeSource !== 'technician' && <div className="faint small">{c.cableRationale}</div>}
                  </td>
                  <td style={{ minWidth: 150 }}>
                    <NumInput value={c.lengthOverrideM} min={0} onChange={(v) => patch(c.id, lengthEdit(c, v, len))} placeholder={len?.perCableM != null ? `${fmt(len.perCableM, 1)} est.` : 'unknown'} />
                    {baselineLabel(c) && <div className="small" style={{whiteSpace:'normal'}}>{baselineLabel(c)}</div>}
                    <div className="faint small">{c.lengthOverrideM != null ? 'technician-entered' : len?.source === 'estimate' ? 'estimated' : 'unknown'}</div>
                  </td>
                  <td>{len && <details style={{minWidth:150}}>
                    <summary>Route · {len.route.status}</summary>
                    <div style={{width:260,whiteSpace:'normal'}} className="small">
                      <Field label="Route and length evidence (method, record ID, date)"><textarea className="input" rows={2} maxLength={2000} value={c.notes} onChange={e=>patch(c.id,{notes:e.target.value})}/></Field>
                      {len.parts && Object.entries(len.parts).map(([key,v])=><div key={key}>{key} · {fmt(v,2)} m</div>)}
                      <p>{len.assumptions.join(' ')}</p>
                      <div>Used · {len.route.ids.map(id=>annotations.find(p=>p.id===id)?.label).join(' / ') || 'none'}</div>
                      <Field label="Append pathway in run order"><select className="input" value="" disabled={(c.pathIds?.length??0)>=30} onChange={e=>patch(c.id,{pathIds:[...(c.pathIds??[]),e.target.value],routeProof:undefined})}>
                        <option value="" disabled>Choose drawn path…</option>
                        {annotations.filter(p=>[A?.floorId,B?.floorId].includes(p.floorId) && !['restricted','riser'].includes(p.kind) && !c.pathIds?.includes(p.id)).map(p=>
                          <option key={p.id} value={p.id}>{floors.find(f=>f.id===p.floorId)?.name} · {p.label} · {p.id.slice(0,6)}</option>)}
                      </select></Field>
                      {A?.floorId!==B?.floorId && <Field label="Shaft ID"><input className="input" maxLength={64} value={c.shaft??''} placeholder="Automatic" onChange={e=>patch(c.id,{shaft:e.target.value,routeProof:undefined})}/></Field>}
                      <button className="btn sm" onClick={()=>patch(c.id,{pathIds:[],shaft:undefined,routeProof:undefined})}>Automatic routing</button>
                      {len.route.signature && <label className="check"><input type="checkbox" checked={len.route.status==='verified installed'} onChange={e=>patch(c.id,{routeProof:e.target.checked?len.route.signature:undefined})}/>I verified the entire installed path, including tails and penetrations, on site</label>}
                    </div>
                  </details>}<select className="input" value={c.status} onChange={(e) => patch(c.id, { routeProof:undefined, status: e.target.value as Connection['status'] })}><option value="planned">planned</option><option value="existing">existing</option><option value="installed">installed</option></select></td>
                  <td><button className="btn sm danger" aria-label="Delete connection" onClick={() => update('connections', (cs) => cs.filter((x) => x.id !== c.id))}>✕</button></td>
                </tr>
              );
            })}</tbody></table></div>
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ ports & PoE
function PortsTab() {
  const bundle = useStore((s) => s.bundle)!;
  const { products } = useDerived();
  const { devices, connections } = bundle;
  const [id, setId] = useState('');
  const withPorts = devices.filter((d) => d.type !== 'endpoint' && d.type !== 'internet');
  const dev = devices.find((d) => d.id === id) ?? withPorts[0];
  const poe = useMemo(() => poeReports(devices, connections, products), [devices, connections, products]);
  const nameOf = (i: string) => devices.find((d) => d.id === i)?.name ?? i;
  if (!dev) return <div className="card"><div className="empty">No network devices yet.</div></div>;
  const rows = portTable(dev, devices, connections, products);
  const sum = portSummary(dev, connections, products);
  const pr = poe.find((p) => p.deviceId === dev.id);
  return (
    <>
      <Card title="Per-device port allocation" actions={<select className="input" style={{ width: 200 }} value={dev.id} onChange={(e) => setId(e.target.value)} aria-label="Device">{withPorts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}>
        {!sum.known ? <div className="notice">Port layout for {dev.name} is unknown (no product selected, or the product has no ports recorded). Allocation cannot be verified.</div> : (
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <Badge kind="tech">{sum.total} ports</Badge><Badge kind="calc">{sum.used} used</Badge><Badge kind={sum.shortage ? 'fail' : 'pass'}>{sum.available} free</Badge>{sum.shortage > 0 && <Badge kind="fail">shortage {sum.shortage}</Badge>}
          </div>
        )}
        {rows.length > 0 && (
          <table className="t"><thead><tr><th>Port</th><th>Media</th><th>Speed</th><th>PoE</th><th>Role</th><th>Connected to</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.port.index}><td className="mono">{r.port.label}</td><td>{r.port.media}</td><td>{speedLabel(r.port.speedMbps)}</td><td>{POE_LABEL[r.port.poe]}</td><td>{r.port.role}</td><td>{r.peerName ? <>{r.peerName}{r.peerPort ? <span className="muted"> · port {r.peerPort}</span> : ''}{r.duplicate && <Badge kind="fail">duplicate</Badge>}</> : <span className="faint">free</span>}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="PoE budgets">
        {poe.length === 0 ? <span className="muted">No PoE-capable switches.</span> : (
          <table className="t"><thead><tr><th>Switch</th><th className="num">PoE ports used</th><th className="num">Budget</th><th className="num">Known load</th><th className="num">Remaining</th><th>Notes</th></tr></thead>
            <tbody>{poe.map((p) => (
              <tr key={p.deviceId}>
                <td><strong>{nameOf(p.deviceId)}</strong></td><td className="num">{p.poePortsUsed}/{p.poePorts}</td><td className="num">{p.budgetW != null ? `${p.budgetW} W` : <span className="muted">unknown</span>}</td>
                <td className="num">{fmt(p.loadW, 1)} W</td><td className="num">{p.remainingW != null ? <span className={p.remainingW < 0 ? 'badge fail' : ''}>{fmt(p.remainingW, 1)} W</span> : '—'}</td>
                <td className="small">{p.unknownUnits > 0 && <div><Badge kind="unverified">{p.unknownUnits} powered port(s) with unknown draw</Badge></div>}{p.loads.map((l, i) => <div key={i} className="muted">{l.peerName}: {l.count} × {l.wattsEach != null ? `${l.wattsEach} W (${l.source})` : 'unknown'}</div>)}{p.portIssues.map((x, i) => <div key={i} style={{ color: 'var(--fail)' }}>{x.message}</div>)}</td>
              </tr>))}</tbody></table>
        )}
        {pr && null}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ racks
function RacksTab() {
  const [face,setFace] = useState<'front'|'rear'>('front');
  const bundle = useStore((s) => s.bundle)!;
  const update = useStore((s) => s.update);
  const catalog = useStore((s) => s.catalog);
  const { products } = useDerived();
  const { racks, devices, project } = bundle;
  const rackable = devices.filter((d) => ['switch', 'router', 'firewall', 'server', 'patch-panel','controller','ups'].includes(d.type));
  const patch = (id: string, p: Partial<Rack>) => update('racks', (rs) => rs.map((r) => (r.id === id ? { ...r, positionKnown:r.positionKnown??r.origin==='generated', ...p, origin: 'manual' } : r)));

  const addRack = () => {
    const r: Rack = { id: uid(), projectId: project.id, name: `RACK-${String(racks.length + 1).padStart(2, '0')}`, productId: null, totalU: project.settings.defaultRackU, widthMm: 0, depthMm: 0, floorId: bundle.floors[0]?.id ?? null, x: 0, y: 0, items: [], origin: 'manual' };
    update('racks', (rs) => [...rs, r]);
  };
  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}><button className="btn primary" onClick={addRack}>Add rack</button><span className="muted small">Enter enclosure dimensions and limits. Both faces reserve the full U span.</span></div>
      {racks.length === 0 && <div className="card"><div className="empty">No racks.</div></div>}
      {racks.map((r) => {
        const sum = rackSummary(r, devices, products);
        const unplaced = rackable.filter((d) => !racks.some((x) => x.items.some((i) => i.deviceId === d.id)));
        return (
          <Card key={r.id} title={<>{r.name} <Badge kind={r.origin === 'generated' ? 'gen' : 'tech'}>{r.origin}</Badge></>} actions={<button className="btn sm danger" onClick={() => update('racks', (rs) => rs.filter((x) => x.id !== r.id))}>Delete rack</button>}>
            <div className="grid3">
              <Field label="Name"><input className="input" value={r.name} onChange={(e) => patch(r.id, { name: e.target.value })} /></Field>
              <Field label="Rack product"><select className="input" value={r.productId ?? ''} onChange={(e) => { const p = catalog.find((x) => x.id === e.target.value); patch(r.id, p ? { productId: p.id, totalU: p.specs.totalU ?? r.totalU, widthMm: p.specs.widthMm ?? r.widthMm, depthMm: p.specs.depthMm ?? r.depthMm } : { productId: null }); }}><option value="">none</option>{catalog.filter((p) => p.category === 'rack').map((p) => <option key={p.id} value={p.id}>{p.manufacturer} {p.model}</option>)}</select></Field>
              <Field label="Height (U)"><NumInput value={r.totalU} min={1} max={60} step={1} onChange={(v) => v && patch(r.id, { totalU: Math.round(v) })} /></Field>
            </div>
            <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
              <div>
                <select aria-label="Rack view" className="input" value={face} onChange={e=>setFace(e.target.value as typeof face)}><option value="front">Front</option><option value="rear">Rear</option></select>
                <div className="small muted">{sum.usedU}U known · {sum.items.some(i=>!i.heightU)?'free U unknown':sum.freeU+'U free'}</div>
                <div style={{ border: '2px solid #334155', background: '#f1f5f9', width: 200 }}>
                  {Array.from({ length: r.totalU }, (_, i) => r.totalU - i).map((u) => {
                    const it = sum.items.find((x) => x.face===face && u >= x.uStart && u < x.uStart + (x.heightU ?? 1));
                    const top = it && u === it.uStart + (it.heightU ?? 1) - 1;
                    return <div key={u} style={{ height: 16, display: 'flex', alignItems: 'center', borderBottom: '1px solid #cbd5e1', fontSize: 10, background: it ? (it.overlaps.length || it.outOfRange ? '#fecaca' : TYPE_COLOR[it.device?.type ?? 'switch']) : undefined, color: it ? '#fff' : '#94a3b8' }}><span style={{ width: 22, textAlign: 'right', paddingRight: 4, color: it ? '#fff' : '#94a3b8' }}>{u}</span>{top && <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>{it!.device?.name ?? '?'}</strong>}</div>;
                  })}
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <div className="row" style={{flexWrap:'wrap'}}>
                  <Field label="Floor"><select className="input" value={r.floorId??''} onChange={e=>patch(r.id,{floorId:e.target.value||null,positionKnown:false})}><option value="">Unknown</option>{bundle.floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
                  {([['widthMm','Width mm'],['depthMm','Depth mm'],['clearanceMm','Clearance mm'],['maxKg','Limit kg'],['supplyW','Supply W'],['coolingW','Cooling W'],['x','Plan X px'],['y','Plan Y px']] as const).map(([key,label])=>
                    <div key={key} style={{width:105}}><Field label={label}><NumInput value={key==='depthMm'||key==='widthMm'?r[key]||null:r[key]} placeholder="Unknown" min={0} onChange={v=>patch(r.id,{[key]:['widthMm','depthMm','x','y'].includes(key)?v??0:key==='clearanceMm'?v??undefined:v||undefined})}/></Field></div>)}
                  <label className="check"><input type="checkbox" checked={r.positionKnown??r.origin==='generated'} onChange={e=>patch(r.id,{positionKnown:e.target.checked})}/>Use rack X/Y for routes</label>
                </div>
                <Field label="Rack and limits evidence (record ID and date)"><input className="input" maxLength={240} value={r.reference??''} onChange={e=>patch(r.id,{reference:e.target.value})}/></Field>
                <p className="small">Load {sum.weightKg??'unknown'} kg · input / heat estimate {sum.powerW??'unknown'} W · depth remaining {sum.clearanceMm??'unknown'} mm</p>
                <table className="t"><thead><tr><th>Device</th><th className="num">Start U</th><th className="num">Height</th><th>Fit</th><th /></tr></thead>
                  <tbody>{sum.items.map((it) => (
                    <tr key={it.deviceId}><td>{it.device?.name ?? 'missing'}<div className="small">{it.widthMm||'?'} × {it.depthMm||'?'} mm · {it.weightKg??'?'} kg</div>
                      <select aria-label="Mount face" className="input" value={it.face} onChange={e=>patch(r.id,{items:r.items.map(x=>x.deviceId===it.deviceId?{...x,face:e.target.value as typeof face}:x)})}><option value="front">Front</option><option value="rear">Rear</option></select></td>
                      <td style={{ width: 90 }}><NumInput value={it.uStart} min={1} step={1} onChange={(v) => v && patch(r.id, { items: r.items.map((x) => (x.deviceId === it.deviceId ? { ...x, uStart: Math.round(v) } : x)) })} /></td>
                      <td className="num">{it.heightU != null ? `${it.heightU}U` : <span className="muted">unknown</span>}</td>
                      <td className="small">{it.fit !== 'ok' && <Badge kind="unverified">{it.fit}</Badge>}{it.overlaps.length > 0 && <Badge kind="fail">overlap</Badge>}{it.outOfRange && <Badge kind="fail">outside rack</Badge>}</td>
                      <td><button className="btn sm" onClick={() => patch(r.id, { items: r.items.filter((x) => x.deviceId !== it.deviceId) })}>Remove</button></td></tr>))}</tbody></table>
                <div className="row" style={{ marginTop: 8 }}>
                  <select className="input" style={{ width: 220 }} value="" aria-label="Add device to rack" onChange={(e) => {
                    const d = devices.find((x) => x.id === e.target.value); if (!d) return;
                    const res = autoPlaceRack({ ...r, items: r.items }, [d, ...devices.filter((x) => r.items.some((i) => i.deviceId === x.id))], products);
                    if (res.skipped.length) useStore.getState().say(res.skipped[0].reason, true);
                    patch(r.id, { items: res.rack.items });
                  }}><option value="">+ Place device in rack…</option>{unplaced.map((d) => <option key={d.id} value={d.id}>{d.name}{rackHeight(d, products).u == null ? ' (height unknown)' : ''}</option>)}</select>
                </div>
              </div>
            </div>
          </Card>
        );
      })}
    </>
  );
}

// ------------------------------------------------------------------ logical networks
function NetworksTab() {
  const bundle = useStore((s) => s.bundle)!;
  const update = useStore((s) => s.update);
  const { networks, devices, project } = bundle;
  const hostsOf = (n: LogicalNetwork) => assignedHosts(n, devices);
  const issues = useMemo(() => checkNetworks(networks, hostsOf), [networks, devices]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id: string, p: Partial<LogicalNetwork>) => update('networks', (ns) => ns.map((n) => (n.id === id ? { ...n, ...p, origin: 'technician' } : n)));
  return (
    <>
      <div className="notice info">VLAN IDs and subnets are <strong>planning proposals</strong>. Check them against your existing addressing before deployment. Overlaps, gateways outside the subnet and too-small subnets are flagged here and in Validation.</div>
      <div className="row" style={{ marginBottom: 8 }}><button className="btn primary" onClick={() => update('networks', (ns) => [...ns, { id: uid(), projectId: project.id, name: `Network ${ns.length + 1}`, vlanId: null, subnet: '', gateway: '', purpose: '', assumption: 'Entered by technician', origin: 'technician' }])}>Add network</button></div>
      <div className="tablewrap" style={{ maxHeight: 'none' }}><table className="t"><thead><tr><th>Name</th><th style={{ width: 80 }}>VLAN</th><th>Subnet (CIDR)</th><th>Gateway</th><th className="num">Hosts assigned</th><th>Purpose</th><th>Basis</th><th /></tr></thead>
        <tbody>{networks.map((n) => {
          const is = issues.filter((i) => i.networkId === n.id);
          return (
            <tr key={n.id}>
              <td><input className="input" value={n.name} onChange={(e) => patch(n.id, { name: e.target.value })} /></td>
              <td><NumInput value={n.vlanId} min={1} max={4094} step={1} onChange={(v) => patch(n.id, { vlanId: v == null ? null : Math.round(v) })} /></td>
              <td><input className="input mono" value={n.subnet} placeholder="10.10.10.0/24" onChange={(e) => patch(n.id, { subnet: e.target.value })} /></td>
              <td><input className="input mono" value={n.gateway} onChange={(e) => patch(n.id, { gateway: e.target.value })} /></td>
              <td className="num">{hostsOf(n)}</td>
              <td><input className="input" value={n.purpose} onChange={(e) => patch(n.id, { purpose: e.target.value })} /></td>
              <td className="small muted" style={{ maxWidth: 220 }}><Badge kind={n.origin === 'generated' ? 'gen' : 'tech'}>{n.origin}</Badge> {n.assumption}{is.map((i, k) => <div key={k} style={{ color: i.level === 'fail' ? 'var(--fail)' : 'var(--warn)' }}>{i.message}</div>)}</td>
              <td><button className="btn sm danger" onClick={() => {
                update('devices', ds => ds.map(d => d.networkIds.includes(n.id)
                  ? { ...d, networkIds: d.networkIds.filter(id => id !== n.id) } : d));
                update('networks', ns => ns.filter(x => x.id !== n.id));
              }}>✕</button></td>
            </tr>);
        })}</tbody></table></div>
      {networks.length === 0 && <div className="empty">No logical networks.</div>}
    </>
  );
}
