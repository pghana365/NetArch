import { insidePlan, spanDifference } from '../shared/planEvidence.ts';
import { dist as spanLength } from '../shared/geometry.ts';
import type { Room, Annotation } from '../shared/types.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import * as db from './db.ts';
import { UPLOAD_DIR } from './db.ts';
import { ImageInputError, MIME, dimensions, removeFiles, sniff, storeFile, upload } from './uploads.ts';
import { collectionSchemas, floorPatchS, productS, projectInS, surveyPatchS } from './schemas.ts';
import { aiConfig, aiConfigured, explain, extractRequirements } from './ai.ts';
import { COLLECTION_NAMES, DEFAULT_SETTINGS, type CollectionName, type Connection, type Floor, type Product, type Survey } from '../shared/types.ts';
import { frameFor, parseSurveyCsv, parseSurveyJson } from '../shared/wifi.ts';
import { floorBounds } from '../shared/geometry.ts';
import { buildReport, costTable, equipmentTable, racksTable, toCsv, validationTable } from '../shared/report.ts';
import { renderPdf } from './pdf.ts';

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const bad = (m: string) => new HttpError(400, m);
const notFound = (m = 'Not found') => new HttpError(404, m);

const log = (level: 'info' | 'warn' | 'error', msg: string, extra?: unknown) =>
  console[level === 'info' ? 'log' : level](`${new Date().toISOString()} ${level.toUpperCase()} ${msg}`, extra ?? '');

