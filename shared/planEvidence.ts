import type { Floor, Span, Pt } from './types.ts';
import { dist } from './geometry.ts';

export function spanDifference(scale: number | null, span: Span) {
  if (!scale || scale <= 0 || !(span.meters > 0)) return null;
  const calculated = dist(span.a, span.b) / scale;
  return Number.isFinite(calculated) && calculated > 0 && Number.isFinite(span.meters)
    ? { calculated, difference: calculated - span.meters } : null;
}

export function insidePlan(f: Floor, p: Pt) {
  const { x, y, rotationDeg, scale } = f.alignment;
  const angle = rotationDeg * Math.PI / 180;
  const dx = p.x - x, dy = p.y - y;
  const u = (dx*Math.cos(angle) + dy*Math.sin(angle))/scale;
  const v = (dy*Math.cos(angle) - dx*Math.sin(angle))/scale;
  return u >= 0 && v >= 0 && u <= f.widthPx && v <= f.heightPx;
}

export function planFiles(floors: Floor[]) {
  const files = new Map<string, NonNullable<Floor['file']>>();
  for (const f of floors) for (const version of [...(f.history ?? []), f]) {
    if (version.file) files.set(version.file.storedName, version.file);
  }
  return [...files.values()];
}
