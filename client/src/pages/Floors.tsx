import { spanDifference } from '@shared/planEvidence.ts';
import type { Span } from '@shared/types.ts';
type Details = Pick<Span, 'method' | 'reference' | 'measuredOn'>;
import { useEffect, useMemo, useState } from 'react';
import type { Annotation, AnnotationKind, DeviceType, Floor, Pt, Room, RoomType } from '@shared/types.ts';
import { useStore } from '../store.ts';
import { api } from '../api.ts';
import { PlanCanvas } from '../PlanCanvas.tsx';
import { Badge, Field, Modal, NumInput, confirmAction, fmt } from '../ui.tsx';
import { DeviceGlyph, planLabels, TYPE_LABEL, newDevice, nextName } from '../shapes.tsx';
import { DeviceInspector } from '../DeviceInspector.tsx';
import { dist, uid } from '@shared/geometry.ts';
import { isPdf, renderPdfFirstPage } from '../pdfRender.ts';

type Tool = 'select' | 'calibrate' | 'room' | AnnotationKind | 'device';
const ROOM_TYPES: RoomType[] = ['classroom', 'laboratory', 'office', 'equipment', 'server-room', 'corridor', 'common', 'storage', 'other'];
const ANN_STYLE: Record<AnnotationKind, { color: string; label: string; poly: boolean }> = {
  restricted: { color: '#b91c1c', label: 'Restricted area', poly: true },
  tray: { color: '#1d4ed8', label: 'Cable tray', poly: false },
  conduit: { color: '#0f766e', label: 'Conduit', poly: false },
  'existing-route': { color: '#b45309', label: 'Existing cable route', poly: false },
  riser: { color: '#6d28d9', label: 'Riser / shaft', poly: false },
};
const PLACEABLE: DeviceType[] = ['access-point', 'switch', 'router', 'firewall', 'server', 'patch-panel', 'endpoint', 'internet'];

export async function uploadPlan(projectId: string, file: File, fields: { name: string; level: number }, floorId?: string): Promise<Floor> {
  const pdf = await isPdf(file);
  const preview = pdf ? await renderPdfFirstPage(file) : null;
  return floorId ? api.replacePlan(floorId, file, preview) : api.addFloor(projectId, fields, file, preview);
}