export function createApp() {
  db.seedDemoCatalog();
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));
  app.use((req, res, next) => {
    const t = Date.now();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.on('finish', () => { if (req.path.startsWith('/api')) log(res.statusCode >= 500 ? 'error' : 'info', `${req.method} ${req.path} ${res.statusCode} ${Date.now() - t}ms`); });
    next();
  });

  const A = express.Router();
  const pid = (req: Request) => String(req.params.pid);
  const needProject = (req: Request) => { const p = db.getProject(pid(req)); if (!p) throw notFound('Project not found'); return p; };

  // ---------- meta ----------
  A.get('/health', (_req, res) => res.json({ ok: true }));
  A.get('/ai/status', (_req, res) => {
    const c = aiConfig();
    res.json({ configured: aiConfigured(), model: aiConfigured() ? c.model : null, requiredEnv: ['AI_API_KEY', 'AI_MODEL', 'AI_BASE_URL (optional)'], unavailable: aiConfigured() ? [] : ['AI requirement extraction (keyword matching is used instead)', 'AI explanations of validation findings'] });
  });

  // ---------- projects ----------
  A.get('/projects', (_req, res) => {
    res.json(db.listProjects().map((p) => ({ ...p, floorCount: db.listFloors(p.id).length, deviceCount: db.listCollection('devices', p.id).length, building: db.getBuilding(p.id) })));
  });
  A.post('/projects', (req, res) => {
    const b = projectInS.parse(req.body);
    const p = db.createProject({ name: b.name, organization: b.organization, description: b.description, budget: b.budget, location: b.location, existingInfrastructure: b.existingInfrastructure, settings: { ...DEFAULT_SETTINGS, ...(b.settings as object) } },
      { name: b.building?.name || b.name, buildingType: b.building?.buildingType ?? '', floorCount: b.building?.floorCount ?? 1, info: b.building?.info ?? '' });
    res.status(201).json(db.getBundle(p.id));
  });
  A.get('/projects/:pid', (req, res) => { const b = db.getBundle(pid(req)); if (!b) throw notFound('Project not found'); res.json(b); });
  A.put('/projects/:pid', (req, res) => {
    needProject(req);
    const b = projectInS.parse(req.body);
    const cur = db.getProject(pid(req))!;
    db.updateProject(pid(req), { name: b.name, organization: b.organization, description: b.description, budget: b.budget, location: b.location, existingInfrastructure: b.existingInfrastructure, settings: { ...cur.settings, ...(b.settings as object) } }, b.building);
    res.json(db.getBundle(pid(req)));
  });
  A.delete('/projects/:pid', (req, res) => {
    needProject(req);
    removeFiles(db.deleteProject(pid(req)));
    res.status(204).end();
  });

  function archiveFloor(f: Floor) {
    const { history = [], ...record } = f;
    const rooms = db.listCollection<Room>('rooms', f.projectId).filter(r => r.floorId === f.id);
    const restrictions = db.listCollection<Annotation>('annotations', f.projectId)
      .filter(r => r.floorId === f.id && r.kind === 'restricted');
    return [...history, { ...record, archivedAt: new Date().toISOString(), rooms, restrictions }];
  }

  A.put('/projects/:pid/collections/:name', (req, res) => {
    needProject(req);
    const name = String(req.params.name) as CollectionName;
    if (!COLLECTION_NAMES.includes(name)) throw notFound('Unknown collection');
    if (!Array.isArray(req.body)) throw bad('Body must be an array');
    if (req.body.length > 20000) throw bad('Too many items');
    const schema = collectionSchemas[name];
    const items = req.body.map((it: unknown) => schema.parse(it));
    const ids = new Set<string>();
    for (const it of items as { id: string; projectId: string }[]) {
      if (it.projectId !== pid(req)) throw bad('Item belongs to another project');
      if (ids.has(it.id)) throw bad(`Duplicate id ${it.id}`);
      ids.add(it.id);
    }
    // Collection PUT replaces every record. Preserve a captured baseline even for older clients.
    if (name === 'connections') {
      const previous = new Map(db.listCollection<Connection>('connections', pid(req)).map(c => [c.id, c]));
      for (const c of items as Connection[]) {
        const old = previous.get(c.id);
        if (old?.preOverrideM !== undefined) c.preOverrideM = old.preOverrideM;
        else if (old?.lengthOverrideM != null) c.preOverrideM = null;
      }
    }
    if (name === 'rooms' || name === 'annotations') {
      const incoming = new Map((items as (Room | Annotation)[]).map(r => [r.id, r]));
      const changed = new Set(db.listCollection<Room | Annotation>(name, pid(req))
        .filter(r => (!('kind' in r) || r.kind === 'restricted') && JSON.stringify(r) !== JSON.stringify(incoming.get(r.id)))
        .map(r => r.floorId));
      for (const f of db.listFloors(pid(req))) {
        if (changed.has(f.id)) db.saveFloor({ ...f, history: archiveFloor(f) });
      }
    }
    db.replaceCollection(name, pid(req), items as { id: string }[]);
    res.json({ saved: items.length });
  });

  // ---------- floors ----------
  const planUpload = upload.fields([{ name: 'file', maxCount: 1 }, { name: 'preview', maxCount: 1 }]);
  function ingestPlan(req: Request): { file: Floor['file']; previewName: string; width: number; height: number } | null {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const f = files?.file?.[0];
    if (!f) return null;
    const kind = sniff(f.buffer);
    if (kind === 'png' || kind === 'jpg') {
      const dim = dimensions(f.buffer);
      const stored = storeFile(f.buffer, kind);
      return { file: { originalName: f.originalname.slice(0, 200), storedName: stored, mime: MIME[kind], size: f.size }, previewName: stored, width: dim.width, height: dim.height };
    }
    if (kind === 'pdf') {
      const pv = files?.preview?.[0];
      if (!pv || sniff(pv.buffer) !== 'png') throw bad('PDF floor plans need a rendered PNG preview (the browser renders page 1 automatically).');
      const dim = dimensions(pv.buffer);
      const stored = storeFile(f.buffer, 'pdf');
      const prev = storeFile(pv.buffer, 'png');
      return { file: { originalName: f.originalname.slice(0, 200), storedName: stored, mime: MIME.pdf, size: f.size }, previewName: prev, width: dim.width, height: dim.height };
    }
    throw new HttpError(415, `Unsupported floor-plan format. Supported: PNG, JPG/JPEG, PDF (detected: ${kind}). Other formats (DWG, DXF, SVG) are not supported yet.`);
  }

  A.post('/projects/:pid/floors', planUpload, (req, res) => {
    needProject(req);
    const building = db.getBuilding(pid(req))!;
    const name = String(req.body.name ?? '').trim().slice(0, 100) || `Floor ${db.listFloors(pid(req)).length + 1}`;
    const level = Number.isFinite(Number(req.body.level)) ? Math.trunc(Number(req.body.level)) : db.listFloors(pid(req)).length;
    const plan = ingestPlan(req);
    const floor: Floor = {
      id: crypto.randomUUID(), projectId: pid(req), buildingId: building.id, name, level, file: plan?.file ?? null, previewName: plan?.previewName ?? null,
      widthPx: plan?.width ?? 1000, heightPx: plan?.height ?? 700, pxPerM: null, scaleSource: null, calibration: null, floorHeightM: 3.5,
      alignment: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 },
    };
    db.saveFloor(floor);
    res.status(201).json(floor);
  });
  A.post('/floors/:fid/plan', planUpload, (req, res) => {
    const f = db.getFloor(String(req.params.fid));
    if (!f) throw notFound('Floor not found');
    const plan = ingestPlan(req);
    if (!plan) throw bad('No file uploaded');

    const next: Floor = { ...f, history: archiveFloor(f), checks: [], file: plan.file, previewName: plan.previewName, widthPx: plan.width, heightPx: plan.height, pxPerM: null, scaleSource: null, calibration: null };
    db.saveFloor(next);
    res.json(next);
  });
  A.patch('/floors/:fid', (req, res) => {
    const f = db.getFloor(String(req.params.fid));
    if (!f) throw notFound('Floor not found');
    const { dimensionCheck, ...patch } = floorPatchS.parse(req.body);
    const next: Floor = { ...f, ...patch };
    const moved = (['x','y','scale','rotationDeg'] as const).some(k => next.alignment[k] !== f.alignment[k]);
    const changing = patch.calibration !== undefined || patch.pxPerM !== undefined || patch.scaleSource !== undefined;
    const span = dimensionCheck ?? patch.calibration;
    if (span && (spanLength(span.a, span.b) < 2 || !insidePlan(next, span.a) || !insidePlan(next, span.b)))
      throw bad('Select two points on the plan at least two canvas pixels apart.');
    if (dimensionCheck) {
      const c = f.calibration, d = dimensionCheck;
      if (changing || moved || !f.file || !c || !spanDifference(f.pxPerM, d))
        throw bad('Calibrate the uploaded plan before recording a separate check.');
      if ((!spanLength(c.a,d.a) && !spanLength(c.b,d.b)) || (!spanLength(c.a,d.b) && !spanLength(c.b,d.a)))
        throw bad('Use a different span from the calibration baseline.');
      next.checks = [...(f.checks ?? []), d];
    }
    if (changing || moved) {
      const c = patch.calibration;
      const scale = c ? spanLength(c.a,c.b) / c.meters : null;
      if (changing && (c === undefined || (c && (!scale || !Number.isFinite(scale))) ||
          (patch.pxPerM !== undefined && patch.pxPerM !== scale) ||
          (patch.scaleSource !== undefined && patch.scaleSource !== (c ? 'calibrated' : null))))
        throw bad('Scale must match the two-point calibration in metres.');
      if (f.calibration || f.pxPerM || moved) next.history = archiveFloor(f);
      next.calibration = c ?? null;
      next.pxPerM = scale;
      next.scaleSource = c ? 'calibrated' : null;
      next.checks = [];
    }
    db.saveFloor(next);
    res.json(next);
  });
  A.delete('/floors/:fid', (req, res) => {
    const f = db.getFloor(String(req.params.fid));
    if (!f) throw notFound('Floor not found');
    removeFiles(db.deleteFloor(f));
    res.status(204).end();
  });

  // ---------- surveys ----------
  A.post('/projects/:pid/surveys', upload.single('file'), (req, res) => {
    needProject(req);
    const f = req.file;
    if (!f) throw bad('No file uploaded');
    const floor = db.getFloor(String(req.body.floorId ?? ''));
    if (!floor || floor.projectId !== pid(req)) throw bad('Choose the floor this survey belongs to');
    const kind = sniff(f.buffer);
    const ext = path.extname(f.originalname).toLowerCase();
    const name = String(req.body.name ?? '').trim().slice(0, 200) || f.originalname.slice(0, 200);
    const synthetic = String(req.body.synthetic) === 'true';
    const base = { id: crypto.randomUUID(), projectId: pid(req), floorId: floor.id, name, synthetic, notes: '', createdAt: new Date().toISOString(), observedAps: [] as Survey['observedAps'], interpretation: null };
    const b = floorBounds(floor);
    let sv: Survey;
    if (kind === 'text' && (ext === '.csv' || ext === '.json' || ext === '.txt')) {
      const text = f.buffer.toString('utf8');
      const isJson = ext === '.json' || text.trimStart().startsWith('{');
      const parsed = isJson ? parseSurveyJson(text, floor) : parseSurveyCsv(text, floor);
      if (!parsed.measurements.length) throw new HttpError(422, `Survey file could not be used: ${parsed.errors.join(' | ') || 'no valid measurements'}`);
      const stored = storeFile(f.buffer, isJson ? 'json' : 'csv');
      sv = { ...base, sourceType: isJson ? 'structured-json' : 'structured-csv', file: { originalName: f.originalname.slice(0, 200), storedName: stored, mime: isJson ? MIME.json : MIME.csv, size: f.size }, frame: parsed.frame, measurements: parsed.measurements, observedAps: parsed.observedAps, imageW: 0, imageH: 0, alignment: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 }, parseNotes: parsed.notes };
    } else if (kind === 'png' || kind === 'jpg') {
      const dim = dimensions(f.buffer);
      const stored = storeFile(f.buffer, kind);
      const k = b.w / dim.width;
      sv = { ...base, frame: frameFor(floor,'px'), sourceType: 'heatmap-image', file: { originalName: f.originalname.slice(0, 200), storedName: stored, mime: MIME[kind], size: f.size }, measurements: [], imageW: dim.width, imageH: dim.height, alignment: { x: floor.alignment.x, y: floor.alignment.y, scale: k, rotationDeg: floor.alignment.rotationDeg, opacity: 0.6 }, parseNotes: ['Heatmap IMAGE: no measurement values or coordinates can be extracted. Align it to the floor plan; analysis is limited to colour-based interpretation, which is inferred, not measured.'] };
    } else if (kind === 'pdf') {
      const stored = storeFile(f.buffer, 'pdf');
      sv = { ...base, sourceType: 'pdf-report', file: { originalName: f.originalname.slice(0, 200), storedName: stored, mime: MIME.pdf, size: f.size }, measurements: [], imageW: 0, imageH: 0, alignment: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 }, parseNotes: ['PDF report stored for reference. Its contents are NOT analysed: export the heatmap as an image or the measurements as CSV/JSON for analysis.'] };
    } else {
      throw new HttpError(415, `Unsupported survey file (${ext || kind}). Supported: CSV or JSON with measurements, PNG/JPG heatmap images, PDF reports (stored only). Vendor project formats (e.g. .esx, .ekahau, .zip, .wlan) are not supported — export the measurements as CSV instead.`);
    }
    db.saveSurvey(sv);
    res.status(201).json(sv);
  });
  A.patch('/surveys/:sid', (req, res) => {
    const s = db.getSurvey(String(req.params.sid));
    if (!s) throw notFound('Survey not found');
    const patch = surveyPatchS.parse(req.body);
    const next: Survey = { ...s, ...patch, interpretation: patch.interpretation === undefined ? s.interpretation : patch.interpretation, alignment: patch.alignment ?? s.alignment } as Survey;
    db.saveSurvey(next);
    res.json(next);
  });
  A.delete('/surveys/:sid', (req, res) => {
    const s = db.getSurvey(String(req.params.sid));
    if (!s) throw notFound('Survey not found');
    if (s.file) removeFiles([s.file.storedName]);
    db.deleteSurvey(s);
    res.status(204).end();
  });

  // ---------- catalog ----------
  const prodFromBody = (body: unknown, id?: string): Product => {
    const p = productS.parse(body);
    return { ...p, id: id ?? p.id ?? crypto.randomUUID() } as Product;
  };
  A.get('/catalog', (_req, res) => res.json(db.listProducts()));
  A.post('/catalog', (req, res) => { const p = prodFromBody(req.body); db.saveProduct(p); res.status(201).json(p); });
  A.put('/catalog/:id', (req, res) => { if (!db.getProductRow(String(req.params.id))) throw notFound(); const p = prodFromBody(req.body, String(req.params.id)); db.saveProduct(p); res.json(p); });
  A.delete('/catalog/:id', (req, res) => { db.deleteProduct(String(req.params.id)); res.status(204).end(); });
  A.post('/catalog/import', (req, res) => {
    const arr = Array.isArray(req.body) ? req.body : req.body?.products;
    if (!Array.isArray(arr)) throw bad('Body must be a JSON array of products (or {products:[...]})');
    if (arr.length > 2000) throw bad('Too many products in one import');
    const parsed = arr.map((x, i) => { try { return prodFromBody(x); } catch (e) { throw bad(`Product #${i + 1}: ${e instanceof ZodError ? e.issues.map((s) => s.path.join('.') + ' ' + s.message).join('; ') : String(e)}`); } });
    db.tx(() => parsed.forEach(db.saveProduct));
    res.json({ imported: parsed.length });
  });

  // ---------- AI ----------
  A.post('/projects/:pid/ai/extract-requirements', async (req, res) => {
    needProject(req);
    const text = String(req.body?.text ?? '').trim();
    if (!text) throw bad('Enter a description first');
    res.json(await extractRequirements(pid(req), text));
  });
  A.post('/ai/explain', async (req, res) => {
    if (!aiConfigured()) throw new HttpError(503, 'AI is not configured. Set AI_API_KEY and AI_MODEL on the server to enable explanations.');
    const b = req.body ?? {};
    const text = await explain({ title: String(b.title ?? '').slice(0, 300), description: String(b.description ?? '').slice(0, 2000), recommendation: String(b.recommendation ?? '').slice(0, 1000), rule: String(b.rule ?? '').slice(0, 50), status: String(b.status ?? '').slice(0, 20) });
    res.json({ text, note: 'AI-generated explanation of a deterministic result. Not engineering approval.' });
  });

  // ---------- reports ----------
  A.get('/projects/:pid/reports/:kind', async (req, res) => {
    const bundle = db.getBundle(pid(req));
    if (!bundle) throw notFound('Project not found');
    const catalog = db.listProducts();
    if (req.params.kind === 'pilot-inputs') return res.json({project:bundle,catalog});
    const m = buildReport(bundle, catalog);
    const kind = String(req.params.kind);
    const safe = bundle.project.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'project';
    const csv = (t: Parameters<typeof toCsv>[0], n: string) => {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safe}_${n}.csv"`);
      res.send(toCsv(t));
    };
    switch (kind) {
      case 'evidence.csv': return csv(m.evidence, 'engineering_evidence');
      case 'equipment.csv': return csv(equipmentTable(m), 'equipment');
      case 'cables.csv': return csv(m.cableSchedule, 'cable_schedule');
      case 'validation.csv': return csv(validationTable(m), 'validation');
      case 'cost.csv': return csv(costTable(m), 'cost');
      case 'networks.csv': return csv(m.networks, 'networks');
      case 'racks.csv': return csv(racksTable(m), 'racks');
      case 'ports.csv': return csv({ title: 'Port allocation', columns: ['Device', ...(m.ports[0]?.columns ?? [])], rows: m.ports.flatMap((t) => t.rows.map((r) => [t.title.replace('Port allocation — ', ''), ...r])) }, 'ports');
      case 'report.pdf': {
        const buf = await renderPdf(m);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safe}_design_report.pdf"`);
        return void res.send(buf);
      }
      default: throw notFound('Unknown report');
    }
  });

  app.use('/api', A);

  // ---------- uploaded files (never executed; type forced from the extension we generated) ----------
  app.get('/files/:name', (req, res) => {
    const name = String(req.params.name);
    const m = /^[a-f0-9-]{36}\.(png|jpg|pdf|csv|json)$/.exec(name);
    if (!m) throw notFound();
    const file = path.join(UPLOAD_DIR, name);
    if (!fs.existsSync(file)) throw notFound();
    res.setHeader('Content-Type', MIME[m[1]]);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    if (m[1] === 'csv' || m[1] === 'json' || m[1] === 'pdf') res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    fs.createReadStream(file).pipe(res);
  });

  // ---------- static client ----------
  const dist = path.resolve('dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^\/(?!api|files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) return void res.status(400).json({ error: 'Validation failed', details: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).slice(0, 10) });
    if (err instanceof HttpError || err instanceof ImageInputError) return void res.status(err.status).json({ error: err.message });
    if ((err as { code?: string })?.code === 'LIMIT_FILE_SIZE') return void res.status(413).json({ error: 'File is too large' });
    if ((err as { name?: string })?.name === 'MulterError') return void res.status(400).json({ error: (err as Error).message });
    if ((err as { type?: string })?.type === 'entity.too.large') return void res.status(413).json({ error: 'Request body too large' });
    log('error', 'Unhandled error', err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
