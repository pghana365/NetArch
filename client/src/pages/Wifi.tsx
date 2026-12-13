import { useMemo, useRef, useState } from 'react';
import type { Survey } from '@shared/types.ts';
import { analyzeSurvey, compareSurveys, matchesFloor, classifyHeatmap, interpretationStats, recommendAps, recommendFromInterpretation, surveyImageToCanvas, type ApRecommendation } from '@shared/wifi.ts';
import { useStore } from '../store.ts';
import { api, fileUrl } from '../api.ts';
import { PlanCanvas } from '../PlanCanvas.tsx';
import { Badge, Card, Field, Modal, NumInput, confirmAction, fmt } from '../ui.tsx';
import { DeviceGlyph } from '../shapes.tsx';
import { planToCanvas } from '@shared/wifi.ts';

const rssiColor = (v: number, th: number) => (v >= th + 15 ? '#15803d' : v >= th ? '#84cc16' : v >= th - 8 ? '#f59e0b' : '#dc2626');
const CLS_COLOR = { S: 'rgba(21,128,61,.45)', M: 'rgba(245,158,11,.45)', W: 'rgba(220,38,38,.5)' } as const;
const TYPE_NAME: Record<Survey['sourceType'], string> = { 'structured-csv': 'CSV measurements', 'structured-json': 'JSON measurements', 'heatmap-image': 'Heatmap image (inferred)', 'pdf-report': 'PDF report (stored only)', unsupported: 'Unsupported' };

