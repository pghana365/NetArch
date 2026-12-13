import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'netarch-backup-'));
const source = path.join(tmp, 'live');
const uploads = path.join(source, 'uploads');
const root = path.join(tmp, 'backups');
let db: DatabaseSync;

function run(...args: string[]) {
  return spawnSync('python3', ['scripts/backup.py', ...args], {
    env: { ...process.env, DATA_DIR: source, BACKUP_DIR: root, BACKUP_KEEP: '2' },
    encoding: 'utf8',
  });
}
function success(...args: string[]) {
  const result = run(...args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim().split(': ').at(-1)!;
}
function projects(dir: string) {
  const copy = new DatabaseSync(path.join(dir, 'netarch.db'), { readOnly: true });
  try { return copy.prepare('SELECT name FROM projects').all().map(r => r.name); }
  finally { copy.close(); }
}

beforeAll(async () => {
  process.env.DATA_DIR = source;
  db = (await import('../server/db.ts')).db;
  db.exec("PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE)");
  db.exec(`INSERT INTO projects(id,name,settings,created_at,updated_at) VALUES('p','WAL project','{}','a','b');
    INSERT INTO buildings(id,project_id,name) VALUES('b','p','Building')`);
  db.prepare("INSERT INTO floors VALUES ('f','p','b',0,?)").run(JSON.stringify({
    id: 'f', projectId: 'p', buildingId: 'b', file: { storedName: 'plan.pdf', size: 4 }, previewName: 'preview.png'
  }));
  fs.writeFileSync(path.join(uploads, 'plan.pdf'), 'plan');
  fs.writeFileSync(path.join(uploads, 'preview.png'), 'preview');
  fs.mkdirSync(path.join(uploads, 'nested', 'empty'), { recursive: true });
  fs.writeFileSync(path.join(uploads, 'nested', 'extra'), 'extra');
});

afterAll(() => {
  db?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

it('captures committed WAL data, excludes pending edits and restores the entire upload tree', () => {
  expect(fs.statSync(path.join(source, 'netarch.db-wal')).size).toBeGreaterThan(32);
  db.exec("BEGIN; UPDATE projects SET name='pending'");
  try {
    const id = path.basename(success('create'));
    const info = JSON.parse(run('verify', id).stdout);
    expect(info.contents).toMatchObject({ integrity: 'ok', project_count: 1, upload_count: 3 });
    const copy = success('restore', id);
    expect(projects(copy)).toEqual(['WAL project']);
    for (const name of ['plan.pdf', 'preview.png', 'nested/extra']) {
      expect(fs.readFileSync(path.join(copy, 'uploads', name))).toEqual(fs.readFileSync(path.join(uploads, name)));
    }
    expect(fs.statSync(path.join(copy, 'uploads/nested/empty')).isDirectory()).toBe(true);
    expect(fs.readdirSync(root).some(n => n.startsWith('rollback-'))).toBe(false);
  } finally { db.exec('ROLLBACK'); }
});

it('rejects corrupt databases, missing previews and altered uploads without touching live data', () => {
  const id = path.basename(success('create'));
  const copy = path.join(root, id, 'data');
  const before = fs.readFileSync(path.join(source, 'netarch.db-wal'));
  for (const name of ['uploads/preview.png', 'uploads/nested/extra', 'netarch.db']) {
    const file = path.join(copy, name);
    const saved = fs.readFileSync(file);
    if (name.endsWith('.png')) fs.unlinkSync(file);
    else fs.writeFileSync(file, 'wrong');
    expect(run('restore', id, '--confirm').status).not.toBe(0);
    fs.writeFileSync(file, saved);
  }
  expect(fs.readFileSync(path.join(source, 'netarch.db-wal'))).toEqual(before);
  expect(fs.readdirSync(tmp).some(n => n.includes('restored'))).toBe(false);
  expect(fs.readFileSync(path.join(uploads, 'preview.png'), 'utf8')).toBe('preview');
});

it('requires a verified rollback for confirmed recovery and exempts it from retention', () => {
  const old = path.basename(success('create'));
  db.exec("UPDATE projects SET name='newer'");
  try {
    const restored = success('restore', old, '--confirm');
    expect(projects(restored)).toEqual(['WAL project']);
    expect(projects(source)).toEqual(['newer']);
    success('create');
    success('create');
    const names = fs.readdirSync(root);
    expect(names.filter(n => n.startsWith('snapshot-'))).toHaveLength(2);
    const rollback = names.find(n => n.startsWith('rollback-'))!;
    expect(projects(path.join(root, rollback, 'data'))).toEqual(['newer']);
  } finally { db.exec("UPDATE projects SET name='WAL project'"); }
});

it('refuses a source with missing references or foreign key violations', () => {
  db.exec("PRAGMA foreign_keys=OFF; UPDATE buildings SET project_id='missing'");
  try { expect(run('create').stderr).toContain('Broken foreign keys'); }
  finally { db.exec("UPDATE buildings SET project_id='p'; PRAGMA foreign_keys=ON"); }
  const preview = path.join(uploads, 'preview.png');
  fs.renameSync(preview, preview + '.away');
  try { expect(run('create').stderr).toContain('Missing or unsafe upload'); }
  finally { fs.renameSync(preview + '.away', preview); }
});
