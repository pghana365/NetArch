import { useEffect, useState } from 'react';
import { api, type ProjectListItem } from '../api.ts';
import { useStore } from '../store.ts';
import { Card, Field, Modal, NumInput, confirmAction } from '../ui.tsx';
import { DEFAULT_SETTINGS, type CableType, type ProjectSettings } from '@shared/types.ts';
import { CABLE_LABEL } from '@shared/cabling.ts';

export function ProjectsPage() {
  const open = useStore((s) => s.open);
  const say = useStore((s) => s.say);
  const [list, setList] = useState<ProjectListItem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const refresh = () => api.projects().then(setList).catch((e) => say(e.message, true));
  useEffect(() => { void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <div className="pagehead"><h2>Projects</h2><button className="btn primary right" onClick={() => setCreating(true)}>New project</button></div>
      <p className="lead">Each project holds floor plans, requirements, the generated design, survey data and validation results. Everything is stored locally and saved automatically.</p>
      {list === null ? <div className="empty">Loading…</div> : list.length === 0 ? (
        <div className="card"><div className="empty">No projects yet.<br /><br /><button className="btn primary" onClick={() => setCreating(true)}>Create your first project</button></div></div>
      ) : (
        <div className="tablewrap"><table className="t">
          <thead><tr><th>Name</th><th>Organization</th><th>Location</th><th className="num">Floors</th><th className="num">Devices</th><th>Updated</th><th /></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id} className="clickable" onClick={() => open(p.id).catch((e) => say(e.message, true))}>
              <td><strong>{p.name}</strong></td><td>{p.organization || '—'}</td><td>{p.location || '—'}</td><td className="num">{p.floorCount}</td><td className="num">{p.deviceCount}</td>
              <td className="muted">{new Date(p.updatedAt).toLocaleString()}</td>
              <td><button className="btn sm danger" onClick={async (e) => {
                e.stopPropagation();
                if (!confirmAction(`Delete project "${p.name}" and all its files? This cannot be undone.`)) return;
                try { await api.deleteProject(p.id); await refresh(); } catch (er) { say((er as Error).message, true); }
              }}>Delete</button></td>
            </tr>))}</tbody>
        </table></div>
      )}
      {creating && <CreateProject onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateProject({ onClose }: { onClose: () => void }) {
  const open = useStore((s) => s.open);
  const say = useStore((s) => s.say);
  const [f, setF] = useState({ name: '', organization: '', location: '', buildingType: 'Educational institution', floorCount: 1 as number | null, budget: null as number | null, description: '', existingInfrastructure: '' });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const b = await api.createProject({ name: f.name.trim(), organization: f.organization, location: f.location, description: f.description, existingInfrastructure: f.existingInfrastructure, budget: f.budget, building: { name: f.name.trim(), buildingType: f.buildingType, floorCount: f.floorCount ?? 1, info: '' } });
      await open(b.project.id);
      onClose();
    } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <Modal title="New project" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.name.trim()} onClick={go}>Create project</button></>}>
      <Field label="Project name"><input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Organization"><input className="input" value={f.organization} onChange={(e) => setF({ ...f, organization: e.target.value })} /></Field>
        <Field label="Location"><input className="input" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
        <Field label="Building type"><input className="input" value={f.buildingType} onChange={(e) => setF({ ...f, buildingType: e.target.value })} /></Field>
        <Field label="Number of floors"><NumInput value={f.floorCount} min={1} max={200} step={1} onChange={(v) => setF({ ...f, floorCount: v })} /></Field>
      </div>
      <Field label="Overall budget (optional, INR)"><NumInput value={f.budget} min={0} onChange={(v) => setF({ ...f, budget: v })} /></Field>
      <Field label="Existing infrastructure (free text)"><textarea className="input" rows={2} value={f.existingInfrastructure} onChange={(e) => setF({ ...f, existingInfrastructure: e.target.value })} /></Field>
    </Modal>
  );
}

const SETTING_FIELDS: { key: keyof ProjectSettings; label: string; unit: string; help: string; min?: number; max?: number }[] = [
  { key: 'expansionPercent', label: 'Spare-port headroom', unit: '%', help: 'Extra ports provisioned for growth.', min: 0, max: 200 },
  { key: 'apCoverageAreaM2', label: 'Planning area per AP', unit: 'm²', help: 'ASSUMPTION used for AP counts when no survey exists. Replace with survey results.', min: 10, max: 2000 },
  { key: 'clientsPerAp', label: 'Planning clients per AP', unit: 'clients', help: 'ASSUMPTION for capacity-driven AP counts.', min: 1, max: 500 },
  { key: 'rssiThresholdDbm', label: 'Weak-signal threshold', unit: 'dBm', help: 'Survey points below this are treated as weak.', min: -100, max: -30 },
  { key: 'surveyInterpolationRadiusM', label: 'Survey influence radius', unit: 'm', help: 'Grid cells further than this from any measurement are “no data”.', min: 1, max: 50 },
  { key: 'cableSlackFactor', label: 'Cable slack factor', unit: '×', help: 'Multiplies routed length.', min: 1, max: 3 },
  { key: 'serviceLoopM', label: 'Service loop per end', unit: 'm', help: 'Added at each cable end.', min: 0, max: 20 },
  { key: 'dropHeightM', label: 'Vertical drop per end', unit: 'm', help: 'Ceiling/rack to device.', min: 0, max: 20 },
  { key: 'defaultRackU', label: 'Default rack height', unit: 'U', help: 'Used when a rack has no product.', min: 4, max: 60 },
  { key: 'copperMaxM', label: 'Max copper run', unit: 'm', help: 'Structured-cabling limit; longer runs need fiber or an intermediate switch.', min: 10, max: 150 },
];

