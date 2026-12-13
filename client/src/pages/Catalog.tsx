import { useMemo, useState } from 'react';
import type { PoeClass, PortGroup, PortRole, Product, ProductCategory } from '@shared/types.ts';
import { recommend, type Criteria, type MatchResult, type Priority } from '@shared/matching.ts';
import { useStore } from '../store.ts';
import { api } from '../api.ts';
import { Badge, Card, Field, Modal, NumInput, confirmAction, fmt } from '../ui.tsx';
import { specsSummary } from '@shared/cabling.ts';

const CATEGORIES: ProductCategory[] = ['switch', 'router', 'firewall', 'access-point', 'server', 'rack', 'patch-panel', 'cable', 'fiber', 'accessory'];

export function CatalogPage() {
  const [tab, setTab] = useState<'recommend' | 'catalog'>('recommend');
  return (
    <div className="page">
      <div className="pagehead"><h2>Hardware catalog &amp; recommendations</h2></div>
      <div className="tabs"><button className={tab === 'recommend' ? 'active' : ''} onClick={() => setTab('recommend')}>Recommendation</button><button className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}>Catalog</button></div>
      {tab === 'recommend' ? <Recommender /> : <CatalogTable />}
    </div>
  );
}

// ---------------------------------------------------------------- recommender
type CritDef = { key: keyof Criteria; label: string; kind: 'num' | 'bool' | 'text'; unit?: string; cats: ProductCategory[]; init: number | boolean | string };
const CRIT: CritDef[] = [
  { key: 'minPorts', label: 'Total ports', kind: 'num', cats: ['switch'], init: 24 },
  { key: 'minAccessPorts', label: 'Access ports', kind: 'num', cats: ['switch', 'router'], init: 24 },
  { key: 'minPortSpeedMbps', label: 'Access port speed', kind: 'num', unit: 'Mbps', cats: ['switch', 'router'], init: 1000 },
  { key: 'poe', label: 'PoE support', kind: 'bool', cats: ['switch'], init: true },
  { key: 'minPoePorts', label: 'PoE ports', kind: 'num', cats: ['switch'], init: 8 },
  { key: 'minPoeBudgetW', label: 'PoE power budget', kind: 'num', unit: 'W', cats: ['switch'], init: 120 },
  { key: 'managed', label: 'Managed', kind: 'bool', cats: ['switch'], init: true },
  { key: 'layer3', label: 'Layer 3', kind: 'bool', cats: ['switch'], init: true },
  { key: 'rackMountable', label: 'Rack-mountable', kind: 'bool', cats: ['switch', 'router', 'firewall', 'server'], init: true },
  { key: 'minUplinks', label: 'Uplink ports', kind: 'num', cats: ['switch'], init: 2 },
  { key: 'minUplinkSpeedMbps', label: 'Uplink speed', kind: 'num', unit: 'Mbps', cats: ['switch'], init: 10000 },
  { key: 'minSwitchingGbps', label: 'Switching capacity', kind: 'num', unit: 'Gbps', cats: ['switch'], init: 50 },
  { key: 'minThroughputMbps', label: 'Throughput', kind: 'num', unit: 'Mbps', cats: ['router', 'firewall'], init: 1000 },
  { key: 'minWanPorts', label: 'WAN ports', kind: 'num', cats: ['router', 'firewall'], init: 2 },
  { key: 'wifiStandard', label: 'Wi-Fi standard (min)', kind: 'text', cats: ['access-point'], init: 'Wi-Fi 6' },
  { key: 'minTotalU', label: 'Rack capacity', kind: 'num', unit: 'U', cats: ['rack'], init: 12 },
  { key: 'maxPrice', label: 'Max price (verified prices only)', kind: 'num', cats: CATEGORIES, init: 50000 },
];

