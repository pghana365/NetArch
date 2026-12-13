import { useMemo } from 'react';
import { useStore } from './store.ts';
import { toProductMap } from '@shared/ports.ts';
import { summarize, validate } from '@shared/validation.ts';
import { costReport } from '@shared/cabling.ts';

/** Everything computed live from the current project state by the deterministic engines. */
export function useDerived() {
  const bundle = useStore((s) => s.bundle);
  const catalog = useStore((s) => s.catalog);
  return useMemo(() => {
    const products = toProductMap(catalog);
    if (!bundle) return { products, results: [], summary: summarize([]), cost: null };
    const { project, floors, rooms, annotations, devices, connections, racks, networks, requirements, surveys } = bundle;
    const results = validate({ projectId: project.id, settings: project.settings, budget: project.budget, floors, rooms, annotations, devices, connections, racks, networks, requirements, surveys, catalog });
    const cost = costReport(devices, connections, racks, floors, annotations, products, project.settings, project.budget, bundle.rooms);
    return { products, results, summary: summarize(results), cost };
  }, [bundle, catalog]);
}
