import { create } from 'zustand';
import { api } from './api.ts';
import type { PlanReport } from '@shared/planner.ts';
import type { Annotation, CollectionName, Connection, Device, Floor, LogicalNetwork, Product, ProjectBundle, Rack, Requirement, Room, Survey } from '@shared/types.ts';

export type Page = 'projects' | 'setup' | 'requirements' | 'floors' | 'catalog' | 'design' | 'wifi' | 'validation' | 'reports';
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface Collections { rooms: Room[]; annotations: Annotation[]; devices: Device[]; connections: Connection[]; racks: Rack[]; networks: LogicalNetwork[]; requirements: Requirement[] }

interface State {
  bundle: ProjectBundle | null;
  catalog: Product[];
  page: Page;
  floorId: string | null;
  selected: { kind: 'device' | 'room' | 'annotation' | 'connection' | 'rack'; id: string } | null;
  saveState: SaveState;
  saveError: string | null;
  planReport: PlanReport | null;
  setPlanReport: (r: PlanReport | null) => void;
  toast: { msg: string; error?: boolean } | null;
  go: (p: Page) => void;
  say: (msg: string, error?: boolean) => void;
  setFloor: (id: string | null) => void;
  select: (s: State['selected']) => void;
  loadCatalog: () => Promise<void>;
  open: (id: string) => Promise<void>;
  close: () => void;
  reload: () => Promise<void>;
  setBundle: (b: ProjectBundle) => void;
  /** Update a collection locally and schedule a save. */
  update: <K extends CollectionName>(name: K, fn: (items: Collections[K]) => Collections[K]) => void;
  updateFloor: (f: Floor) => void;
  updateSurvey: (s: Survey) => void;
  removeSurvey: (id: string) => void;
  removeFloor: (id: string) => void;
  flush: () => Promise<boolean>;
}

const dirty = new Set<CollectionName>();
let timer: ReturnType<typeof setTimeout> | undefined;
let inflight: Promise<void> = Promise.resolve();

export const useStore = create<State>((set, get) => ({
  bundle: null, catalog: [], page: 'projects', floorId: null, selected: null, saveState: 'idle', saveError: null, planReport: null, setPlanReport: (planReport) => set({ planReport }), toast: null,
  go: (page) => set({ page }),
  say: (msg, error) => { set({ toast: { msg, error } }); setTimeout(() => { if (get().toast?.msg === msg) set({ toast: null }); }, error ? 6000 : 2800); },
  setFloor: (floorId) => set({ floorId, selected: null }),
  select: (selected) => set({ selected }),
  loadCatalog: async () => { set({ catalog: await api.catalog() }); },
  open: async (id) => {
    const b = await api.bundle(id);
    dirty.clear();
    set({ bundle: b, planReport: null, floorId: b.floors[0]?.id ?? null, selected: null, page: 'setup', saveState: 'idle' });
    localStorage.setItem('netarch.project', id);
  },
  close: async () => {
    if (!(await get().flush())) return;
    set({ bundle: null, planReport: null, page: 'projects', selected: null, floorId: null });
    localStorage.removeItem('netarch.project');
  },
  reload: async () => {
    const b = get().bundle;
    if (!b || !(await get().flush())) return;
    const bundle = await api.bundle(b.project.id);
    if (get().bundle === b) set({ bundle });
  },
  setBundle: (bundle) => set({ bundle }),
  update: (name, fn) => {
    const b = get().bundle; if (!b) return;
    set({ bundle: { ...b, [name]: fn(b[name] as never) } as ProjectBundle, saveState: 'dirty' });
    dirty.add(name);
    clearTimeout(timer);
    timer = setTimeout(() => void get().flush(), 700);
  },
  updateFloor: (f) => { const b = get().bundle; if (b) set({ bundle: { ...b, floors: b.floors.map((x) => (x.id === f.id ? f : x)) } }); },
  updateSurvey: (s) => { const b = get().bundle; if (b) set({ bundle: { ...b, surveys: b.surveys.map((x) => (x.id === s.id ? s : x)) } }); },
  removeSurvey: (id) => { const b = get().bundle; if (b) set({ bundle: { ...b, surveys: b.surveys.filter((x) => x.id !== id) } }); },
  removeFloor: (id) => {
    const b = get().bundle; if (!b) return;
    set({ bundle: { ...b, floors: b.floors.filter((f) => f.id !== id), surveys: b.surveys.filter((s) => s.floorId !== id), rooms: b.rooms.filter((r) => r.floorId !== id), annotations: b.annotations.filter((a) => a.floorId !== id) }, floorId: b.floors.find((f) => f.id !== id)?.id ?? null });
  },
  flush: () => {
    clearTimeout(timer);
    inflight = inflight.then(async () => {
      const b = get().bundle;
      if (!b || dirty.size === 0) return;
      const names = [...dirty]; dirty.clear();
      set({ saveState: 'saving' });
      try {
        for (const n of names) await api.saveCollection(b.project.id, n, b[n] as unknown[]);
        if (dirty.size === 0) set({ saveState: 'saved', saveError: null });
      } catch (e) {
        names.forEach((n) => dirty.add(n));
        set({ saveState: 'error', saveError: (e as Error).message });
        get().say(`Could not save: ${(e as Error).message}`, true);
      }
    });
    return inflight.then(() => dirty.size === 0);
  },
}));

window.addEventListener('beforeunload', (e) => {
  if (dirty.size || useStore.getState().saveState === 'saving') {
    if (dirty.size) void useStore.getState().flush();
    e.preventDefault();
    e.returnValue = true;
  }
});