function Recommender() {
  const catalog = useStore((s) => s.catalog);
  const currency = useStore((s) => s.bundle?.project.settings.currency) ?? 'INR';
  const [cat, setCat] = useState<ProductCategory>('switch');
  const [state, setState] = useState<Record<string, { on: boolean; value: number | boolean | string; pri: Priority }>>({});
  const defs = CRIT.filter((c) => c.cats.includes(cat));
  const rec = useMemo(() => {
    const c: Criteria = { category: cat, priorities: {}, currency };
    for (const d of defs) {
      const s = state[d.key];
      if (!s?.on) continue;
      (c as unknown as Record<string, unknown>)[d.key] = s.value;
      c.priorities[d.key] = s.pri;
    }
    return recommend(catalog.filter((p) => p.category === cat), c);
  }, [catalog, cat, state, currency]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, d: CritDef, p: Partial<{ on: boolean; value: number | boolean | string; pri: Priority }>) => setState((s) => ({ ...s, [k]: { ...({ on: false, value: d.init, pri: 'mandatory' } as { on: boolean; value: number | boolean | string; pri: Priority }), ...s[k], ...p } }));

  return (
    <div className="grid2" style={{ gridTemplateColumns: '340px 1fr', alignItems: 'start', gap: 12 }}>
      <Card title="Criteria">
        <Field label="Equipment category"><select className="input" value={cat} onChange={(e) => setCat(e.target.value as ProductCategory)}>{CATEGORIES.filter((c) => !['cable', 'fiber', 'accessory'].includes(c)).map((c) => <option key={c}>{c}</option>)}</select></Field>
        {defs.map((d) => {
          const s = state[d.key] ?? { on: false, value: d.init, pri: 'mandatory' as Priority };
          return (
            <div key={d.key} className="row" style={{ marginBottom: 6 }}>
              <label className="check" style={{ width: 150 }}><input type="checkbox" checked={s.on} onChange={(e) => set(d.key, d, { on: e.target.checked })} />{d.label}</label>
              <div style={{ width: 90 }}>
                {d.kind === 'num' ? <NumInput value={s.value as number} min={0} onChange={(v) => v != null && set(d.key, d, { value: v })} />
                  : d.kind === 'bool' ? <select className="input" value={String(s.value)} onChange={(e) => set(d.key, d, { value: e.target.value === 'true' })}><option value="true">yes</option><option value="false">no</option></select>
                  : <select className="input" value={String(s.value)} onChange={(e) => set(d.key, d, { value: e.target.value })}>{['Wi-Fi 4', 'Wi-Fi 5', 'Wi-Fi 6', 'Wi-Fi 6E', 'Wi-Fi 7'].map((w) => <option key={w}>{w}</option>)}</select>}
              </div>
              <span className="muted small" style={{ width: 36 }}>{d.unit}</span>
              <select className="input" style={{ width: 92 }} disabled={!s.on} value={s.pri} onChange={(e) => set(d.key, d, { pri: e.target.value as Priority })} aria-label={`${d.label} priority`}><option value="mandatory">Must</option><option value="preferred">Prefer</option></select>
            </div>
          );
        })}
        <p className="faint small">Only criteria you tick are evaluated. A product with an unrecorded value is shown as <em>unconfirmed</em>, never as a pass.</p>
      </Card>

      <div>
        {catalog.filter((p) => p.category === cat).length === 0 && <div className="notice">The catalog has no {cat} products. Add real products on the Catalog tab, with their datasheet and price source.</div>}
        {catalog.some((p) => p.category === cat && p.verification === 'demo') && <div className="notice info">Some candidates are <strong>demo profiles</strong>: illustrative generic specifications, not real products. Replace them with verified products before using results for procurement.</div>}
        <div className="cardgrid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', marginBottom: 12 }}>
          {(['overall', 'budget', 'performance', 'value'] as const).map((k) => (
            <div key={k} className="card" style={{ margin: 0 }}>
              <div className="ch"><h3 style={{ textTransform: 'capitalize' }}>{k === 'overall' ? 'Best overall' : k === 'budget' ? 'Budget option' : k === 'performance' ? 'Performance option' : 'Best value'}</h3></div>
              <div className="cb">{rec.picks[k].match ? <><strong>{rec.picks[k].match!.product.manufacturer} {rec.picks[k].match!.product.model}</strong><div className="muted small" style={{ marginTop: 4 }}>{rec.picks[k].note}</div></> : <span className="muted small">{rec.picks[k].note || 'No qualifying product'}</span>}</div>
            </div>
          ))}
        </div>
        <Results title="Qualified" list={rec.qualified} />
        {rec.unconfirmed.length > 0 && <Results title="Unconfirmed (missing data)" list={rec.unconfirmed} />}
        {rec.rejected.length > 0 && <Results title="Rejected" list={rec.rejected} rejected />}
      </div>
    </div>
  );
}

