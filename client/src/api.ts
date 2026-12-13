import type { CollectionName, Floor, Product, ProjectBundle, Requirement, Survey } from '@shared/types.ts';

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

async function call<T>(method: string, url: string, body?: unknown, form?: FormData): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const details = Array.isArray(data?.details) ? ` (${data.details.join('; ')})` : '';
    throw new ApiError(res.status, (data?.error ?? `Request failed (${res.status})`) + details);
  }
  return data as T;
}

export interface ProjectListItem { id: string; name: string; organization: string; location: string; updatedAt: string; floorCount: number; deviceCount: number }
export interface AiStatus { configured: boolean; model: string | null; requiredEnv: string[]; unavailable: string[] }

export const api = {
  projects: () => call<ProjectListItem[]>('GET', '/api/projects'),
  createProject: (b: unknown) => call<ProjectBundle>('POST', '/api/projects', b),
  pilotInputs: (id: string) => call<{project:ProjectBundle;catalog:Product[]}>('GET', `/api/projects/${id}/reports/pilot-inputs`),
  bundle: (id: string) => call<ProjectBundle>('GET', `/api/projects/${id}`),
  updateProject: (id: string, b: unknown) => call<ProjectBundle>('PUT', `/api/projects/${id}`, b),
  deleteProject: (id: string) => call<void>('DELETE', `/api/projects/${id}`),
  saveCollection: (id: string, name: CollectionName, items: unknown[]) => call<{ saved: number }>('PUT', `/api/projects/${id}/collections/${name}`, items),
  addFloor: (id: string, fields: { name: string; level: number }, file?: File | null, preview?: Blob | null) => {
    const f = new FormData();
    f.append('name', fields.name); f.append('level', String(fields.level));
    if (preview) f.append('preview', preview, 'preview.png');
    if (file) f.append('file', file);
    return call<Floor>('POST', `/api/projects/${id}/floors`, undefined, f);
  },
  replacePlan: (fid: string, file: File, preview?: Blob | null) => {
    const f = new FormData();
    if (preview) f.append('preview', preview, 'preview.png');
    f.append('file', file);
    return call<Floor>('POST', `/api/floors/${fid}/plan`, undefined, f);
  },
  patchFloor: (fid: string, patch: Partial<Floor> & { dimensionCheck?: Floor["calibration"] }) => call<Floor>('PATCH', `/api/floors/${fid}`, patch),
  deleteFloor: (fid: string) => call<void>('DELETE', `/api/floors/${fid}`),
  addSurvey: (id: string, floorId: string, file: File, name: string, synthetic: boolean) => {
    const f = new FormData();
    f.append('floorId', floorId); f.append('name', name); f.append('synthetic', String(synthetic)); f.append('file', file);
    return call<Survey>('POST', `/api/projects/${id}/surveys`, undefined, f);
  },
  patchSurvey: (sid: string, patch: Partial<Survey>) => call<Survey>('PATCH', `/api/surveys/${sid}`, patch),
  deleteSurvey: (sid: string) => call<void>('DELETE', `/api/surveys/${sid}`),
  catalog: () => call<Product[]>('GET', '/api/catalog'),
  saveProduct: ({ id, ...rest }: Product) => call<Product>(id ? 'PUT' : 'POST', id ? `/api/catalog/${id}` : '/api/catalog', id ? { id, ...rest } : rest),
  deleteProduct: (id: string) => call<void>('DELETE', `/api/catalog/${id}`),
  importCatalog: (items: unknown) => call<{ imported: number }>('POST', '/api/catalog/import', items),
  aiStatus: () => call<AiStatus>('GET', '/api/ai/status'),
  extract: (id: string, text: string) => call<{ mode: 'ai' | 'keyword'; configured: boolean; candidates: Requirement[]; warning?: string }>('POST', `/api/projects/${id}/ai/extract-requirements`, { text }),
  explain: (b: unknown) => call<{ text: string; note: string }>('POST', '/api/ai/explain', b),
};

export const fileUrl = (name: string | null | undefined) => (name ? `/files/${name}` : '');
export const reportUrl = (id: string, kind: string) => `/api/projects/${id}/reports/${kind}`;
