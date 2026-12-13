import type { Device, EndpointKind } from '@shared/types.ts';
import { useStore } from './store.ts';
import { Badge, Field, NumInput, confirmAction } from './ui.tsx';
import { TYPE_CATEGORY, TYPE_LABEL, productLabel } from './shapes.tsx';
import { portsOf, poeDraw, POE_LABEL } from '@shared/ports.ts';
import { useDerived } from './derived.ts';

const ENDPOINT_KINDS: EndpointKind[] = ['desktop', 'laptop', 'printer', 'ip-camera', 'voip-phone', 'other'];

export function DeviceInspector({ id }: { id: string }) {
  const bundle = useStore((s) => s.bundle)!;
  const catalog = useStore((s) => s.catalog);
  const update = useStore((s) => s.update);
  const select = useStore((s) => s.select);
  const { products } = useDerived();
  const d = bundle.devices.find((x) => x.id === id);
  if (!d) return <div className="empty">Device no longer exists.</div>;

  const patch = (p: Partial<Device>) => update('devices', (ds) => ds.map((x) => (x.id === id ? { ...x, ...p, origin: x.origin === 'generated' ? 'modified' : x.origin } : x)));
  const cat = TYPE_CATEGORY[d.type];
  const options = catalog.filter((p) => p.category === cat);
  const prod = d.productId ? products.get(d.productId) ?? null : null;
  const ports = portsOf(d, products);
  const draw = poeDraw(d, products);

  const remove = () => {
    if (!confirmAction(`Delete ${d.name} and its connections?`)) return;
    update('connections', (cs) => cs.filter((c) => c.aDeviceId !== id && c.bDeviceId !== id));
    update('racks', (rs) => rs.map((r) => ({ ...r, items: r.items.filter((i) => i.deviceId !== id) })));
    update('devices', (ds) => ds.filter((x) => x.id !== id));
    select(null);
  };

  return (
    <>
      <div className="head"><strong>{d.name}</strong><Badge kind={d.origin === 'generated' ? 'gen' : 'tech'}>{d.origin}</Badge><span className="muted small right">{TYPE_LABEL[d.type]}</span></div>
      <div className="body">
        <Field label="Name"><input className="input" value={d.name} onChange={(e) => patch({ name: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Status">
            <select className="input" value={d.status} onChange={(e) => patch({ status: e.target.value as Device['status'] })}>
              <option value="proposed">Proposed (new)</option><option value="existing">Existing</option><option value="reuse">Existing – reuse</option>
            </select>
          </Field>
          <Field label="Floor">
            <select className="input" value={d.floorId ?? ''} onChange={(e) => patch({ floorId: e.target.value || null })}>
              <option value="">Not placed</option>
              {bundle.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </Field>
        </div>
        {d.type === 'endpoint' && (
          <div className="grid2">
            <Field label="Kind">
              <select className="input" value={d.endpointKind ?? 'other'} onChange={(e) => patch({ endpointKind: e.target.value as EndpointKind })}>{ENDPOINT_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
            </Field>
            <Field label="Units represented"><NumInput value={d.quantity} min={1} step={1} onChange={(v) => v != null && patch({ quantity: Math.round(v), quantitySource: 'technician' })} /></Field>
          </div>
        )}
        {cat && (
          <Field label={`Product (${TYPE_LABEL[d.type].toLowerCase()})`} hint={options.length ? undefined : 'No matching products in the catalog. Add one on the Catalog page.'}>
            <select className="input" value={d.productId ?? ''} onChange={(e) => {
              const p = catalog.find((x) => x.id === e.target.value);
              patch(p ? { productId: p.id, manufacturer: p.manufacturer, model: p.model, sku: p.sku,
                poePowered: d.type === 'access-point' ? p.specs.poeRequires !== 'none' : d.poePowered } : { productId: null, manufacturer: '', model: '', sku: '' });
            }}>
              <option value="">— none selected —</option>
              {options.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}
            </select>
          </Field>
        )}
        {prod && <div className="small muted" style={{ marginBottom: 8 }}>{prod.verification === 'demo' ? <Badge kind="demo">demo profile</Badge> : <Badge kind={prod.verification}>{prod.verification}</Badge>} {ports.length ? `${ports.length} ports known` : 'port layout unknown'}</div>}
        {(d.type === 'endpoint' || d.type === 'access-point') && (
          <div className="grid2">
            <Field label="Powered by PoE"><label className="check"><input type="checkbox" checked={d.poePowered} onChange={(e) => patch({ poePowered: e.target.checked })} /> yes</label></Field>
            <Field label="PoE draw per unit (W)" hint={draw.watts == null ? 'Unknown: enter from datasheet' : `Using ${draw.source} value`}>
              <NumInput value={d.powerDrawW} min={0} onChange={(v) => patch({ powerDrawW: v })} placeholder={draw.watts != null ? String(draw.watts) : ''} />
            </Field>
          </div>
        )}
        {draw.requires && <div className="small muted">Requires {POE_LABEL[draw.requires]}</div>}
        <Field label="Notes"><textarea className="input" rows={3} value={d.notes} onChange={(e) => patch({ notes: e.target.value })} /></Field>
        <button className="btn danger" onClick={remove}>Delete device</button>
      </div>
    </>
  );
}