function Results({ title, list, rejected }: { title: string; list: MatchResult[]; rejected?: boolean }) {
  return (
    <Card title={`${title} (${list.length})`}>
      {list.length === 0 ? <span className="muted small">None.</span> : (
        <table className="t">
          <thead><tr><th>Product</th><th>Specifications</th><th>Price</th><th>Criteria</th></tr></thead>
          <tbody>{list.map((m) => (
            <tr key={m.product.id}>
              <td><strong>{m.product.manufacturer} {m.product.model}</strong><div className="small"><Badge kind={m.product.verification === 'demo' ? 'demo' : m.product.verification}>{m.product.verification === 'demo' ? 'demo profile' : m.product.verification}</Badge></div></td>
              <td className="small">{specsSummary(m.product)}</td>
              <td>{m.product.price ? <>{m.product.price.currency} {fmt(m.product.price.amount, 2)}<div className="faint small">{m.product.price.sourceType}, {m.product.price.verifiedOn}</div></> : <span className="muted">no price</span>}</td>
              <td className="small">{m.results.length === 0 ? <span className="muted">no criteria</span> : m.results.map((r) => <div key={r.key}><span className={`badge ${r.result === 'pass' ? 'pass' : r.result === 'fail' ? 'fail' : 'unv'}`}>{r.result}</span> {r.label}: {r.actual} <span className="faint">(needs {r.required}{r.priority === 'preferred' ? ', preferred' : ''})</span></div>)}{rejected && m.disqualifiedBy.length > 0 && null}</td>
            </tr>))}</tbody>
        </table>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- catalog table
const blankProduct = (): Product => ({
  id: '', manufacturer: '', model: '', sku: '', category: 'switch', specs: { portGroups: [] }, compatibility: '', officialUrl: null, datasheetUrl: null, price: null,
  availability: 'unknown', warranty: null, lastVerified: null, verification: 'unverified', notes: '',
});

function CatalogTable() {
  const catalog = useStore((s) => s.catalog);
  const loadCatalog = useStore((s) => s.loadCatalog);
  const say = useStore((s) => s.say);
  const [filter, setFilter] = useState('');
  const [cat, setCat] = useState<'all' | ProductCategory>('all');
  const [edit, setEdit] = useState<Product | null>(null);
  const rows = catalog.filter((p) => (cat === 'all' || p.category === cat) && `${p.manufacturer} ${p.model} ${p.sku}`.toLowerCase().includes(filter.toLowerCase()));

  const importFile = async (f: File) => {
    try { const r = await api.importCatalog(JSON.parse(await f.text())); await loadCatalog(); say(`Imported ${r.imported} products`); } catch (e) { say((e as Error).message, true); }
  };
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(catalog, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'catalog.json'; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="notice info">Specifications and prices are only as good as what you enter. <strong>Demo profiles</strong> are generic illustrations. Mark a product <em>verified</em> only after checking it against the manufacturer’s datasheet (the server requires an official URL and verification date), and record the source of every price.</div>
      <div className="row wrap" style={{ marginBottom: 8 }}>
        <input className="input" style={{ width: 240 }} placeholder="Search manufacturer, model, SKU" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search catalog" />
        <select className="input" style={{ width: 150 }} value={cat} onChange={(e) => setCat(e.target.value as 'all' | ProductCategory)}><option value="all">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        <span className="muted small">{rows.length} of {catalog.length}</span>
        <span className="right row">
          <label className="btn">Import JSON<input type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} /></label>
          <button className="btn" onClick={exportJson}>Export JSON</button>
          <button className="btn primary" onClick={() => setEdit(blankProduct())}>Add product</button>
        </span>
      </div>
      <div className="tablewrap" style={{ maxHeight: 'none' }}><table className="t">
        <thead><tr><th>Manufacturer / model</th><th>Category</th><th>Specifications</th><th>Price</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.id} className="clickable" onClick={() => setEdit(p)}>
            <td><strong>{p.manufacturer}</strong> {p.model}<div className="faint small mono">{p.sku}</div></td>
            <td>{p.category}</td><td className="small">{specsSummary(p)}</td>
            <td>{p.price ? `${p.price.currency} ${fmt(p.price.amount, 2)}` : <span className="muted">—</span>}</td>
            <td><Badge kind={p.verification === 'demo' ? 'demo' : p.verification}>{p.verification === 'demo' ? 'demo profile' : p.verification}</Badge></td>
            <td><button className="btn sm danger" onClick={async (e) => { e.stopPropagation(); if (!confirmAction(`Delete ${p.manufacturer} ${p.model}?`)) return; await api.deleteProduct(p.id); await loadCatalog(); }}>Delete</button></td>
          </tr>))}</tbody>
      </table></div>
      {edit && <ProductEditor product={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

const POE: PoeClass[] = ['none', 'af', 'at', 'bt'];
const ROLES: PortRole[] = ['access', 'uplink', 'wan', 'lan', 'mgmt'];

function ProductEditor({ product, onClose }: { product: Product; onClose: () => void }) {
  const loadCatalog = useStore((s) => s.loadCatalog);
  const say = useStore((s) => s.say);
  const [p, setP] = useState<Product>(product);
  const [busy, setBusy] = useState(false);
  const sp = p.specs;
  const setSpec = (patch: Partial<Product['specs']>) => setP({ ...p, specs: { ...sp, ...patch } });
  const groups = sp.portGroups ?? [];
  const setGroup = (i: number, g: Partial<PortGroup>) => setSpec({ portGroups: groups.map((x, j) => (j === i ? { ...x, ...g } : x)) });
  const text = (v: string) => v.trim() || null;

  const save = async () => {
    setBusy(true);
    try { await api.saveProduct({ ...p, id: p.id }); await loadCatalog(); say('Product saved'); onClose(); } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };
  const priced = p.price ?? { amount: 0, currency: 'INR', source: '', sourceType: 'quote' as const, verifiedOn: new Date().toISOString().slice(0, 10) };
  const numSpec = (label: string, key: keyof Product['specs'], unit?: string) => (
    <Field label={unit ? `${label} (${unit})` : label}><NumInput value={sp[key] as number | null | undefined} min={0} onChange={(v) => setSpec({ [key]: v } as Partial<Product['specs']>)} /></Field>
  );
  return (
    <Modal title={p.id ? 'Edit product' : 'Add product'} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !p.manufacturer.trim() || !p.model.trim()} onClick={save}>Save product</button></>}>
      {p.verification === 'demo' && <div className="notice">This is a demo profile (generic, illustrative). Editing it does not make it a real product: change the manufacturer/model and set the verification status only after checking a datasheet.</div>}
      <div className="grid3">
        <Field label="Manufacturer"><input className="input" value={p.manufacturer} onChange={(e) => setP({ ...p, manufacturer: e.target.value })} /></Field>
        <Field label="Model"><input className="input" value={p.model} onChange={(e) => setP({ ...p, model: e.target.value })} /></Field>
        <Field label="SKU / part number"><input className="input" value={p.sku} onChange={(e) => setP({ ...p, sku: e.target.value })} /></Field>
        <Field label="Category"><select className="input" value={p.category} onChange={(e) => setP({ ...p, category: e.target.value as ProductCategory })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Official product URL"><input className="input" value={p.officialUrl ?? ''} placeholder="https://" onChange={(e) => setP({ ...p, officialUrl: text(e.target.value) })} /></Field>
        <Field label="Datasheet URL"><input className="input" value={p.datasheetUrl ?? ''} placeholder="https://" onChange={(e) => setP({ ...p, datasheetUrl: text(e.target.value) })} /></Field>
      </div>
      <h4 style={{ margin: '8px 0' }}>Specifications (leave blank when not known)</h4>
      <div className="grid3">
        {numSpec('PoE budget', 'poeBudgetW', 'W')}{numSpec('Switching capacity', 'switchingCapacityGbps', 'Gbps')}{numSpec('Throughput', 'throughputMbps', 'Mbps')}
        {numSpec('Rack height', 'rackU', 'U')}{numSpec('Rack capacity', 'totalU', 'U')}{numSpec('Max power draw', 'powerW', 'W')}
        {numSpec('PoE draw (as PD)', 'poeDrawW', 'W')}{numSpec('Max clients', 'maxClients')}{numSpec('Width', 'widthMm', 'mm')}
        {numSpec('Depth', 'depthMm', 'mm')}{numSpec('Height', 'heightMm', 'mm')}{numSpec('Patch ports', 'patchPorts')}
        <Field label="Managed"><select className="input" value={sp.managed == null ? '' : String(sp.managed)} onChange={(e) => setSpec({ managed: e.target.value === '' ? null : e.target.value === 'true' })}><option value="">unknown</option><option value="true">yes</option><option value="false">no</option></select></Field>
        <Field label="Layer 3"><select className="input" value={sp.layer3 == null ? '' : String(sp.layer3)} onChange={(e) => setSpec({ layer3: e.target.value === '' ? null : e.target.value === 'true' })}><option value="">unknown</option><option value="true">yes</option><option value="false">no</option></select></Field>
        <Field label="Rack-mountable"><select className="input" value={sp.rackMountable == null ? '' : String(sp.rackMountable)} onChange={(e) => setSpec({ rackMountable: e.target.value === '' ? null : e.target.value === 'true' })}><option value="">unknown</option><option value="true">yes</option><option value="false">no</option></select></Field>
        <Field label="Wi-Fi standard"><input className="input" value={sp.wifiStandard ?? ''} placeholder="Wi-Fi 6" onChange={(e) => setSpec({ wifiStandard: text(e.target.value) })} /></Field>
        <Field label="PD requires PoE"><select className="input" value={sp.poeRequires ?? ''} onChange={(e) => setSpec({ poeRequires: (e.target.value || null) as PoeClass | null })}><option value="">n/a</option>{POE.filter((x) => x !== 'none').map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
      <div className="row" style={{ margin: '8px 0 4px' }}><h4>Port groups</h4><button className="btn sm right" onClick={() => setSpec({ portGroups: [...groups, { count: 8, media: 'copper', speedMbps: 1000, poe: 'none', role: 'access' }] })}>+ Port group</button></div>
      {groups.length === 0 ? <div className="muted small">No ports recorded: port allocation and PoE checks for this product will show as unverified.</div> : (
        <table className="t"><thead><tr><th>Count</th><th>Media</th><th>Speed (Mbps)</th><th>PoE (max)</th><th>Role</th><th /></tr></thead>
          <tbody>{groups.map((g, i) => (
            <tr key={i}>
              <td style={{ width: 80 }}><NumInput value={g.count} min={1} step={1} onChange={(v) => v && setGroup(i, { count: Math.round(v) })} /></td>
              <td><select className="input" value={g.media} onChange={(e) => setGroup(i, { media: e.target.value as PortGroup['media'] })}><option>copper</option><option>fiber</option></select></td>
              <td style={{ width: 120 }}><NumInput value={g.speedMbps} min={10} onChange={(v) => v && setGroup(i, { speedMbps: v })} /></td>
              <td><select className="input" value={g.poe} onChange={(e) => setGroup(i, { poe: e.target.value as PoeClass })}>{POE.map((x) => <option key={x}>{x}</option>)}</select></td>
              <td><select className="input" value={g.role} onChange={(e) => setGroup(i, { role: e.target.value as PortRole })}>{ROLES.map((x) => <option key={x}>{x}</option>)}</select></td>
              <td><button className="btn sm danger" onClick={() => setSpec({ portGroups: groups.filter((_, j) => j !== i) })}>✕</button></td>
            </tr>))}</tbody></table>
      )}
      <h4 style={{ margin: '12px 0 6px' }}>Price &amp; verification</h4>
      <div className="grid3">
        <Field label="Price"><NumInput value={p.price?.amount ?? null} min={0} onChange={(v) => setP({ ...p, price: v == null ? null : { ...priced, amount: v } })} /></Field>
        <Field label="Currency"><input className="input" disabled={!p.price} value={priced.currency} onChange={(e) => setP({ ...p, price: { ...priced, currency: e.target.value.toUpperCase() } })} /></Field>
        <Field label="Price type"><select className="input" disabled={!p.price} value={priced.sourceType} onChange={(e) => setP({ ...p, price: { ...priced, sourceType: e.target.value as 'quote' } })}><option value="quote">Quote</option><option value="retailer">Retailer</option><option value="manufacturer">Manufacturer</option><option value="technician">Technician estimate</option></select></Field>
        <Field label="Price source (URL or quote no.)"><input className="input" disabled={!p.price} value={priced.source} onChange={(e) => setP({ ...p, price: { ...priced, source: e.target.value } })} /></Field>
        <Field label="Price checked on"><input className="input" type="date" disabled={!p.price} value={priced.verifiedOn.slice(0, 10)} onChange={(e) => setP({ ...p, price: { ...priced, verifiedOn: e.target.value } })} /></Field>
        <Field label="Availability"><select className="input" value={p.availability} onChange={(e) => setP({ ...p, availability: e.target.value as Product['availability'] })}><option value="unknown">Unknown</option><option value="in-stock">In stock</option><option value="out-of-stock">Out of stock</option></select></Field>
        <Field label="Specs verification"><select className="input" value={p.verification} onChange={(e) => setP({ ...p, verification: e.target.value as Product['verification'] })}><option value="demo">Demo profile</option><option value="unverified">Unverified</option><option value="verified">Verified against datasheet</option></select></Field>
        <Field label="Last verified"><input className="input" type="date" value={p.lastVerified?.slice(0, 10) ?? ''} onChange={(e) => setP({ ...p, lastVerified: e.target.value || null })} /></Field>
        <Field label="Warranty"><input className="input" value={p.warranty ?? ''} onChange={(e) => setP({ ...p, warranty: text(e.target.value) })} /></Field>
      </div>
      <Field label="Compatibility / notes"><textarea className="input" rows={2} value={p.notes} onChange={(e) => setP({ ...p, notes: e.target.value })} /></Field>
    </Modal>
  );
}