export function FloorsPage() {
  const bundle = useStore((s) => s.bundle)!;
  const floorId = useStore((s) => s.floorId);
  const setFloor = useStore((s) => s.setFloor);
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const update = useStore((s) => s.update);
  const updateFloor = useStore((s) => s.updateFloor);
  const say = useStore((s) => s.say);
  const reload = useStore((s) => s.reload);

  const floor = bundle.floors.find((f) => f.id === floorId) ?? null;
  const [tool, setTool] = useState<Tool>('select');
  const [devType, setDevType] = useState<DeviceType>('access-point');
  const [draft, setDraft] = useState<Pt[]>([]);
  const [rubber, setRubber] = useState<{ a: Pt; b: Pt } | null>(null);
  const [calib, setCalib] = useState<{ a: Pt | null; b: Pt | null }>({ a: null, b: null });
  const [meters, setMeters] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [show, setShow] = useState({ rooms: true, devices: true, annotations: true });

  useEffect(() => { setMeters(null); setDraft([]); setRubber(null); setCalib({ a: null, b: null }); }, [tool, floorId, floor?.previewName]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (e.key === 'Escape') { setDraft([]); setRubber(null); setCalib({ a: null, b: null }); setTool('select'); }
      if (e.key === 'Enter' && draft.length) finishDraft();
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) removeSelected();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const rooms = useMemo(() => bundle.rooms.filter((r) => r.floorId === floorId), [bundle.rooms, floorId]);
  const anns = useMemo(() => bundle.annotations.filter((a) => a.floorId === floorId), [bundle.annotations, floorId]);
  const devs = useMemo(() => bundle.devices.filter((d) => d.floorId === floorId), [bundle.devices, floorId]);

  function removeSelected() {
    if (!selected) return;
    if (selected.kind === 'room') update('rooms', (r) => r.filter((x) => x.id !== selected.id));
    else if (selected.kind === 'annotation') update('annotations', (a) => a.filter((x) => x.id !== selected.id));
    else if (selected.kind === 'device') {
      update('connections', (c) => c.filter((x) => x.aDeviceId !== selected.id && x.bDeviceId !== selected.id));
      update('racks', (rs) => rs.map((r) => ({ ...r, items: r.items.filter((i) => i.deviceId !== selected.id) })));
      update('devices', (d) => d.filter((x) => x.id !== selected.id));
    }
    select(null);
  }

  function finishDraft() {
    if (!floor) return;
    const pts = draft.filter((p, i) => i === 0 || dist(p, draft[i - 1]) > 0.5);
    const kind = tool as AnnotationKind;
    const min = kind === 'restricted' ? 3 : 2;
    if (pts.length < min) { say(`A ${ANN_STYLE[kind].label.toLowerCase()} needs at least ${min} points.`, true); return; }
    const a: Annotation = { id: uid(), projectId: bundle.project.id, floorId: floor.id, kind, label: ANN_STYLE[kind].label, points: pts };
    update('annotations', (x) => [...x, a]);
    select({ kind: 'annotation', id: a.id });
    setDraft([]);
  }

  async function applyCalibration(details: Details, check: boolean) {
    if (!floor || !calib.a || !calib.b || !meters) return;
    const px = dist(calib.a, calib.b);
    if (px < 2) { say('The two points are too close together.', true); return; }
    try {
      const span = { a: calib.a, b: calib.b, meters, ...details };
      const f = await api.patchFloor(floor.id, check ? { dimensionCheck: span } : { calibration: span });
      updateFloor(f); setCalib({ a: null, b: null }); setMeters(null); setTool('select');
      say(check ? 'Independent check recorded for review' : `Scale set: ${fmt(f.pxPerM, 2)} px per metre`);
    } catch (e) { say((e as Error).message, true); }
  }

  if (!bundle.floors.length || !floor) {
    return (
      <div className="page">
        <div className="pagehead"><h2>Floor plans</h2></div>
        <div className="card"><div className="empty">No floors yet.<br /><br /><button className="btn primary" onClick={() => setAdding(true)}>Add first floor</button></div></div>
        {adding && <AddFloor onClose={() => setAdding(false)} />}
      </div>
    );
  }

  const onPlanDown = (p: Pt, _e: unknown, ctx: { startDrag: (m: (p: Pt) => void, e?: (p: Pt) => void) => void; k: number }) => {
    if (tool === 'select') { select(null); return false; }
    if (tool === 'calibrate') {
      setMeters(null);
      setCalib((c) => (!c.a || (c.a && c.b) ? { a: p, b: null } : { ...c, b: p }));
      return true;
    }
    if (tool === 'room') {
      setRubber({ a: p, b: p });
      ctx.startDrag((q) => setRubber({ a: p, b: q }), (q) => {
        setRubber(null);
        const w = Math.abs(q.x - p.x), h = Math.abs(q.y - p.y);
        if (w < 8 / ctx.k || h < 8 / ctx.k) return;
        const r: Room = { id: uid(), projectId: bundle.project.id, floorId: floor.id, name: `Room ${rooms.length + 1}`, roomType: 'classroom', geometry: { type: 'rect', x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w, h }, constraints: { noInstall: false, notes: '' }, source: 'technician' };
        update('rooms', (x) => [...x, r]);
        select({ kind: 'room', id: r.id });
      });
      return true;
    }
    if (tool === 'riser') {
      const a: Annotation = { id: uid(), projectId: bundle.project.id, floorId: floor.id, kind: 'riser', label: 'Riser / shaft', points: [p] };
      update('annotations', (x) => [...x, a]); select({ kind: 'annotation', id: a.id });
      return true;
    }
    if (tool === 'device') {
      const d = newDevice(bundle.project.id, devType, nextName(bundle.devices, devType), floor.id, p.x, p.y);
      update('devices', (x) => [...x, d]); select({ kind: 'device', id: d.id });
      return true;
    }
    setDraft((d) => [...d, p]);
    return true;
  };

  const Tbtn = ({ t, children }: { t: Tool; children: string }) => <button className={`btn sm${tool === t ? ' active' : ''}`} onClick={() => { if (t === "calibrate") select(null); setTool(t); }}>{children}</button>;
  const k0 = 1;

  return (
    <div className="workarea">
      <div className="workspace">
        <div className="toolbar">
          <select className="input" style={{ width: 170 }} value={floor.id} onChange={(e) => setFloor(e.target.value)} aria-label="Floor">
            {bundle.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <button className="btn sm" onClick={() => setAdding(true)}>+ Floor</button>
          <span className="sep" />
          <Tbtn t="select">Select</Tbtn><Tbtn t="calibrate">Set scale / check</Tbtn><Tbtn t="room">Draw room</Tbtn>
          <span className="sep" />
          <Tbtn t="restricted">Restricted</Tbtn><Tbtn t="tray">Tray</Tbtn><Tbtn t="conduit">Conduit</Tbtn><Tbtn t="existing-route">Existing route</Tbtn><Tbtn t="riser">Riser</Tbtn>
          <span className="sep" />
          <Tbtn t="device">Place device:</Tbtn>
          <select className="input" style={{ width: 130 }} value={devType} onChange={(e) => { setDevType(e.target.value as DeviceType); setTool('device'); }} aria-label="Device type to place">
            {PLACEABLE.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
          {draft.length > 0 && <><span className="sep" /><button className="btn sm primary" onClick={finishDraft}>Finish ({draft.length} pts)</button><button className="btn sm" onClick={() => setDraft([])}>Cancel</button></>}
        </div>
        {!floor.previewName && <div className="notice info" style={{ margin: 8 }}>This floor has no plan image. Upload one in the inspector to trace over it. You can still draw rooms and place devices on a blank canvas, but distances stay unknown until the scale is set.</div>}
        <PlanCanvas
          floor={floor} cursor={tool === 'select' ? 'default' : 'crosshair'} onPlanDown={onPlanDown}
          onPlanDblClick={() => { if (draft.length > 1) finishDraft(); }}
          overlay={
            <div className="layers">
              <label className="check"><input type="checkbox" checked={show.rooms} onChange={(e) => setShow({ ...show, rooms: e.target.checked })} /> Rooms</label>
              <label className="check"><input type="checkbox" checked={show.annotations} onChange={(e) => setShow({ ...show, annotations: e.target.checked })} /> Routes &amp; restrictions</label>
              <label className="check"><input type="checkbox" checked={show.devices} onChange={(e) => setShow({ ...show, devices: e.target.checked })} /> Devices</label>
            </div>
          }
          hud={tool === 'calibrate' ? ' · click two points of a known distance' : tool === 'room' ? ' · drag to draw a room' : ''}
        >
          {({ k, startDrag }) => (
            <g>
              {show.rooms && rooms.map((r) => {
                const g = r.geometry; const sel = selected?.kind === 'room' && selected.id === r.id;
                return (
                  <g key={r.id}>
                    <rect x={g.x} y={g.y} width={g.w} height={g.h} fill={r.constraints.noInstall ? 'rgba(185,28,28,.15)' : 'rgba(31,95,191,.10)'} stroke={sel ? '#1f5fbf' : r.constraints.noInstall ? '#b91c1c' : '#5b8fd9'} strokeWidth={(sel ? 2.5 : 1.5) / k}
                      style={{ cursor: tool === 'select' ? 'move' : 'inherit' }}
                      onPointerDown={(e) => {
                        if (tool !== 'select') return;
                        e.stopPropagation(); select({ kind: 'room', id: r.id });
                        const start = { x: g.x, y: g.y }; let first: Pt | null = null;
                        startDrag((p) => { first ??= p; update('rooms', (rs) => rs.map((x) => (x.id === r.id ? { ...x, geometry: { ...x.geometry, x: start.x + p.x - first!.x, y: start.y + p.y - first!.y } } : x))); });
                      }} />
                    <text x={g.x + 4 / k} y={g.y + 14 / k} fontSize={12 / k} fill="#174b99" stroke="#fff" strokeWidth={3 / k} paintOrder="stroke" style={{ pointerEvents: 'none' }}>{r.name}</text>
                    {sel && tool === 'select' && <rect x={g.x + g.w - 5 / k} y={g.y + g.h - 5 / k} width={10 / k} height={10 / k} fill="#fff" stroke="#1f5fbf" strokeWidth={1.5 / k} style={{ cursor: 'nwse-resize' }}
                      onPointerDown={(e) => { e.stopPropagation(); startDrag((p) => update('rooms', (rs) => rs.map((x) => (x.id === r.id ? { ...x, geometry: { ...x.geometry, w: Math.max(4, p.x - g.x), h: Math.max(4, p.y - g.y) } } : x)))); }} />}
                  </g>
                );
              })}
              {show.annotations && anns.map((a) => {
                if (!a.points.length) return null;
                const st = ANN_STYLE[a.kind]; const sel = selected?.kind === 'annotation' && selected.id === a.id;
                const pts = a.points.map((p) => `${p.x},${p.y}`).join(' ');
                const onDown = (e: React.PointerEvent) => { if (tool !== 'select') return; e.stopPropagation(); select({ kind: 'annotation', id: a.id }); };
                if (a.kind === 'riser') return <g key={a.id} onPointerDown={onDown} style={{ cursor: 'pointer' }}><rect x={a.points[0].x - 9 / k} y={a.points[0].y - 9 / k} width={18 / k} height={18 / k} fill={st.color} stroke={sel ? '#1c2430' : '#fff'} strokeWidth={2 / k} /><text x={a.points[0].x} y={a.points[0].y + 4 / k} fontSize={11 / k} textAnchor="middle" fill="#fff" style={{ pointerEvents: 'none' }}>R</text></g>;
                return st.poly
                  ? <polygon key={a.id} points={pts} fill="rgba(185,28,28,.22)" stroke={st.color} strokeWidth={(sel ? 3 : 1.5) / k} strokeDasharray={`${6 / k} ${4 / k}`} onPointerDown={onDown} style={{ cursor: 'pointer' }} />
                  : <polyline key={a.id} points={pts} fill="none" stroke={st.color} strokeWidth={(sel ? 5 : 3) / k} strokeDasharray={a.kind === 'existing-route' ? `${8 / k} ${5 / k}` : undefined} onPointerDown={onDown} style={{ cursor: 'pointer' }} />;
              })}
              {rubber && <rect x={Math.min(rubber.a.x, rubber.b.x)} y={Math.min(rubber.a.y, rubber.b.y)} width={Math.abs(rubber.a.x - rubber.b.x)} height={Math.abs(rubber.a.y - rubber.b.y)} fill="rgba(31,95,191,.15)" stroke="#1f5fbf" strokeDasharray={`${5 / k}`} strokeWidth={1.5 / k} />}
              {draft.length > 0 && (ANN_STYLE[tool as AnnotationKind]?.poly
                ? <polygon points={draft.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(185,28,28,.15)" stroke="#b91c1c" strokeWidth={2 / k} />
                : <polyline points={draft.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={ANN_STYLE[tool as AnnotationKind]?.color ?? '#000'} strokeWidth={3 / k} />)}
              {draft.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4 / k} fill="#fff" stroke="#1c2430" strokeWidth={1.5 / k} />)}
              {calib.a && <circle cx={calib.a.x} cy={calib.a.y} r={5 / k} fill="#d97706" stroke="#fff" strokeWidth={2 / k} />}
              {calib.a && calib.b && <><line x1={calib.a.x} y1={calib.a.y} x2={calib.b.x} y2={calib.b.y} stroke="#d97706" strokeWidth={2.5 / k} /><circle cx={calib.b.x} cy={calib.b.y} r={5 / k} fill="#d97706" stroke="#fff" strokeWidth={2 / k} /></>}
              {!calib.a && !calib.b && floor.calibration && <line x1={floor.calibration.a.x} y1={floor.calibration.a.y} x2={floor.calibration.b.x} y2={floor.calibration.b.y} stroke="#d97706" strokeWidth={1.5 / k} strokeDasharray={`${4 / k}`} opacity={0.7} />}
              {show.devices && planLabels(devs, k).map(({ d, offset }) => (
                <DeviceGlyph key={d.id} d={d} k={k} labelOffset={offset} selected={selected?.kind === 'device' && selected.id === d.id}
                  onPointerDown={(e) => {
                    if (tool !== 'select') return;
                    e.stopPropagation(); select({ kind: 'device', id: d.id });
                    let first: Pt | null = null; const o = { x: d.x, y: d.y };
                    startDrag((p) => { first ??= p; update('devices', (ds) => ds.map((x) => (x.id === d.id ? { ...x, x: o.x + p.x - first!.x, y: o.y + p.y - first!.y, origin: x.origin === 'generated' ? 'modified' : x.origin } : x))); });
                  }} />
              ))}
            </g>
          )}
        </PlanCanvas>
        <span style={{ display: 'none' }}>{k0}</span>
      </div>

      <aside className="inspector" aria-label="Inspector">
        {selected?.kind === 'device' ? <DeviceInspector id={selected.id} />
          : selected?.kind === 'room' ? <RoomInspector id={selected.id} floor={floor} />
          : selected?.kind === 'annotation' ? <AnnotationInspector id={selected.id} />
          : <FloorInspector floor={floor} calib={calib} meters={meters} setMeters={setMeters} applyCalibration={applyCalibration} reload={reload} />}
      </aside>
      {adding && <AddFloor onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddFloor({ onClose }: { onClose: () => void }) {
  const bundle = useStore((s) => s.bundle)!;
  const reload = useStore((s) => s.reload);
  const setFloor = useStore((s) => s.setFloor);
  const say = useStore((s) => s.say);
  const [name, setName] = useState(`Floor ${bundle.floors.length + 1}`);
  const [level, setLevel] = useState<number | null>(bundle.floors.length);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const f = file ? await uploadPlan(bundle.project.id, file, { name, level: level ?? 0 }) : await api.addFloor(bundle.project.id, { name, level: level ?? 0 });
      await reload(); setFloor(f.id); onClose();
    } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <Modal title="Add floor" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !name.trim()} onClick={go}>{busy ? 'Uploading…' : 'Add floor'}</button></>}>
      <div className="grid2">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Level (0 = ground)"><NumInput value={level} step={1} onChange={setLevel} /></Field>
      </div>
      <Field label="Floor plan (PNG, JPG or PDF — optional)" hint="PDF: page 1 is rendered in your browser. DWG/DXF/SVG are not supported yet.">
        <input className="input" type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
    </Modal>
  );
}

function FloorInspector({ floor, calib, meters, setMeters, applyCalibration, reload }: { floor: Floor; calib: { a: Pt | null; b: Pt | null }; meters: number | null; setMeters: (n: number | null) => void; applyCalibration: (details: Details, check: boolean) => void; reload: () => Promise<void> }) {
  const bundle = useStore((s) => s.bundle)!;
  const updateFloor = useStore((s) => s.updateFloor);
  const [reference, setReference] = useState('');
  const [method, setMethod] = useState('');
  const [date, setDate] = useState('');
  const [check, setCheck] = useState(false);
  useEffect(() => {
    setReference(''); setMethod(''); setDate('');
    setCheck(!!floor.file && !!floor.calibration);
  }, [floor.id, floor.file, floor.calibration, calib.a]);
  const removeFloor = useStore((s) => s.removeFloor);
  const say = useStore((s) => s.say);
  const [busy, setBusy] = useState(false);
  const save = async (patch: Partial<Floor>) => { try { updateFloor(await api.patchFloor(floor.id, patch)); } catch (e) { say((e as Error).message, true); } };
  const replace = async (file: File) => {
    if (!confirmAction('The prior plan and scale will be archived. Recalibrate and recheck all existing rooms, restrictions, devices and surveys against the new plan. Continue?')) return;
    setBusy(true);
    try { await uploadPlan(bundle.project.id, file, { name: floor.name, level: floor.level }, floor.id); await reload(); say('Plan replaced'); } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!confirmAction(`Delete ${floor.name}, its plan history, rooms, annotations and surveys? Devices placed on it become unplaced.`)) return;
    try { await api.deleteFloor(floor.id); removeFloor(floor.id); await reload(); } catch (e) { say((e as Error).message, true); }
  };
  const px = calib.a && calib.b ? dist(calib.a, calib.b) : null;
  return (
    <>
      <div className="head"><strong>{floor.name}</strong><span className="muted small right">Floor</span></div>
      <div className="body">
        <div className="grid2">
          <Field label="Name"><input className="input" defaultValue={floor.name} key={floor.id + 'n'} onBlur={(e) => e.target.value.trim() && e.target.value !== floor.name && save({ name: e.target.value.trim() })} /></Field>
          <Field label="Level"><NumInput value={floor.level} step={1} onChange={(v) => v != null && save({ level: Math.round(v) })} /></Field>
        </div>
        <Field label="Floor-to-floor height (m)"><NumInput value={floor.floorHeightM} min={2} max={30} onChange={(v) => v != null && v > 0 && save({ floorHeightM: v })} /></Field>
        <Field label={`Plan opacity (${Math.round(floor.alignment.opacity * 100)}%)`}>
          <input type="range" min={0.1} max={1} step={0.05} value={floor.alignment.opacity} onChange={(e) => updateFloor({ ...floor, alignment: { ...floor.alignment, opacity: Number(e.target.value) } })} onPointerUp={() => save({ alignment: floor.alignment })} />
        </Field>
        <h4 style={{ margin: '12px 0 6px' }}>Scale</h4>
        {floor.pxPerM
          ? <div className="notice info">Scale set: <strong>{fmt(floor.pxPerM, 2)}</strong> px per metre{floor.calibration && <> (from {fmt(floor.calibration.meters, 2)} m reference)</>}.</div>
          : <div className="notice">Not calibrated. Distances, areas, cable lengths and Wi-Fi radii are <strong>unknown</strong> until you set the scale: use <em>Set scale</em>, click two points on a known dimension, and enter the real distance.</div>}
        {calib.a && !calib.b && <div className="small muted">Point A set. Click the second point.</div>}
        {floor.calibration && floor.pxPerM && <div className="small">Technician scale · {floor.calibration.reference || 'unknown source'} · {floor.calibration.method || 'unknown method'} · {floor.calibration.measuredOn || 'undated'}. Accuracy unverified.
          <div>Calculated image extent {fmt(floor.widthPx * floor.alignment.scale / floor.pxPerM!, 3)} × {fmt(floor.heightPx * floor.alignment.scale / floor.pxPerM!, 3)} m including margins</div></div>}
        {floor.history?.length ? <div className="small">{floor.history.length} prior snapshots in evidence exports. Recheck overlays after plan changes.</div> : null}
        {floor.calibration && !floor.checks?.length && <div className="small">No independent checks. Use Set scale / check on another span.</div>}
        {floor.checks?.map((c,i) => {
          const result = spanDifference(floor.pxPerM, c);
          return <div key={i} className="notice info">{c.reference} · {c.method} · {c.measuredOn}<br/>
            Independent {c.meters} m · {result ? `calculated ${result.calculated} m · difference ${result.difference} m` : 'unknown'} · Unverified</div>;
        })}
        {px != null && <>
          {floor.file && floor.calibration && <Field label="Record as"><select className="input" value={check?'check':'scale'} onChange={e=>setCheck(e.target.value==='check')}>
            <option value="check">Independent measurement</option><option value="scale">Replace scale and archive checks</option>
          </select></Field>}
          <Field label="Measurement method"><input className="input" value={method} maxLength={120} onChange={e=>setMethod(e.target.value)}/></Field>
          <Field label="Collection date"><input className="input" type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field>
        </>}
        {px != null && <Field label="Measurement source / record ID"><input className="input" value={reference} maxLength={240} onChange={e=>setReference(e.target.value)}/></Field>}
        {px != null && (
          <div className="row" style={{ marginTop: 6 }}>
            <div style={{ flex: 1 }}><Field label={`Real distance between points (m) — ${fmt(px, 1)} px`}><input aria-label="Span in metres" className="input" type="number" min="0" step="any" onChange={e=>setMeters(e.target.valueAsNumber > 0 ? e.target.valueAsNumber : null)} /></Field></div>
            <button className="btn primary" disabled={!meters || (check && (!reference.trim() || !method.trim() || !date))} onClick={()=>applyCalibration({reference, method, measuredOn: date || undefined}, check)}>{check?'Save check':'Apply'}</button>
          </div>
        )}
        <h4 style={{ margin: '12px 0 6px' }}>Plan file</h4>
        <div className="small muted" style={{ marginBottom: 6 }}>{floor.file ? <>{floor.file.originalName} · {fmt(floor.file.size / 1024)} KB · {floor.widthPx}×{floor.heightPx}px</> : 'No plan uploaded'}</div>
        <input className="input" type="file" disabled={busy} accept=".png,.jpg,.jpeg,.pdf" onChange={(e) => e.target.files?.[0] && replace(e.target.files[0])} aria-label="Replace floor plan" />
        <div style={{ marginTop: 14 }}><button className="btn danger" onClick={del}>Delete floor</button></div>
        <p className="faint small" style={{ marginTop: 14 }}>Tip: pick a tool in the toolbar, then click or drag on the plan. Scroll to zoom, drag the background to pan, Esc to cancel, Delete removes the selection.</p>
      </div>
    </>
  );
}

