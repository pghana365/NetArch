import { planFiles } from '@shared/planEvidence.ts';
import { fileUrl } from '../api.ts';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { ValidationResult, ValidationStatus } from '@shared/types.ts';
import { buildReport } from '@shared/report.ts';
import { api, reportUrl, type AiStatus } from '../api.ts';
import { useStore } from '../store.ts';
import { useDerived } from '../derived.ts';
import { Badge, Card, StatusBadge, download, fmt } from '../ui.tsx';

const CATS = ['overall', 'hardware', 'connectivity', 'power', 'physical', 'wifi', 'budget', 'expansion'] as const;
const ORDER: Record<ValidationStatus, number> = { fail: 0, warning: 1, unverified: 2, pass: 3 };

export function ValidationPage() {
  const bundle = useStore((s) => s.bundle)!;
  const go = useStore((s) => s.go);
  const select = useStore((s) => s.select);
  const setFloor = useStore((s) => s.setFloor);
  const say = useStore((s) => s.say);
  const { results, summary } = useDerived();
  const [status, setStatus] = useState<'all' | ValidationStatus>('all');
  const [cat, setCat] = useState<'all' | (typeof CATS)[number]>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [explained, setExplained] = useState<Record<string, string>>({});
  useEffect(() => { api.aiStatus().then(setAi).catch(() => setAi(null)); }, []);

  const rows = useMemo(() => results.filter((r) => (status === 'all' || r.status === status) && (cat === 'all' || r.category === cat)).sort((a, b) => ORDER[a.status] - ORDER[b.status]), [results, status, cat]);

  const jump = (a: ValidationResult['affected'][number]) => {
    if (a.kind === 'device') { const d = bundle.devices.find((x) => x.id === a.id); if (d?.floorId) { setFloor(d.floorId); select({ kind: 'device', id: d.id }); go('floors'); } else { select({ kind: 'device', id: a.id }); go('design'); } }
    else if (a.kind === 'floor') { setFloor(a.id); go('floors'); }
    else go('design');
  };
  const explain = async (r: ValidationResult) => {
    try { const x = await api.explain({ title: r.title, description: r.description, recommendation: r.recommendation, rule: r.rule, status: r.status }); setExplained((e) => ({ ...e, [r.id]: x.text })); } catch (e) { say((e as Error).message, true); }
  };

  return (
    <div className="page">
      <div className="pagehead"><h2>Validation</h2>
        <span className="right row"><Badge kind="fail">{summary.fail} fail</Badge><Badge kind="warning">{summary.warning} warning</Badge><Badge kind="unverified">{summary.unverified} unverified</Badge><Badge kind="pass">{summary.pass} pass</Badge></span></div>
      <p className="lead">Every check is a deterministic rule evaluated on the current design. <em>Unverified</em> means the data needed to decide is missing — it is never reported as a pass. A fully green result still only means the recorded data is internally consistent; it is not a substitute for engineering review or an on-site survey.</p>
      {results.length === 0 ? <div className="card"><div className="empty">Nothing to validate yet. Generate a design first.</div></div> : (
        <>
          {summary.fullyValidated ? <div className="notice pass"><strong>All checks pass</strong> on the current data.</div> : summary.fail > 0 ? <div className="notice fail"><strong>{summary.fail} blocking issue(s).</strong> The design must not be treated as deployable.</div> : <div className="notice"><strong>No failures</strong>, but {summary.warning} warning(s) and {summary.unverified} unverified item(s) remain.</div>}
          <div className="row wrap" style={{ margin: '8px 0' }}>
            <select className="input" style={{ width: 150 }} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status filter"><option value="all">All statuses</option><option value="fail">Fail</option><option value="warning">Warning</option><option value="unverified">Unverified</option><option value="pass">Pass</option></select>
            <select className="input" style={{ width: 150 }} value={cat} onChange={(e) => setCat(e.target.value as typeof cat)} aria-label="Category filter"><option value="all">All categories</option>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
            <span className="muted small">{rows.length} of {results.length}</span>
            {ai && !ai.configured && <span className="faint small right">AI explanations unavailable (AI not configured)</span>}
          </div>
          <div className="tablewrap" style={{ maxHeight: 'none' }}>
            <table className="t"><thead><tr><th style={{ width: 90 }}>Status</th><th style={{ width: 100 }}>Category</th><th>Finding</th></tr></thead>
              <tbody>{rows.map((r) => (
                <Fragment key={r.id}>
                  <tr className="clickable" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    <td><StatusBadge s={r.status} /></td><td>{r.category}</td><td><strong>{r.title}</strong><span className="faint mono small"> {r.rule}</span></td>
                  </tr>
                  {open === r.id && (
                    <tr key={r.id + 'd'}><td /><td colSpan={2}>
                      <p style={{ margin: '0 0 6px' }}>{r.description}</p>
                      {r.recommendation && <p style={{ margin: '0 0 6px' }}><strong>Recommended action:</strong> {r.recommendation}</p>}
                      {r.affected.length > 0 && <div className="row wrap small" style={{ marginBottom: 6 }}>Affected: {r.affected.slice(0, 12).map((a, i) => <button key={i} className="btn sm" onClick={() => jump(a)}>{a.kind === 'device' ? bundle.devices.find((d) => d.id === a.id)?.name ?? 'device' : a.kind === 'floor' ? bundle.floors.find((f) => f.id === a.id)?.name ?? 'floor' : a.kind}</button>)}{r.affected.length > 12 && <span className="muted">+{r.affected.length - 12} more</span>}</div>}
                      {ai?.configured && <button className="btn sm" onClick={() => explain(r)}>Explain with AI</button>}
                      {explained[r.id] && <div className="notice info" style={{ marginTop: 6 }}><Badge kind="ai">AI explanation</Badge> {explained[r.id]}<div className="faint small">AI-generated commentary on a deterministic result. Not engineering approval.</div></div>}
                    </td></tr>
                  )}
                </Fragment>
              ))}</tbody></table>
          </div>
        </>
      )}
    </div>
  );
}

