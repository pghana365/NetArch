import { spanDifference } from '../shared/planEvidence.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

let base = '';
let server: Server;
let tmp = '';

// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const j = async (url: string, init?: RequestInit) => {
  const res = await fetch(base + url, { ...init, headers: init?.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null, headers: res.headers };
};
const post = (url: string, body: unknown) => j(url, { method: 'POST', body: JSON.stringify(body) });

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'netarch-test-'));
  process.env.DATA_DIR = tmp;
  const { createApp } = await import('../server/app.ts');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  (await import('../server/db.ts')).db.close();
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* temp dir cleanup is best effort on Windows */ }
});

async function newProject(name = 'API test') {
  const r = await post('/api/projects', { name, organization: 'Org', building: { floorCount: 2 } });
  expect(r.status).toBe(201);
  return r.body;
}
async function addFloor(pid: string, file?: { data: Buffer; name: string; type: string }) {
  const fd = new FormData();
  fd.append('name', 'Ground'); fd.append('level', '0');
  if (file) fd.append('file', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);
  return j(`/api/projects/${pid}/floors`, { method: 'POST', body: fd });
}

describe('projects', () => {
  it('creates, lists, loads and deletes a project', async () => {
    const b = await newProject();
    expect(b.project.settings.currency).toBe('INR');
    const list = await j('/api/projects');
    expect(list.body.some((p: { id: string }) => p.id === b.project.id)).toBe(true);
    expect((await j(`/api/projects/${b.project.id}`)).status).toBe(200);
    expect((await j(`/api/projects/${b.project.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await j(`/api/projects/${b.project.id}`)).status).toBe(404);
  });
  it('validates input', async () => {
    expect((await post('/api/projects', { name: '' })).status).toBe(400);
    expect((await post('/api/projects', {})).status).toBe(400);
  });
  it('seeds a catalog of demo profiles only', async () => {
    const c = await j('/api/catalog');
    expect(c.body.length).toBeGreaterThan(5);
    expect(c.body.every((p: { verification: string; price: unknown }) => p.verification === 'demo' && p.price === null)).toBe(true);
  });
});

describe('persistence of collections', () => {
  it('round-trips requirements and rejects foreign project ids', async () => {
    const b = await newProject();
    const pid = b.project.id;
    const req = { id: crypto.randomUUID(), projectId: pid, key: 'endpoints.desktop', description: '', value: 12, priority: 'mandatory', quantityKind: 'fixed', source: 'technician', status: 'accepted', floorId: null };
    expect((await j(`/api/projects/${pid}/collections/requirements`, { method: 'PUT', body: JSON.stringify([req]) })).status).toBe(200);
    const again = await j(`/api/projects/${pid}`);
    expect(again.body.requirements).toHaveLength(1);
    expect(again.body.requirements[0].value).toBe(12);
    const bad = await j(`/api/projects/${pid}/collections/requirements`, { method: 'PUT', body: JSON.stringify([{ ...req, projectId: crypto.randomUUID() }]) });
    expect(bad.status).toBe(400);
    expect((await j(`/api/projects/${pid}/collections/nonsense`, { method: 'PUT', body: '[]' })).status).toBe(404);
  });
});

describe('floor plan uploads', () => {
  it('keeps absent scales and invalid distances unverified', () => {
    const span = {a:{x:0,y:0}, b:{x:125,y:0}, meters:10};
    expect(spanDifference(null, span)).toBeNull();
    expect(spanDifference(12.5, {...span,meters:0})).toBeNull();
    expect(spanDifference(12.5, {...span,b:span.a})).toBeNull();
  });
  it('explains unreadable and oversized images without creating floor records',async()=>{
    const b=await newProject();
    const huge=Buffer.from(PNG);
    huge.writeUInt32BE(120000001,16);
    for (const [data,status,reason] of [[PNG.subarray(0,8),400,/image/i],[huge,413,/120 megapixels/i]] as const) {
      const result=await addFloor(b.project.id,{data,name:'input.png',type:'image/png'});
      expect(result.status).toBe(status);
      expect(result.body.error).toMatch(reason);
    }
    expect((await j('/api/projects/'+b.project.id)).body.floors).toHaveLength(0);
  });
  it('stores a PNG and serves it with a safe type', async () => {
    const b = await newProject();
    const r = await addFloor(b.project.id, { data: PNG, name: 'plan.png', type: 'image/png' });
    expect(r.status).toBe(201);
    expect(r.body.previewName).toMatch(/\.png$/);
    expect(r.body.pxPerM).toBeNull();
    const f = await fetch(`${base}/files/${r.body.previewName}`);
    expect(f.status).toBe(200);
    expect(f.headers.get('content-type')).toBe('image/png');
    expect(f.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('rejects files whose content does not match an allowed type, whatever the extension', async () => {
    const b = await newProject();
    const r = await addFloor(b.project.id, { data: Buffer.from('<svg onload=alert(1)>'), name: 'evil.png', type: 'image/png' });
    expect(r.status).toBe(415);
  });
  it('requires a rendered preview for PDFs', async () => {
    const b = await newProject();
    const r = await addFloor(b.project.id, { data: Buffer.from('%PDF-1.4\n%%EOF'), name: 'plan.pdf', type: 'application/pdf' });
    expect(r.status).toBe(400);
  });
  it('does not serve path traversal or unknown names', async () => {
    expect((await fetch(`${base}/files/..%2F..%2Fpackage.json`)).status).toBe(404);
    expect((await fetch(`${base}/files/${crypto.randomUUID()}.png`)).status).toBe(404);
  });
  it('retains original upload bytes and a distinct revision after replacement', async () => {
    const b = await newProject();
    const {body:f} = await addFloor(b.project.id, { data: PNG, name: 'plan.png', type: 'image/png' });
    const fd = new FormData();
    fd.append('file', new Blob([PNG], {type:'image/png'}), 'plan.png');
    const {body:next} = await j(`/api/floors/${f.id}/plan`, {method:'POST',body:fd});
    expect(next.history[0].file).toEqual(f.file);
    expect(next.file.storedName).not.toEqual(f.file.storedName);
    expect(Buffer.from(await (await fetch(base+'/files/'+f.file.storedName)).arrayBuffer())).toEqual(PNG);
  });
  it('rejects incomplete, inconsistent and off-plan scales without changing the floor', async () => {
    const b = await newProject();
    const {body:f} = await addFloor(b.project.id);
    const a = {x:0,y:0}, end = {x:125,y:0};
    for (const calibration of [{a,b:end},{a,b:end,meters:0},{a,b:a,meters:10},
      {a,b:end,meters:10,unit:'ft'}, {a,b:{x:-125,y:0},meters:10}, {a,b:end,meters:10}]) {
      expect((await j('/api/floors/'+f.id,{method:'PATCH',body:JSON.stringify({calibration,pxPerM:1})})).status).toBe(400);
    }
    expect((await j('/api/projects/'+b.project.id)).body.floors[0]).toEqual(f);
  });
  it('stores a calibrated scale on the floor', async () => {
    const b = await newProject();
    const f = (await addFloor(b.project.id)).body;
    const r = await j(`/api/floors/${f.id}`, { method: 'PATCH', body: JSON.stringify({ pxPerM: 12.5, scaleSource: 'calibrated', calibration: { a: { x: 0, y: 0 }, b: { x: 125, y: 0 }, meters: 10 } }) });
    expect(r.status).toBe(200);
    expect(r.body.pxPerM).toBe(12.5);
    expect((await j(`/api/floors/${f.id}`, { method: 'PATCH', body: JSON.stringify({ pxPerM: -1 }) })).status).toBe(400);
  });
});

describe('survey import', () => {
  async function upload(pid: string, floorId: string, name: string, data: Buffer | string, type: string) {
    const fd = new FormData();
    fd.append('floorId', floorId); fd.append('name', 'S');
    fd.append('file', new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type }), name);
    return j(`/api/projects/${pid}/surveys`, { method: 'POST', body: fd });
  }
  it('imports measured CSV and rejects ambiguous or vendor files', async () => {
    const b = await newProject();
    const f = (await addFloor(b.project.id)).body;
    const ok = await upload(b.project.id, f.id, 's.csv', 'x_px,y_px,rssi,band\n10,10,-60,5\n50,50,-75,5\n', 'text/csv');
    expect(ok.status).toBe(201);
    expect(ok.body.measurements).toHaveLength(2);
    expect(ok.body.sourceType).toBe('structured-csv');
    expect((await upload(b.project.id, f.id, 's.csv', 'x,y,rssi\n1,2,-60\n', 'text/csv')).status).toBe(422);
    expect((await upload(b.project.id, f.id, 'site.esx', Buffer.from('PK\u0003\u0004zip'), 'application/zip')).status).toBe(415);
  });
  it('persists survey metadata and floor frame across a bundle reload', async () => {
    const b = await newProject();
    const f = (await addFloor(b.project.id)).body;
    const data = { unit: 'px', measurements: [{ x: 3, y: 4, band: '6', rssi: -70, channel: 37,
      ssid: 'Lab', bssid: '02:00:00:00:00:01', timestamp: '2026-03-01T12:20:00Z' }] };
    const fd = new FormData();
    fd.append('floorId', f.id);
    fd.append('synthetic', 'true');
    fd.append('file', new Blob([JSON.stringify(data)], { type: 'application/json' }), 'survey.json');
    const url = `/api/projects/${b.project.id}`;
    expect((await j(url + '/surveys', { method: 'POST', body: fd })).status).toBe(201);
    const saved = (await j(url)).body.surveys[0];
    expect(saved).toMatchObject({ floorId: f.id, synthetic: true, measurements: data.measurements,
      frame: { width: f.widthPx, height: f.heightPx }, observedAps: [] });
  });
  it('rejects CSV with only incomplete rows before storing a survey', async () => {
    const b = await newProject();
    const f = (await addFloor(b.project.id)).body;
    const result = await upload(b.project.id, f.id, 'empty.csv', 'x_px,y_px,rssi\n1,2,\n,4,-50', 'text/csv');
    expect(result.status).toBe(422);
    expect((await j(`/api/projects/${b.project.id}`)).body.surveys).toHaveLength(0);
  });
  it('accepts a heatmap image but extracts no measurements', async () => {
    const b = await newProject();
    const f = (await addFloor(b.project.id)).body;
    const r = await upload(b.project.id, f.id, 'heat.png', PNG, 'image/png');
    expect(r.status).toBe(201);
    expect(r.body.sourceType).toBe('heatmap-image');
    expect(r.body.frame).toMatchObject({plan:f.previewName,width:f.widthPx,height:f.heightPx});
    expect(r.body.measurements).toHaveLength(0);
    expect(r.body.parseNotes.join(' ')).toMatch(/no measurement/i);
  });
});

describe('catalog verification rules', () => {
  it('round-trips controller and UPS evidence and renders selected hardware in the PDF', async () => {
    // Isolated test records with reserved URLs. No commercial product claims.
    const b = await newProject('Evidence regression');
    const pid = b.project.id;
    const devices = [];
    for (const category of ['controller', 'ups']) {
      const fixture = { manufacturer: 'TEST ONLY', model: category, sku: 'QA-' + category, category,
        description: 'Isolated test only', specSource: 'https://test.invalid/spec',
        officialUrl: 'https://test.invalid/item', datasheetUrl: 'https://test.invalid/sheet',
        specs: category === 'ups' ? { outputVA: 2, outputW: 1 } : { maxAps: 1, controllerFamily: 'fixture' },
        availability: 'unknown', lastVerified: '2025-01-01', verification: 'verified',
        price: { amount: 1, currency: 'INR', source: 'QAQUOTE', sourceType: 'quote', verifiedOn: '2025-01-01' } };
      const saved = await post('/api/catalog', fixture);
      expect(saved.status).toBe(201);
      const product = (await j('/api/catalog')).body.find((p: { id: string }) => p.id === saved.body.id);
      expect(product).toMatchObject(fixture);
      devices.push({ id: crypto.randomUUID(), projectId: pid, name: category, type: category, productId: product.id,
        manufacturer: product.manufacturer, model: product.model, sku: product.sku, quantity: 1,
        quantitySource: 'technician', floorId: null, x: 0, y: 0, status: 'proposed', origin: 'manual',
        poePowered: false, powerDrawW: null, networkIds: [], notes: '' });
    }
    expect((await j(`/api/projects/${pid}/collections/devices`, { method: 'PUT', body: JSON.stringify(devices) })).status).toBe(200);
    const cable = {id:'run',projectId:pid,aDeviceId:devices[0].id,bDeviceId:devices[1].id,count:2,aPorts:[],bPorts:[],
      cableType:'cat6',cableTypeSource:'technician',cableRationale:'',mediaPref:null,lengthOverrideM:12,
      purpose:'management',status:'installed',notes:'',pathIds:['deleted']};
    expect((await j(`/api/projects/${pid}/collections/connections`,{method:'PUT',body:JSON.stringify([cable])})).status).toBe(200);
    const csv = await (await fetch(`${base}/api/projects/${pid}/reports/cables.csv`)).text();
    expect(csv).toContain('C-run-2');
    expect(csv).toContain('missing,installed');
    const res = await fetch(`${base}/api/projects/${pid}/reports/report.pdf`);
    expect(res.status).toBe(200);
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(await res.arrayBuffer()), useSystemFonts: true });
    try {
      const doc = await task.promise;
      let text = '';
      for (let page = 1; page <= doc.numPages; page++) {
        const contents = await (await doc.getPage(page)).getTextContent();
        text += contents.items.map(item => 'str' in item ? item.str : '').join('');
      }
      for (const field of ['C-run-1','C-run-2','Cablelengthbreakdown','QA-controller', 'QA-ups', 'QAQUOTE', 'test.invalid/spec', 'test.invalid/sheet', 'VERIFIED'])
        expect(text.replace(/\s/g, '')).toContain(field);
    } finally { await task.destroy(); }
  });
  it('refuses to mark a product verified without evidence', async () => {
    const r = await post('/api/catalog', { manufacturer: 'X', model: 'Y', category: 'switch', verification: 'verified' });
    expect(r.status).toBe(400);
    const ok = await post('/api/catalog', { manufacturer: 'X', model: 'Y', category: 'switch', verification: 'unverified' });
    expect(ok.status).toBe(201);
    expect(ok.body.price).toBeNull();
  });
});

describe('reports', () => {
  it('exports CSV and a valid PDF for a project', async () => {
    const b = await newProject('Report project');
    const pid = b.project.id;
    const csv = await fetch(`${base}/api/projects/${pid}/reports/equipment.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toMatch(/text\/csv/);
    const pdf = await fetch(`${base}/api/projects/${pid}/reports/report.pdf`);
    expect(pdf.status).toBe(200);
    const buf = Buffer.from(await pdf.arrayBuffer());
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await fetch(`${base}/api/projects/${pid}/reports/nothing.csv`)).status).toBe(404);
  });
  it('AI features degrade gracefully when not configured', async () => {
    const st = await j('/api/ai/status');
    expect(st.body.configured).toBe(false);
    const b = await newProject();
    const r = await post(`/api/projects/${b.project.id}/ai/extract-requirements`, { text: '30 desktop computers and 4 IP cameras' });
    expect(r.status).toBe(200);
    expect(r.body.mode).toBe('keyword');
    expect(r.body.candidates.every((c: { status: string }) => c.status === 'candidate')).toBe(true);
    expect((await post('/api/ai/explain', { title: 'x' })).status).toBe(503);
  });
});
