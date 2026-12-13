import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, COLLECTION_NAMES, type CollectionName, type Building, type Floor, type Product, type Project, type ProjectBundle, type Survey } from '../shared/types.ts';
import { DEMO_CATALOG } from '../shared/catalog-seed.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'netarch.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, organization TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  budget REAL, location TEXT NOT NULL DEFAULT '', existing_infra TEXT NOT NULL DEFAULT '', settings TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, building_type TEXT NOT NULL DEFAULT '', floor_count INTEGER NOT NULL DEFAULT 1, info TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS floors (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  building_id TEXT NOT NULL REFERENCES buildings(id) ON DELETE CASCADE, level INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, floor_id TEXT NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, category TEXT NOT NULL, manufacturer TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL
);
${COLLECTION_NAMES.map((n) => `CREATE TABLE IF NOT EXISTS ${n} (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, pos INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_${n}_project ON ${n}(project_id);`).join('\n')}
`);

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const now = () => new Date().toISOString();
const parse = <T>(s: unknown) => JSON.parse(String(s)) as T;

// ---------- projects ----------
function rowToProject(r: any): Project {
  return {
    id: r.id, name: r.name, organization: r.organization, description: r.description, budget: r.budget, location: r.location,
    existingInfrastructure: r.existing_infra, settings: { ...DEFAULT_SETTINGS, ...parse<object>(r.settings) }, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
export const listProjects = () => (db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all() as any[]).map(rowToProject);
export const getProject = (id: string): Project | null => {
  const r = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  return r ? rowToProject(r) : null;
};
export const touchProject = (id: string) => db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), id);

export function createProject(p: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>, building: Omit<Building, 'id' | 'projectId'>): Project {
  const id = crypto.randomUUID(), t = now();
  tx(() => {
    db.prepare('INSERT INTO projects (id,name,organization,description,budget,location,existing_infra,settings,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, p.name, p.organization, p.description, p.budget, p.location, p.existingInfrastructure, JSON.stringify(p.settings), t, t);
    db.prepare('INSERT INTO buildings (id,project_id,name,building_type,floor_count,info) VALUES (?,?,?,?,?,?)')
      .run(crypto.randomUUID(), id, building.name, building.buildingType, building.floorCount, building.info);
  });
  return getProject(id)!;
}
export function updateProject(id: string, p: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>, building?: Omit<Building, 'id' | 'projectId'>) {
  tx(() => {
    db.prepare('UPDATE projects SET name=?,organization=?,description=?,budget=?,location=?,existing_infra=?,settings=?,updated_at=? WHERE id=?')
      .run(p.name, p.organization, p.description, p.budget, p.location, p.existingInfrastructure, JSON.stringify(p.settings), now(), id);
    if (building) db.prepare('UPDATE buildings SET name=?,building_type=?,floor_count=?,info=? WHERE project_id=?').run(building.name, building.buildingType, building.floorCount, building.info, id);
  });
}
function floorUploads(f: Floor) {
  const names = new Set<string>();
  for (const version of [...(f.history ?? []), f]) {
    if (version.file) names.add(version.file.storedName);
    if (version.previewName) names.add(version.previewName);
  }
  return [...names];
}
export function deleteProject(id: string): string[] {
  // collect uploaded files so they can be removed from disk
  const files = new Set<string>();
  for (const r of db.prepare('SELECT data FROM floors WHERE project_id = ?').all(id) as any[]) { for (const name of floorUploads(parse<Floor>(r.data))) files.add(name); }
  for (const r of db.prepare('SELECT data FROM surveys WHERE project_id = ?').all(id) as any[]) { const s = parse<Survey>(r.data); if (s.file) files.add(s.file.storedName); }
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return [...files];
}

// ---------- buildings/floors/surveys ----------
export const getBuilding = (projectId: string): Building | null => {
  const r = db.prepare('SELECT * FROM buildings WHERE project_id = ? LIMIT 1').get(projectId) as any;
  return r ? { id: r.id, projectId: r.project_id, name: r.name, buildingType: r.building_type, floorCount: r.floor_count, info: r.info } : null;
};
export const listFloors = (projectId: string): Floor[] => (db.prepare('SELECT data FROM floors WHERE project_id = ? ORDER BY level, rowid').all(projectId) as any[]).map((r) => parse<Floor>(r.data));
export const getFloor = (id: string): Floor | null => { const r = db.prepare('SELECT data FROM floors WHERE id = ?').get(id) as any; return r ? parse<Floor>(r.data) : null; };
export const saveFloor = (f: Floor) => {
  db.prepare('INSERT INTO floors (id,project_id,building_id,level,data) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET level=excluded.level, data=excluded.data')
    .run(f.id, f.projectId, f.buildingId, f.level, JSON.stringify(f));
  touchProject(f.projectId);
};
export function deleteFloor(f: Floor): string[] {
  const files = floorUploads(f);
  tx(() => {
    for (const s of listSurveys(f.projectId).filter((x) => x.floorId === f.id)) { if (s.file) files.push(s.file.storedName); db.prepare('DELETE FROM surveys WHERE id = ?').run(s.id); }
    db.prepare("DELETE FROM rooms WHERE project_id = ? AND json_extract(data,'$.floorId') = ?").run(f.projectId, f.id);
    db.prepare("DELETE FROM annotations WHERE project_id = ? AND json_extract(data,'$.floorId') = ?").run(f.projectId, f.id);
    db.prepare("UPDATE devices SET data = json_set(data,'$.floorId',NULL) WHERE project_id = ? AND json_extract(data,'$.floorId') = ?").run(f.projectId, f.id);
    db.prepare("UPDATE racks SET data = json_set(data,'$.floorId',NULL) WHERE project_id = ? AND json_extract(data,'$.floorId') = ?").run(f.projectId, f.id);
    db.prepare('DELETE FROM floors WHERE id = ?').run(f.id);
  });
  touchProject(f.projectId);
  return files;
}
export const listSurveys = (projectId: string): Survey[] => (db.prepare('SELECT data FROM surveys WHERE project_id = ? ORDER BY rowid').all(projectId) as any[]).map((r) => parse<Survey>(r.data));
export const getSurvey = (id: string): Survey | null => { const r = db.prepare('SELECT data FROM surveys WHERE id = ?').get(id) as any; return r ? parse<Survey>(r.data) : null; };
export const saveSurvey = (s: Survey) => {
  db.prepare('INSERT INTO surveys (id,project_id,floor_id,data) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(s.id, s.projectId, s.floorId, JSON.stringify(s));
  touchProject(s.projectId);
};
export const deleteSurvey = (s: Survey) => { db.prepare('DELETE FROM surveys WHERE id = ?').run(s.id); touchProject(s.projectId); };

// ---------- generic collections ----------
export function listCollection<T>(name: CollectionName, projectId: string): T[] {
  return (db.prepare(`SELECT data FROM ${name} WHERE project_id = ? ORDER BY pos`).all(projectId) as any[]).map((r) => parse<T>(r.data));
}
export function replaceCollection<T extends { id: string }>(name: CollectionName, projectId: string, items: T[]) {
  if (!COLLECTION_NAMES.includes(name)) throw new Error('bad collection');
  tx(() => {
    // ids are globally unique primary keys: never steal rows from another project
    const existing = new Set((db.prepare(`SELECT id FROM ${name} WHERE project_id = ?`).all(projectId) as any[]).map((r) => r.id));
    const keep = new Set(items.map((i) => i.id));
    for (const id of existing) if (!keep.has(id)) db.prepare(`DELETE FROM ${name} WHERE id = ?`).run(id);
    const up = db.prepare(`INSERT INTO ${name} (id,project_id,pos,data) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET pos=excluded.pos, data=excluded.data WHERE project_id = excluded.project_id`);
    items.forEach((it, i) => up.run(it.id, projectId, i, JSON.stringify(it)));
  });
  touchProject(projectId);
}

export function getBundle(projectId: string): ProjectBundle | null {
  const project = getProject(projectId);
  if (!project) return null;
  return {
    project, building: getBuilding(projectId), floors: listFloors(projectId), surveys: listSurveys(projectId),
    rooms: listCollection('rooms', projectId), annotations: listCollection('annotations', projectId), devices: listCollection('devices', projectId),
    connections: listCollection('connections', projectId), racks: listCollection('racks', projectId), networks: listCollection('networks', projectId),
    requirements: listCollection('requirements', projectId),
  };
}

// ---------- catalog ----------
export const listProducts = (): Product[] => (db.prepare('SELECT data FROM products ORDER BY category, manufacturer, model').all() as any[]).map((r) => parse<Product>(r.data));
export const getProductRow = (id: string): Product | null => { const r = db.prepare('SELECT data FROM products WHERE id = ?').get(id) as any; return r ? parse<Product>(r.data) : null; };
export const saveProduct = (p: Product) =>
  db.prepare('INSERT INTO products (id,category,manufacturer,model,data) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category=excluded.category, manufacturer=excluded.manufacturer, model=excluded.model, data=excluded.data')
    .run(p.id, p.category, p.manufacturer, p.model, JSON.stringify(p));
export const deleteProduct = (id: string) => db.prepare('DELETE FROM products WHERE id = ?').run(id);

export function seedDemoCatalog() {
  if (process.env.SEED_DEMO_CATALOG === 'false') return;
  const n = (db.prepare('SELECT COUNT(*) AS n FROM products').get() as any).n as number;
  if (n > 0) return;
  tx(() => DEMO_CATALOG.forEach(saveProduct));
}