export function ReportsPage() {
  const bundle = useStore((s) => s.bundle)!;
  const catalog = useStore((s) => s.catalog);
  const flush = useStore((s) => s.flush);
  const { summary } = useDerived();
  const model = useMemo(() => buildReport(bundle, catalog), [bundle, catalog]);
  const id = bundle.project.id;
  const exp = async (kind: string) => { if (await flush()) download(reportUrl(id, kind)); };
  const archive = async () => {
    if (!(await flush())) return;
    const state = useStore.getState();
    if (!state.bundle || state.bundle.project.id !== id) return;
    // Room edits can archive floor evidence server-side during the flush.
    const {project, catalog: savedCatalog} = await api.pilotInputs(id);
    const originals: Record<string,string> = {};
    for (const file of planFiles(project.floors)) {
      const response = await fetch(fileUrl(file.storedName));
      const blob = await response.blob();
      if (!response.ok || blob.size !== file.size) throw new Error('Missing plan: '+file.originalName);
      originals[file.storedName] = await new Promise<string>((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    const report = buildReport(project, savedCatalog);
    const selected = new Set([...project.devices, ...project.racks].map(item => item.productId));
    const record = {
      format: 'netarch-pilot-v1', capturedAt: report.generatedAt,
      scope: 'Current project view. Last generation notes can predate edits. Original plans embedded as data URLs. Other uploads referenced separately.',
      project, originals, selectedProducts: savedCatalog.filter(p => selected.has(p.id)),
      lastGeneration: state.planReport, cables: report.cableSchedule, costs: report.cost,
      validation: report.validation, evidence: report.evidence,
      wifi: report.wifi.map(w => ({ floorId:w.floorId, recommendations:w.recommendations })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(record,null,2)], { type:'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pilot-' + id + '-' + report.generatedAt.replace(/[:.]/g,'-') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const files: [string, string, string][] = [
    ['report.pdf', 'Design report (PDF)', 'Summary, assumptions, equipment, cost, cabling, ports, racks, networks, Wi-Fi, validation.'],
    ['equipment.csv', 'Equipment list (CSV)', 'Bill of materials with specifications, prices and price notes.'],
    ['cables.csv', 'Cable schedule (CSV)', 'One row per cable with ports, media, route, installation status and length breakdown.'],
    ['ports.csv', 'Port allocation (CSV)', 'Port-by-port assignment per device.'],
    ['racks.csv', 'Rack layout (CSV)', 'Rack positions per device.'],
    ['networks.csv', 'Logical networks (CSV)', 'VLANs and subnets with the basis of each number.'],
    ['cost.csv', 'Cost breakdown (CSV)', 'Hardware and cable cost with explicit unknowns.'],
    ['evidence.csv', 'Engineering evidence (CSV)', 'Sources, field references, verification gaps and review dates.'],
    ['validation.csv', 'Validation results (CSV)', 'All rule results with status and recommended action.'],
  ];
  return (
    <div className="page">
      <div className="pagehead"><h2>Documentation &amp; export</h2></div>
      <p className="lead">Exports are generated on the server from the saved project. Unknown values are exported as unknown — never as zero or an estimate without a label.</p>
      <div className="grid2" style={{ alignItems: 'start', gap: 12 }}>
        <Card title="Downloads">
          {files.map(([k, t, d]) => (
            <div key={k} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--line-2)' }}>
              <div style={{ flex: 1 }}><strong>{t}</strong><div className="muted small">{d}</div></div>
              <button className="btn" onClick={() => exp(k)}>Download</button>
            </div>
          ))}
        </Card>
        <Card title="Report readiness">
          <button className="btn" onClick={()=>archive().catch(e=>useStore.getState().say("Pilot export failed. "+e.message,true))}>Save pilot record (JSON)</button>
          <p className="small">Save immediately after generation, before edits or reload. JSON and PDF include original and superseded floor plans. Restrict access and archive all uploads separately.</p>
          <dl className="kv">
            <dt>Devices</dt><dd>{bundle.devices.length}</dd>
            <dt>Connections</dt><dd>{bundle.connections.length}</dd>
            <dt>Equipment lines</dt><dd>{model.equipment.length}</dd>
            <dt>Known cost</dt><dd>{fmt(model.cost.grandTotalKnown, 2)} {model.cost.currency} {model.cost.complete ? '(complete)' : '(INCOMPLETE)'}</dd>
            <dt>Validation</dt><dd>{summary.fail} fail · {summary.warning} warn · {summary.unverified} unverified · {summary.pass} pass</dd>
            <dt>Wi-Fi surveys</dt><dd>{bundle.surveys.length}{bundle.surveys.some((s) => s.synthetic) ? ' (includes synthetic data)' : ''}</dd>
          </dl>
          {summary.fail > 0 && <div className="notice fail" style={{ marginTop: 8 }}>The design has failing checks. The PDF states this prominently.</div>}
          {!model.cost.complete && <div className="notice" style={{ marginTop: 8 }}>Cost is incomplete; the report lists what is missing.</div>}
        </Card>
      </div>
    </div>
  );
}
