import type { Floor, Pt } from './types.ts';

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const manhattan = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function pointInRect(p: Pt, r: { x: number; y: number; w: number; h: number }) {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export function pointInPolygon(p: Pt, poly: Pt[]) {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function polylineLength(pts: Pt[]) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

export function rotatePoint(p: Pt, deg: number, around: Pt = { x: 0, y: 0 }): Pt {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  const dx = p.x - around.x, dy = p.y - around.y;
  return { x: around.x + dx * c - dy * s, y: around.y + dx * s + dy * c };
}

export function centroid(pts: Pt[]): Pt {
  if (!pts.length) return { x: 0, y: 0 };
  return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
}

export const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
export const uid = () => (globalThis.crypto as Crypto).randomUUID();

/** Axis-aligned bounds of the (aligned) floor-plan image in canvas coordinates. */
export function floorBounds(f: Floor): { x: number; y: number; w: number; h: number } {
  const a = f.alignment;
  const w = f.widthPx * a.scale, h = f.heightPx * a.scale;
  const corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }].map((p) => rotatePoint(p, a.rotationDeg));
  const xs = corners.map((p) => p.x + a.x), ys = corners.map((p) => p.y + a.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const px2m2 = (pxArea: number, pxPerM: number) => pxArea / (pxPerM * pxPerM);
