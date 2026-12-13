import type { Device, DeviceType, Product, ProductCategory } from '@shared/types.ts';
import { uid } from '@shared/geometry.ts';

export const TYPE_COLOR: Record<DeviceType, string> = {
  internet: 'var(--c-internet)', router: 'var(--c-router)', firewall: 'var(--c-firewall)', switch: 'var(--c-switch)', 'access-point': 'var(--c-ap)',
  server: 'var(--c-server)', 'patch-panel': 'var(--c-pp)', endpoint: 'var(--c-endpoint)',
};
export const TYPE_LABEL: Record<DeviceType, string> = {
  internet: 'Internet / ISP', router: 'Router', firewall: 'Firewall', switch: 'Switch', 'access-point': 'Access point', server: 'Server', 'patch-panel': 'Patch panel', endpoint: 'Endpoint group',
};
export const TYPE_PREFIX: Record<DeviceType, string> = { internet: 'WAN', router: 'RTR', firewall: 'FW', switch: 'SW', 'access-point': 'AP', server: 'SRV', 'patch-panel': 'PP', endpoint: 'EP' };
export const TYPE_CATEGORY: Partial<Record<DeviceType, ProductCategory>> = { router: 'router', firewall: 'firewall', switch: 'switch', 'access-point': 'access-point', server: 'server', 'patch-panel': 'patch-panel' };
export const TYPE_LETTER: Record<DeviceType, string> = { internet: 'I', router: 'R', firewall: 'F', switch: 'S', 'access-point': 'A', server: 'V', 'patch-panel': 'P', endpoint: 'E' };

export function DeviceGlyph({ d, k, selected, dim, onPointerDown, label = true }: { d: Device; k: number; selected?: boolean; dim?: boolean; onPointerDown?: (e: React.PointerEvent) => void; label?: boolean }) {
  const r = 11 / k;
  const col = TYPE_COLOR[d.type];
  return (
    <g transform={`translate(${d.x} ${d.y})`} onPointerDown={onPointerDown} style={{ cursor: 'move', opacity: dim ? 0.45 : 1 }}>
      {selected && <circle r={r + 4 / k} fill="none" stroke="#1f5fbf" strokeWidth={2 / k} />}
      {d.type === 'access-point'
        ? <circle r={r} fill={col} stroke="#fff" strokeWidth={1.5 / k} strokeDasharray={d.status === 'proposed' ? `${3 / k}` : undefined} />
        : <rect x={-r} y={-r * 0.8} width={r * 2} height={r * 1.6} rx={2 / k} fill={col} stroke="#fff" strokeWidth={1.5 / k} />}
      <text textAnchor="middle" dy={4 / k} fontSize={11 / k} fill="#fff" fontWeight={700} style={{ pointerEvents: 'none' }}>{TYPE_LETTER[d.type]}</text>
      {label && <text y={r + 12 / k} textAnchor="middle" fontSize={11 / k} fill="#1c2430" stroke="#fff" strokeWidth={3 / k} paintOrder="stroke" style={{ pointerEvents: 'none' }}>{d.name}{d.type === 'endpoint' && d.quantity > 1 ? ` ×${d.quantity}` : ''}</text>}
    </g>
  );
}

export function newDevice(projectId: string, type: DeviceType, name: string, floorId: string | null, x: number, y: number, extra: Partial<Device> = {}): Device {
  return {
    id: uid(), projectId, name, type, productId: null, manufacturer: '', model: '', sku: '', quantity: 1, quantitySource: 'technician', floorId, x, y,
    status: 'proposed', origin: 'manual', poePowered: type === 'access-point', powerDrawW: null, networkIds: [], notes: '', ...(type === 'endpoint' ? { endpointKind: 'desktop' as const } : {}), ...extra,
  };
}

export function nextName(devices: Device[], type: DeviceType) {
  const pre = TYPE_PREFIX[type];
  let n = 0;
  for (const d of devices) { const m = d.name.match(new RegExp(`^${pre}-(\\d+)$`)); if (m) n = Math.max(n, Number(m[1])); }
  return `${pre}-${String(n + 1).padStart(2, '0')}`;
}

export const productLabel = (p: Product) => `${p.manufacturer} ${p.model}${p.verification === 'demo' ? ' (demo profile)' : ''}`;