function RoomInspector({ id, floor }: { id: string; floor: Floor }) {
  const room = useStore((s) => s.bundle!.rooms.find((r) => r.id === id));
  const update = useStore((s) => s.update);
  const select = useStore((s) => s.select);
  if (!room) return <div className="empty">Room no longer exists.</div>;
  const patch = (p: Partial<Room>) => update('rooms', (rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const g = room.geometry;
  const area = floor.pxPerM ? (g.w * g.h) / (floor.pxPerM * floor.pxPerM) : null;
  return (
    <>
      <div className="head"><strong>{room.name}</strong><Badge kind="tech">drawn by technician</Badge></div>
      <div className="body">
        <Field label="Name"><input className="input" value={room.name} onChange={(e) => patch({ name: e.target.value })} /></Field>
        <Field label="Type"><select className="input" value={room.roomType} onChange={(e) => patch({ roomType: e.target.value as RoomType })}>{ROOM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <dl className="kv" style={{ marginBottom: 8 }}>
          <dt>Size</dt><dd>{floor.pxPerM ? `${fmt(g.w / floor.pxPerM, 1)} × ${fmt(g.h / floor.pxPerM, 1)} m` : 'unknown (scale not set)'}</dd>
          <dt>Area</dt><dd>{area != null ? `${fmt(area, 1)} m²` : 'unknown'}</dd>
        </dl>
        <label className="check" style={{ marginBottom: 8 }}><input type="checkbox" checked={room.constraints.noInstall} onChange={(e) => patch({ constraints: { ...room.constraints, noInstall: e.target.checked } })} /> No equipment may be installed here</label>
        <Field label="Constraint notes"><textarea className="input" rows={3} value={room.constraints.notes} onChange={(e) => patch({ constraints: { ...room.constraints, notes: e.target.value } })} /></Field>
        <button className="btn danger" onClick={() => { update('rooms', (rs) => rs.filter((r) => r.id !== id)); select(null); }}>Delete room</button>
      </div>
    </>
  );
}

function AnnotationInspector({ id }: { id: string }) {
  const a = useStore((s) => s.bundle!.annotations.find((x) => x.id === id));
  const update = useStore((s) => s.update);
  const select = useStore((s) => s.select);
  if (!a) return <div className="empty">Annotation no longer exists.</div>;
  return (
    <>
      <div className="head"><strong>{ANN_STYLE[a.kind].label}</strong></div>
      <div className="body">
        <Field label="Label"><input className="input" value={a.label} onChange={(e) => update('annotations', (xs) => xs.map((x) => (x.id === id ? { ...x, label: e.target.value } : x)))} /></Field>
        {a.kind!=='restricted' && <Field label="Cable capacity (count)"><NumInput min={1} step={1} value={a.capacity} onChange={v=>update('annotations',xs=>xs.map(x=>x.id===id?{...x,capacity:v?Math.max(1,Math.round(v)):undefined}:x))}/></Field>}
        {a.kind==='riser' && <Field label="Shaft ID · same on each level"><input className="input" maxLength={64} value={a.shaft??''} onChange={e=>update('annotations',xs=>xs.map(x=>x.id===id?{...x,shaft:e.target.value}:x))}/></Field>}
        <Field label="Site record (ID and date)"><input className="input" maxLength={240} value={a.reference??''} onChange={e=>update('annotations',xs=>xs.map(x=>x.id===id?{...x,reference:e.target.value}:x))}/></Field>
        <details><summary>Plan coordinates (px)</summary>
          {a.points.map((p,i)=><div className="row" key={i}>{(['x','y'] as const).map(axis=>
            <Field key={axis} label={axis.toUpperCase()+' '+(i+1)}>
              <NumInput value={p[axis]} onChange={v=>{ if(v!=null) update('annotations',xs=>xs.map(x=>x.id===id?
                {...x,points:x.points.map((q,j)=>j===i?{...q,[axis]:v}:q)}:x)); }}/>
            </Field>)}</div>)}
        </details>
        <p className="muted small">{a.points.length} point{a.points.length === 1 ? '' : 's'}. {a.kind === 'tray' || a.kind === 'conduit' || a.kind === 'existing-route' ? 'Cable length estimates prefer these routes when they are close to a run.' : a.kind === 'riser' ? 'Used for inter-floor cable estimates.' : 'Equipment inside this area is flagged by validation.'}</p>
        <button className="btn danger" onClick={() => { update('annotations', (xs) => xs.filter((x) => x.id !== id)); select(null); }}>Delete</button>
      </div>
    </>
  );
}