export function WifiPage() {
  const bundle = useStore((s) => s.bundle)!;
  const floorId = useStore((s) => s.floorId);
  const setFloor = useStore((s) => s.setFloor);
  const updateSurvey = useStore((s) => s.updateSurvey);
  const removeSurvey = useStore((s) => s.removeSurvey);
  const reload = useStore((s) => s.reload);
  const say = useStore((s) => s.say);
  const floor = bundle.floors.find((f) => f.id === floorId) ?? bundle.floors[0] ?? null;
  const surveys = bundle.surveys.filter((s) => s.floorId === floor?.id);
  const [sid, setSid] = useState<string | null>(null);
  const sv = surveys.find((s) => s.id === sid) ?? surveys[0] ?? null;
  const [band, setBand] = useState<{ surveyId?: string; value: 'all' | '2.4' | '5' | '6' }>({ value: 'all' });
  const [upload, setUpload] = useState(false);
  const [show, setShow] = useState({ heat: true, points: true, aps: true, recs: true, image: true });

  // A hidden band filter from another survey can suppress all points.
  const activeBand = band.surveyId === sv?.id ? band.value : 'all';
  const [target, setTarget] = useState({ id: '', ssid: '', baseline: '' });
  const ssid = target.id === sv?.id ? target.ssid : '';
  const baseline = target.id === sv?.id ? surveys.find(s => s.id === target.baseline) : undefined;
  const staleImage = sv?.sourceType === 'heatmap-image' && (!floor || !sv.frame || !matchesFloor(sv,floor));
  const settings = bundle.project.settings;
  const networks = useMemo(() => [...new Set(sv?.measurements.flatMap(m => m.ssid ? [m.ssid] : []))], [sv]);
  const comparison = useMemo(() => baseline && sv && floor && activeBand !== 'all' && ssid
    ? compareSurveys(baseline, sv, floor, settings, activeBand, ssid) : null,
    [baseline, sv, floor, settings, activeBand, ssid]);
  const analysis = useMemo(() => (floor && sv && sv.measurements.length ? analyzeSurvey(sv, floor, bundle.rooms, settings, activeBand, ssid) : null), [floor, sv, bundle.rooms, settings, activeBand, ssid]);
  const recs: ApRecommendation[] = useMemo(() => {
    if (!floor || !sv) return [];
    if (analysis) return recommendAps(analysis, floor, bundle.devices, sv.observedAps, settings, bundle.requirements, bundle.floors.length);
    if (sv.interpretation) return recommendFromInterpretation(sv.interpretation, sv, floor);
    return [];
  }, [analysis, floor, sv, bundle.devices, settings, bundle.requirements, bundle.floors.length]);
  const bands = useMemo(() => (sv ? [...new Set(sv.measurements.map((m) => m.band).filter(Boolean))] as string[] : []), [sv]);

  if (!floor) return <div className="page"><div className="pagehead"><h2>Wi-Fi survey</h2></div><div className="card"><div className="empty">Add a floor on the Floor plans page first.</div></div></div>;

  const saveSurvey = async (patch: Partial<Survey>) => { if (!sv) return; try { updateSurvey(await api.patchSurvey(sv.id, patch)); } catch (e) { say((e as Error).message, true); } };
  const interpret = async (legend: 'warm-strong' | 'cool-strong') => {
    if (!sv?.file) return;
    try {
      const img = new Image(); img.src = fileUrl(sv.file.storedName);
      await img.decode();
      const max = 1200, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
      const cx = cv.getContext('2d', { willReadFrequently: true })!; cx.drawImage(img, 0, 0, cv.width, cv.height);
      const it = classifyHeatmap(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, legend);
      // express in original image pixel space
      await saveSurvey({ interpretation: { ...it, imageW: sv.imageW, imageH: sv.imageH } });
    } catch (e) { say(`Could not interpret the image: ${(e as Error).message}`, true); }
  };

  return (
    <div className="workarea">
      <div className="workspace">
        <div className="toolbar">
          <select className="input" style={{ width: 160 }} value={floor.id} onChange={(e) => { setFloor(e.target.value); setSid(null); }} aria-label="Floor">{bundle.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
          <select className="input" style={{ width: 230 }} value={sv?.id ?? ''} onChange={(e) => setSid(e.target.value)} aria-label="Survey" disabled={!surveys.length}>
            {surveys.length === 0 && <option>No surveys for this floor</option>}
            {surveys.map((s) => <option key={s.id} value={s.id}>{s.name}{s.synthetic ? ' [synthetic]' : ''}</option>)}
          </select>
          <button className="btn sm primary" onClick={() => setUpload(true)}>Import survey</button>
          {bands.length > 0 && <select className="input" style={{ width: 100 }} value={activeBand} onChange={(e) => setBand({ surveyId: sv?.id, value: e.target.value as typeof activeBand })} aria-label="Band"><option value="all">All bands</option>{bands.map((b) => <option key={b} value={b}>{b} GHz</option>)}</select>}
          <span className="sep" />
          <label className="check"><input type="checkbox" checked={show.heat} onChange={(e) => setShow({ ...show, heat: e.target.checked })} /> Coverage</label>
          <label className="check"><input type="checkbox" checked={show.points} onChange={(e) => setShow({ ...show, points: e.target.checked })} /> Points</label>
          <label className="check"><input type="checkbox" checked={show.aps} onChange={(e) => setShow({ ...show, aps: e.target.checked })} /> APs</label>
          <label className="check"><input type="checkbox" checked={show.recs} onChange={(e) => setShow({ ...show, recs: e.target.checked })} /> Recommendations</label>
        </div>
        {sv?.synthetic && <div className="notice" style={{ margin: 8 }}><strong>Synthetic demonstration data.</strong> This survey is flagged as not real. It must not be used to size or approve a design.</div>}
        <PlanCanvas
          floor={floor}
          overlay={analysis && show.heat ? (
            <div className="legend"><strong>Interpolated coverage</strong>
              <div>Dots = {sv?.synthetic ? 'synthetic samples' : 'direct readings'}</div>
              <div>Faint fill = low confidence</div>
              <div className="li"><i style={{ background: 'rgba(21,128,61,.55)' }} />≥ {analysis.thresholdDbm} dBm</div>
              <div className="li"><i style={{ background: 'rgba(220,38,38,.55)' }} />&lt; {analysis.thresholdDbm} dBm (weak)</div>
              <div className="li"><i style={{ background: '#e5e7eb' }} />unsurveyed</div>
            </div>
          ) : sv?.interpretation ? (
            <div className="legend"><strong>Image-inferred classes</strong><div className="li"><i style={{ background: CLS_COLOR.S }} />strong</div><div className="li"><i style={{ background: CLS_COLOR.M }} />medium</div><div className="li"><i style={{ background: CLS_COLOR.W }} />weak</div><div className="faint">Colours only. Not measured.</div></div>
          ) : undefined}
        >
          {({ k }) => (
            <g>
              {sv?.sourceType === 'heatmap-image' && sv.file && !staleImage && show.image && (
                <image href={fileUrl(sv.file.storedName)} width={sv.imageW} height={sv.imageH} opacity={sv.alignment.opacity} preserveAspectRatio="none"
                  transform={`translate(${sv.alignment.x} ${sv.alignment.y}) rotate(${sv.alignment.rotationDeg}) scale(${sv.alignment.scale})`} />
              )}
              {sv?.interpretation && !staleImage && show.heat && sv.interpretation.cells.split('').map((c, i) => {
                if (c === 'N') return null;
                const it = sv.interpretation!;
                const p0 = surveyImageToCanvas({ x: (i % it.cols) * (it.imageW / it.cols), y: Math.floor(i / it.cols) * (it.imageH / it.rows) }, sv.alignment);
                const w = (it.imageW / it.cols) * sv.alignment.scale, h = (it.imageH / it.rows) * sv.alignment.scale;
                return <rect key={i} x={p0.x} y={p0.y} width={w} height={h} fill={CLS_COLOR[c as 'S' | 'M' | 'W']} transform={`rotate(${sv.alignment.rotationDeg} ${p0.x} ${p0.y})`} />;
              })}
              {analysis && show.heat && analysis.cells.map((c, i) => (
                <rect key={i} x={c.x - analysis.cellWidth / 2} y={c.y - analysis.cellHeight / 2}
                  width={analysis.cellWidth} height={analysis.cellHeight}
                  opacity={!c.support ? .25 : c.support < 3 ? .14 : .38}
                  fill={c.cls === 'N' ? '#94a3b8' : c.cls === 'W' ? '#dc2626' : '#15803d'}>
                  <title>{c.value == null ? 'Unsurveyed' : `Estimate from ${c.support} locations: ${fmt(c.value, 1)} dBm`}</title>
                </rect>
              ))}
              {analysis && show.points && analysis.points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={3.5 / k} fill={rssiColor(p.rssi, analysis.thresholdDbm)} stroke="#fff" strokeWidth={1 / k}><title>{p.rssi} dBm</title></circle>)}
              {show.aps && bundle.devices.filter((d) => d.type === 'access-point' && d.floorId === floor.id).map((d) => <DeviceGlyph key={d.id} d={d} k={k} dim={d.status !== 'existing'} />)}
              {show.aps && sv && matchesFloor(sv, floor) && sv.observedAps.filter(o => activeBand === 'all' || !o.band || activeBand === o.band).map((o, i) => { const p = planToCanvas(o, floor); return <g key={i}><path d={`M${p.x},${p.y - 9 / k} l${8 / k},${16 / k} h${-16 / k} z`} fill="#6d28d9" stroke="#fff" strokeWidth={1 / k} /><text x={p.x} y={p.y + 28 / k} fontSize={10 / k} textAnchor="middle" fill="#4c1d95" stroke="#fff" strokeWidth={3 / k} paintOrder="stroke">{o.name} (observed)</text></g>; })}
              {show.recs && recs.map((r) => (
                <g key={r.id} transform={`translate(${r.x} ${r.y})`}>
                  <circle r={13 / k} fill="none" stroke={r.kind === 'add-ap' ? '#dc2626' : '#d97706'} strokeWidth={2.5 / k} strokeDasharray={`${4 / k}`} />
                  <text textAnchor="middle" dy={4 / k} fontSize={13 / k} fontWeight={700} fill={r.kind === 'add-ap' ? '#dc2626' : '#d97706'}>{r.kind === 'add-ap' ? '+' : '?'}</text>
                  <title>{r.reason}</title>
                </g>
              ))}
            </g>
          )}
        </PlanCanvas>
      </div>
      <aside className="inspector" aria-label="Survey details">
        {!sv ? (
          <div className="body">
            <h3>Wi-Fi survey analysis</h3>
            <p className="muted">Import measured data to analyse coverage. Supported:</p>
            <ul className="small muted" style={{ paddingLeft: 18 }}>
              <li><strong>CSV / JSON</strong> with x, y, rssi (and optional band, channel, SSID). Coordinates need an explicit unit (metres or pixels).</li>
              <li><strong>Heatmap image</strong> (PNG/JPG): align it to the plan; only colour-based, inferred analysis is possible.</li>
              <li><strong>PDF report</strong>: stored for reference, not analysed.</li>
            </ul>
            <p className="small muted">No survey values are ever invented. If you have no survey, the design uses clearly labelled planning assumptions instead.</p>
            <button className="btn primary" onClick={() => setUpload(true)}>Import survey</button>
          </div>
        ) : (
          <>
            <div className="head"><strong>{sv.name}</strong>{sv.synthetic && <Badge kind="demo">synthetic</Badge>}<button className="btn sm danger right" onClick={async () => { if (!confirmAction(`Delete survey "${sv.name}"?`)) return; try { await api.deleteSurvey(sv.id); removeSurvey(sv.id); setSid(null); } catch (e) { say((e as Error).message, true); } }}>Delete</button></div>
            <div className="body">
              <dl className="kv" style={{ marginBottom: 8 }}>
                <dt>Source</dt><dd>{TYPE_NAME[sv.sourceType]}</dd>
                <dt>File</dt><dd>{sv.file?.originalName ?? '—'}</dd>
                <dt>Imported</dt><dd>{new Date(sv.createdAt).toLocaleString()}</dd>
                {sv.measurements.length > 0 && <><dt>Measurements</dt><dd>{sv.measurements.length} rows</dd></>}
              </dl>
              {sv.parseNotes.map((n, i) => <div key={i} className="notice info small">{n}</div>)}
              {!floor.pxPerM && <div className="notice">The floor scale is not calibrated: radii and areas fall back to proportions of the plan, and metre-based coordinates cannot be imported.</div>}

              {sv.measurements.length > 0 && <>
                {networks.length > 0 && <Field label="Network (SSID)">
                  <select className="input" value={ssid} onChange={e => setTarget({ id: sv.id, ssid: e.target.value, baseline: '' })}>
                    <option value="">All networks</option>
                    {networks.map(name => <option key={name} value={name}>{name}</option>)}
                  </select>
                </Field>}
                {!analysis && <div className="notice">{matchesFloor(sv, floor)
                  ? 'No valid points for this network and band.'
                  : 'Plan or calibration changed. Re-import the original measurements to realign them.'}</div>}
                <div className="small muted">Filters apply to this view. Validation and PDF use all networks and bands from the last structured field import.</div>
              </>}
              {analysis && (
                <>
                  <h4 style={{ margin: '10px 0 6px' }}>{sv.synthetic ? 'Synthetic' : 'Measured'} statistics{activeBand !== 'all' ? ` (${activeBand} GHz)` : ''}</h4>
                  <dl className="kv">
                    <dt>Confidence</dt><dd>{analysis.confidence} (sampling)</dd>
                    <dt>Density</dt><dd>{analysis.density == null ? 'Uncalibrated' : `${analysis.density} locations / 100 m²`}</dd>
                    <dt>Locations</dt><dd>{analysis.usedPoints} ({analysis.count} rows)</dd>
                    <dt>RSSI min / mean / max</dt><dd>{analysis.min} / {analysis.mean} / {analysis.max} dBm</dd>
                    <dt>Median</dt><dd>{analysis.median} dBm</dd>
                    <dt>Weak points</dt><dd><strong>{analysis.weakPointCount}</strong> ({analysis.weakPointPct}%) below {analysis.thresholdDbm} dBm</dd>
                  </dl>
                  <h4 style={{ margin: '10px 0 6px' }}>Interpolated coverage</h4>
                  <div className="bar" aria-label="coverage split" style={{ display: 'flex' }}><i style={{ width: `${analysis.goodPct}%`, background: '#15803d' }} /><i style={{ width: `${analysis.weakPct}%`, background: '#dc2626' }} /><i style={{ width: `${analysis.noDataPct}%`, background: '#cbd5e1' }} /></div>
                  <div className="small muted" style={{ marginTop: 4 }}>{analysis.goodPct}% good · {analysis.weakPct}% weak · {analysis.noDataPct}% no data</div>
                  {sv.frame && surveys.some(other => other.id !== sv.id && other.measurements.length && other.synthetic === sv.synthetic) && <>
                    <h4>Post-install comparison</h4>
                    {!ssid || activeBand === 'all' ? <p>Select one SSID and band to compare paired readings.</p> : <>
                      <Field label="Baseline survey">
                        <select className="input" value={baseline?.id ?? ''} onChange={e => setTarget({ id: sv.id, ssid, baseline: e.target.value })}>
                          <option value="">Choose earlier survey…</option>
                          {surveys.filter(other => other.id !== sv.id && other.synthetic === sv.synthetic && other.measurements.length && other.frame && matchesFloor(other, floor))
                            .map(other => <option key={other.id} value={other.id}>{other.name} · {new Date(other.createdAt).toLocaleString()}</option>)}
                        </select>
                      </Field>
                      {baseline && <p>{comparison ? `${comparison.matched} paired location${comparison.matched === 1 ? '' : 's'} · mean change ${comparison.meanDelta} dB · ${comparison.recovered} reached threshold · ${comparison.degraded} fell below. Confirm survey order and installation records independently.` : 'No comparable readings. Check location, network, band and survey order.'}</p>}
                    </>}
                  </>}
                  {analysis.notes.map((n, i) => <div key={i} className="faint small" style={{ marginTop: 4 }}>• {n}</div>)}
                </>
              )}

              {staleImage && <div className="notice">Plan alignment unavailable or outdated. Re-import and align this heatmap to use it.</div>}
              {sv.sourceType === 'heatmap-image' && !staleImage && (
                <>
                  <h4 style={{ margin: '10px 0 6px' }}>Align image to the plan</h4>
                  <div className="grid2">
                    <Field label="Offset X (px)"><NumInput value={Math.round(sv.alignment.x)} onChange={(v) => v != null && updateSurvey({ ...sv, alignment: { ...sv.alignment, x: v } })} /></Field>
                    <Field label="Offset Y (px)"><NumInput value={Math.round(sv.alignment.y)} onChange={(v) => v != null && updateSurvey({ ...sv, alignment: { ...sv.alignment, y: v } })} /></Field>
                    <Field label="Scale"><NumInput value={Number(sv.alignment.scale.toFixed(4))} min={0.01} step={0.01} onChange={(v) => v && updateSurvey({ ...sv, alignment: { ...sv.alignment, scale: v } })} /></Field>
                    <Field label="Rotation (°)"><NumInput value={sv.alignment.rotationDeg} min={-180} max={180} onChange={(v) => v != null && updateSurvey({ ...sv, alignment: { ...sv.alignment, rotationDeg: v } })} /></Field>
                  </div>
                  <Field label={`Opacity ${Math.round(sv.alignment.opacity * 100)}%`}><input type="range" min={0.1} max={1} step={0.05} value={sv.alignment.opacity} onChange={(e) => updateSurvey({ ...sv, alignment: { ...sv.alignment, opacity: Number(e.target.value) } })} /></Field>
                  <button className="btn sm" onClick={() => saveSurvey({ alignment: sv.alignment })}>Save alignment</button>
                  <h4 style={{ margin: '12px 0 6px' }}>Colour interpretation (inferred)</h4>
                  <p className="small muted" style={{ marginTop: 0 }}>Tell the app which end of the colour scale is strong signal. Cells are then classified by colour only.</p>
                  <div className="row"><button className="btn sm" onClick={() => interpret('warm-strong')}>Red/orange = strong</button><button className="btn sm" onClick={() => interpret('cool-strong')}>Blue/green = strong</button></div>
                  {sv.interpretation && (() => { const st = interpretationStats(sv.interpretation); return <div className="small" style={{ marginTop: 8 }}><Badge kind="est">inferred</Badge> strong {st.strongPct}% · medium {st.mediumPct}% · weak {st.weakPct}% of coloured area ({st.coveredPct}% of image coloured; legend: {sv.interpretation.legend})</div>; })()}
                </>
              )}

              <h4 style={{ margin: '12px 0 6px' }}>AP recommendations ({recs.length})</h4>
              {recs.length === 0 ? <div className="muted small">{staleImage ? 'Recommendations withheld pending alignment.' : analysis || sv.interpretation ? 'No weak regions that justify a recommendation.' : 'Nothing to recommend from this file.'}</div> : recs.map((r) => (
                <div key={r.id} className="card" style={{ marginBottom: 6 }}><div className="cb small">
                  <Badge kind={r.kind === 'add-ap' ? 'fail' : 'warning'}>{r.kind.replace(/-/g, ' ')}</Badge> <Badge kind={r.basis === 'measured' ? 'meas' : 'est'}>{sv.synthetic ? 'synthetic' : r.basis}</Badge> <span className="faint">confidence {r.confidence}</span>
                  <div style={{ marginTop: 4 }}>{r.reason}</div>{r.weakPoints != null && <div className="faint">{r.weakPoints} weak points{r.areaM2 != null ? ` · ~${fmt(r.areaM2, 0)} m²` : ''}</div>}
                </div></div>
              ))}
              <p className="faint small">Dashed APs are proposed. Dimmed APs may also be designated for reuse. Existing and observed locations require field confirmation. Recommendations do not verify installation or RF performance.</p>
            </div>
          </>
        )}
      </aside>
      {upload && <ImportSurvey floorId={floor.id} onClose={() => setUpload(false)} onDone={async (id) => { await reload(); setSid(id); }} />}
    </div>
  );
}

