import { useEffect, useState } from 'react';
import type { Requirement, RequirementCategory } from '@shared/types.ts';
import { REQUIREMENT_DEFS, defOf, newRequirement } from '@shared/requirements.ts';
import { api, type AiStatus } from '../api.ts';
import { useStore } from '../store.ts';
import { Badge, Card, NumInput } from '../ui.tsx';

const CATS: { id: RequirementCategory; label: string }[] = [
  { id: 'endpoints', label: 'Endpoints & users' }, { id: 'equipment', label: 'Equipment counts' }, { id: 'technical', label: 'Technical requirements' },
  { id: 'preferences', label: 'Preferences' }, { id: 'constraints', label: 'Site constraints' }, { id: 'budget', label: 'Budget limits' },
];

export function RequirementsPage() {
  const bundle = useStore((s) => s.bundle)!;
  const update = useStore((s) => s.update);
  const say = useStore((s) => s.say);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  useEffect(() => { api.aiStatus().then(setAi).catch(() => setAi(null)); }, []);

  const reqs = bundle.requirements;
  const accepted = reqs.filter((r) => r.status === 'accepted');
  const candidates = reqs.filter((r) => r.status === 'candidate');
  const patch = (id: string, p: Partial<Requirement>) => update('requirements', (rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const extract = async () => {
    setBusy(true); setWarning(null);
    try {
      const res = await api.extract(bundle.project.id, text);
      if (res.warning) setWarning(res.warning);
      if (!res.candidates.length) say('No requirements recognised. Add them manually below.', true);
      else {
        update('requirements', (rs) => [...rs, ...res.candidates.map((c) => ({ ...c, projectId: bundle.project.id }))]);
        say(`${res.candidates.length} candidate requirement${res.candidates.length === 1 ? '' : 's'} found (${res.mode === 'ai' ? 'AI' : 'keyword matching'}). Review and accept them.`);
      }
    } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };

  const used = new Set(reqs.map((r) => r.key));
  const available = REQUIREMENT_DEFS.filter((d) => !used.has(d.key));

  return (
    <div className="page">
      <div className="pagehead"><h2>Requirements</h2></div>
      <p className="lead">Requirements drive the generated design. Quantities are marked <em>fixed</em> (a count you know) or <em>estimate</em> (reported as an estimate everywhere). Nothing is assumed silently: anything you leave out is listed as missing in the design report.</p>

      <Card title="Describe the project in plain language" actions={ai && (ai.configured ? <Badge kind="ai">AI: {ai.model}</Badge> : <Badge kind="unv">AI not configured — keyword matching</Badge>)}>
        <textarea className="input" rows={4} value={text} placeholder="e.g. 2-floor school with 40 desktop PCs, 6 IP cameras, 20 classrooms, guest Wi-Fi and a separate VLAN for staff. Budget 8 lakh." onChange={(e) => setText(e.target.value)} aria-label="Project description" />
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn primary" disabled={busy || !text.trim()} onClick={extract}>{busy ? 'Extracting…' : 'Extract requirements'}</button>
          <span className="muted small">Extracted items are only <strong>candidates</strong> until you accept them.{ai && !ai.configured && ' Set AI_API_KEY and AI_MODEL on the server for AI extraction.'}</span>
        </div>
        {warning && <div className="notice" style={{ marginTop: 8 }}>{warning}</div>}
      </Card>

      {candidates.length > 0 && (
        <Card title={`Candidates to review (${candidates.length})`} actions={<><button className="btn sm" onClick={() => update('requirements', (rs) => rs.map((r) => (r.status === 'candidate' ? { ...r, status: 'accepted' } : r)))}>Accept all</button><button className="btn sm danger" onClick={() => update('requirements', (rs) => rs.filter((r) => r.status !== 'candidate'))}>Discard all</button></>}>
          <table className="t">
            <thead><tr><th>Requirement</th><th>Value</th><th>Source</th><th /></tr></thead>
            <tbody>{candidates.map((r) => (
              <tr key={r.id}>
                <td>{defOf(r.key)?.label ?? r.key}<div className="faint small">{r.description}</div></td>
                <td><ValueEditor r={r} onChange={(v) => patch(r.id, { value: v })} /></td>
                <td><Badge kind={r.source === 'ai' ? 'ai' : 'tech'}>{r.source}</Badge></td>
                <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm primary" onClick={() => patch(r.id, { status: 'accepted' })}>Accept</button> <button className="btn sm" onClick={() => update('requirements', (rs) => rs.filter((x) => x.id !== r.id))}>Reject</button></td>
              </tr>))}</tbody>
          </table>
        </Card>
      )}

      {CATS.map((cat) => {
        const rows = accepted.filter((r) => defOf(r.key)?.category === cat.id);
        const opts = available.filter((d) => d.category === cat.id);
        return (
          <Card key={cat.id} title={cat.label}>
            {rows.length === 0 ? <div className="muted small" style={{ marginBottom: 8 }}>None recorded.</div> : (
              <table className="t" style={{ marginBottom: 8 }}>
                <thead><tr><th style={{ width: '34%' }}>Requirement</th><th style={{ width: 180 }}>Value</th><th>Kind</th><th>Priority</th><th>Source</th><th /></tr></thead>
                <tbody>{rows.map((r) => {
                  const def = defOf(r.key)!;
                  return (
                    <tr key={r.id}>
                      <td>{def.label}{def.help && <div className="faint small">{def.help}</div>}</td>
                      <td><div className="row"><ValueEditor r={r} onChange={(v) => patch(r.id, { value: v })} />{def.unit && <span className="muted small">{def.unit}</span>}</div></td>
                      <td>{def.quantity ? <select className="input" value={r.quantityKind ?? 'estimate'} onChange={(e) => patch(r.id, { quantityKind: e.target.value as Requirement['quantityKind'] })}><option value="fixed">Fixed</option><option value="estimate">Estimate</option></select> : <span className="faint">—</span>}</td>
                      <td><select className="input" value={r.priority} onChange={(e) => patch(r.id, { priority: e.target.value as Requirement['priority'] })}><option value="mandatory">Mandatory</option><option value="preferred">Preferred</option></select></td>
                      <td><Badge kind={r.source === 'technician' ? 'tech' : r.source === 'ai' ? 'ai' : 'calc'}>{r.source}</Badge></td>
                      <td><button className="btn sm danger" aria-label={`Remove ${def.label}`} onClick={() => update('requirements', (rs) => rs.filter((x) => x.id !== r.id))}>✕</button></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            )}
            {opts.length > 0 && (
              <select className="input" style={{ maxWidth: 360 }} value="" aria-label={`Add requirement to ${cat.label}`} onChange={(e) => {
                const d = defOf(e.target.value); if (!d) return;
                const init = d.valueType === 'number' ? 0 : d.valueType === 'boolean' ? true : '';
                update('requirements', (rs) => [...rs, newRequirement(bundle.project.id, d.key, init, { source: 'technician', status: 'accepted', quantityKind: d.quantity ? 'fixed' : null, description: d.label })]);
              }}>
                <option value="">+ Add requirement…</option>
                {opts.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select>
            )}
          </Card>
        );
      })}
    </div>
  );
}

function ValueEditor({ r, onChange }: { r: Requirement; onChange: (v: Requirement['value']) => void }) {
  const def = defOf(r.key);
  if (def?.valueType === 'boolean') return <select className="input" value={String(r.value === true)} onChange={(e) => onChange(e.target.value === 'true')}><option value="true">Yes</option><option value="false">No</option></select>;
  if (def?.valueType === 'number') return <NumInput value={typeof r.value === 'number' ? r.value : null} min={0} onChange={(v) => onChange(v ?? 0)} />;
  return <input className="input" value={String(r.value ?? '')} onChange={(e) => onChange(e.target.value)} />;
}