export function SetupPage() {
  const b = useStore((s) => s.bundle)!;
  const setBundle = useStore((s) => s.setBundle);
  const flush = useStore((s) => s.flush);
  const say = useStore((s) => s.say);
  const [p, setP] = useState(b.project);
  const [bld, setBld] = useState(b.building);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setP(b.project); setBld(b.building); setDirty(false); }, [b.project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<typeof p>) => { setP({ ...p, ...patch }); setDirty(true); };
  const setS = (patch: Partial<ProjectSettings>) => set({ settings: { ...p.settings, ...patch } });

  const save = async () => {
    try {
      if (!(await flush())) return;
      const nb = await api.updateProject(p.id, { name: p.name, organization: p.organization, description: p.description, budget: p.budget, location: p.location, existingInfrastructure: p.existingInfrastructure, settings: p.settings, building: bld ? { name: bld.name, buildingType: bld.buildingType, floorCount: bld.floorCount, info: bld.info } : undefined });
      setBundle(nb); setDirty(false); say('Project saved');
    } catch (e) { say((e as Error).message, true); }
  };

  return (
    <div className="page">
      <div className="pagehead"><h2>Project setup</h2><button className="btn primary right" disabled={!dirty || !p.name.trim()} onClick={save}>{dirty ? 'Save changes' : 'Saved'}</button></div>
      <div className="grid2" style={{ alignItems: 'start', gap: 12 }}>
        <div>
          <Card title="Project">
            <Field label="Name"><input className="input" value={p.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="Organization"><input className="input" value={p.organization} onChange={(e) => set({ organization: e.target.value })} /></Field>
              <Field label="Location"><input className="input" value={p.location} onChange={(e) => set({ location: e.target.value })} /></Field>
              <Field label="Overall budget"><NumInput value={p.budget} min={0} onChange={(v) => set({ budget: v })} /></Field>
              <Field label="Currency"><input className="input" value={p.settings.currency} maxLength={8} onChange={(e) => setS({ currency: e.target.value.toUpperCase() })} /></Field>
              <Field label="Hardware budget (optional)"><NumInput value={p.settings.hardwareBudget} min={0} onChange={(v) => setS({ hardwareBudget: v })} /></Field>
              <Field label="Installation budget (optional)"><NumInput value={p.settings.installationBudget} min={0} onChange={(v) => setS({ installationBudget: v })} /></Field>
            </div>
            <Field label="Description"><textarea className="input" rows={3} value={p.description} onChange={(e) => set({ description: e.target.value })} /></Field>
            <Field label="Existing infrastructure"><textarea className="input" rows={3} value={p.existingInfrastructure} onChange={(e) => set({ existingInfrastructure: e.target.value })} /></Field>
          </Card>
          {bld && (
            <Card title="Building">
              <div className="grid3">
                <Field label="Name"><input className="input" value={bld.name} onChange={(e) => { setBld({ ...bld, name: e.target.value }); setDirty(true); }} /></Field>
                <Field label="Type"><input className="input" value={bld.buildingType} onChange={(e) => { setBld({ ...bld, buildingType: e.target.value }); setDirty(true); }} /></Field>
                <Field label="Floors"><NumInput value={bld.floorCount} min={1} max={200} step={1} onChange={(v) => { if (v) { setBld({ ...bld, floorCount: Math.round(v) }); setDirty(true); } }} /></Field>
              </div>
            </Card>
          )}
        </div>
        <div>
          <Card title="Planning assumptions">
            <p className="muted small" style={{ marginTop: 0 }}>These drive the generator and validator. Every value that comes from here is reported as an assumption, never as a measurement.</p>
            <div className="grid2">
              {SETTING_FIELDS.map((f) => (
                <Field key={f.key} label={`${f.label} (${f.unit})`} hint={f.help}>
                  <NumInput value={p.settings[f.key] as number} min={f.min} max={f.max} onChange={(v) => v != null && setS({ [f.key]: v } as Partial<ProjectSettings>)} />
                </Field>
              ))}
            </div>
          </Card>
          <Card title={`Cable prices per metre (${p.settings.currency})`}>
            <p className="muted small" style={{ marginTop: 0 }}>Enter your supplier prices. Leave blank if unknown: cable cost is then reported as incomplete rather than guessed.</p>
            <div className="grid3">
              {(Object.keys(CABLE_LABEL) as CableType[]).map((t) => (
                <Field key={t} label={CABLE_LABEL[t]}>
                  <NumInput value={p.settings.cablePricePerM[t] ?? null} min={0} onChange={(v) => { const m = { ...p.settings.cablePricePerM }; if (v == null) delete m[t]; else m[t] = v; setS({ cablePricePerM: m }); }} />
                </Field>
              ))}
            </div>
            <button className="btn sm" onClick={() => { setS({ ...DEFAULT_SETTINGS, currency: p.settings.currency, cablePricePerM: p.settings.cablePricePerM, hardwareBudget: p.settings.hardwareBudget, installationBudget: p.settings.installationBudget }); }}>Reset assumptions to defaults</button>
          </Card>
        </div>
      </div>
    </div>
  );
}