function ImportSurvey({ floorId, onClose, onDone }: { floorId: string; onClose: () => void; onDone: (id: string) => Promise<void> }) {
  const projectId = useStore((s) => s.bundle!.project.id);
  const say = useStore((s) => s.say);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [synthetic, setSynthetic] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const go = async () => {
    if (!file) return;
    setBusy(true);
    try { const s = await api.addSurvey(projectId, floorId, file, name || file.name, synthetic); await onDone(s.id); say('Survey imported'); onClose(); } catch (e) { say((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <Modal title="Import Wi-Fi survey" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!file || busy} onClick={go}>{busy ? 'Importing…' : 'Import'}</button></>}>
      <Field label="Survey file"><input ref={input} className="input" type="file" accept=".csv,.json,.txt,.png,.jpg,.jpeg,.pdf" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !name) setName(f.name.replace(/\.[^.]+$/, '')); }} /></Field>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={synthetic} onChange={(e) => setSynthetic(e.target.checked)} /> This file is synthetic / demonstration data (not a real survey)</label>
      <div className="notice info small" style={{ marginTop: 10 }}>
        <strong>CSV/JSON format.</strong> CSV columns: <code>x_m</code>, <code>y_m</code> (metres from the plan’s top-left corner; needs a calibrated scale) or <code>x_px</code>, <code>y_px</code> (pixels of the plan image), plus <code>rssi</code> and optional <code>band</code>, <code>channel</code>, <code>ssid</code>, <code>bssid</code>, <code>timestamp</code> (ISO 8601 with time zone). RSSI in dBm. Band in GHz (2.4, 5 or 6). JSON needs <code>"unit": "m"</code> or <code>"px"</code>. Plain <code>x</code>/<code>y</code> without a unit is rejected rather than guessed. Vendor project files (.esx, .ekahau) are not supported — export the measurements as CSV.
      </div>
    </Modal>
  );
}
