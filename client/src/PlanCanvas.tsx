import { useCallback, useEffect, useRef, useState, type ReactNode, type PointerEvent as RPE } from 'react';
import type { Floor, Pt } from '@shared/types.ts';
import { floorBounds } from '@shared/geometry.ts';
import { fileUrl } from './api.ts';

export interface CanvasCtx {
  /** current zoom: screen px per canvas unit. Divide sizes by it to keep them constant on screen. */
  k: number;
  toPlan: (e: { clientX: number; clientY: number }) => Pt;
  /** begin a drag that is followed on the window (used by shapes and handles) */
  startDrag: (move: (p: Pt, e: PointerEvent) => void, end?: (p: Pt) => void) => void;
}

interface Props {
  floor: Floor;
  cursor?: string;
  hideImage?: boolean;
  onPlanDown?: (p: Pt, e: RPE<SVGSVGElement>, ctx: CanvasCtx) => boolean | void;
  onPlanMove?: (p: Pt) => void;
  onPlanDblClick?: (p: Pt) => void;
  children: (c: CanvasCtx) => ReactNode;
  hud?: ReactNode;
  overlay?: ReactNode;
}

export function PlanCanvas({ floor, cursor, hideImage, onPlanDown, onPlanMove, onPlanDblClick, children, hud, overlay }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view); viewRef.current = view;
  const [cursorPt, setCursorPt] = useState<Pt | null>(null);

  const fit = useCallback(() => {
    const el = svg.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const b = floorBounds(floor);
    const k = Math.min((r.width - 40) / b.w, (r.height - 40) / b.h);
    if (!Number.isFinite(k) || k <= 0) return;
    setView({ k, x: (r.width - b.w * k) / 2 - b.x * k, y: (r.height - b.h * k) / 2 - b.y * k });
  }, [floor.id, floor.widthPx, floor.heightPx]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fit(); }, [fit]);
  useEffect(() => { const el = svg.current; if (!el) return; const ro = new ResizeObserver(() => fit()); ro.observe(el); return () => ro.disconnect(); }, [fit]);

  const toPlan = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const r = svg.current!.getBoundingClientRect(); const v = viewRef.current;
    return { x: (e.clientX - r.left - v.x) / v.k, y: (e.clientY - r.top - v.y) / v.k };
  }, []);

  useEffect(() => {
    const el = svg.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(); const v = viewRef.current;
      const f = Math.exp(-e.deltaY * 0.0015);
      const k = Math.min(Math.max(v.k * f, 0.02), 40);
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      setView({ k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const startDrag = useCallback((move: (p: Pt, e: PointerEvent) => void, end?: (p: Pt) => void) => {
    const mv = (e: PointerEvent) => move(toPlan(e), e);
    const up = (e: PointerEvent) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); end?.(toPlan(e)); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }, [toPlan]);

  const ctx: CanvasCtx = { k: view.k, toPlan, startDrag };

  const down = (e: RPE<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2) return;
    const p = toPlan(e);
    if (onPlanDown?.(p, e, ctx)) return;
    // background drag pans
    const sx = e.clientX, sy = e.clientY, v0 = viewRef.current;
    const mv = (ev: PointerEvent) => setView({ ...v0, x: v0.x + ev.clientX - sx, y: v0.y + ev.clientY - sy });
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  const a = floor.alignment;
  const zoomBy = (f: number) => { const el = svg.current!; const r = el.getBoundingClientRect(); const v = viewRef.current; const k = Math.min(Math.max(v.k * f, 0.02), 40); const mx = r.width / 2, my = r.height / 2; setView({ k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k }); };

  return (
    <div className="canvaswrap">
      <svg
        ref={svg} style={{ cursor: cursor ?? 'grab' }} onPointerDown={down}
        onPointerMove={(e) => { const p = toPlan(e); setCursorPt(p); onPlanMove?.(p); }}
        onPointerLeave={() => setCursorPt(null)}
        onDoubleClick={(e) => onPlanDblClick?.(toPlan(e))} onContextMenu={(e) => e.preventDefault()}
        role="img" aria-label={`Floor plan canvas: ${floor.name}`}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {!hideImage && floor.previewName && (
            <image href={fileUrl(floor.previewName)} width={floor.widthPx} height={floor.heightPx} opacity={a.opacity} preserveAspectRatio="none"
              transform={`translate(${a.x} ${a.y}) rotate(${a.rotationDeg}) scale(${a.scale})`} />
          )}
          {!floor.previewName && (() => { const b = floorBounds(floor); return <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#fff" stroke="#b7bec9" strokeDasharray={`${6 / view.k}`} />; })()}
          {children(ctx)}
        </g>
      </svg>
      <div className="hud">
        zoom {(view.k * 100).toFixed(0)}%{cursorPt && ` · ${cursorPt.x.toFixed(0)}, ${cursorPt.y.toFixed(0)} px`}
        {cursorPt && floor.pxPerM ? ` · ${(cursorPt.x / floor.pxPerM).toFixed(1)}, ${(cursorPt.y / floor.pxPerM).toFixed(1)} m` : ''}
        {floor.pxPerM ? '' : ' · scale not calibrated'}{hud}
      </div>
      <div style={{ position: 'absolute', left: 8, top: 8, display: 'flex', gap: 4 }}>
        <button className="btn sm" onClick={() => zoomBy(1.25)} aria-label="Zoom in">＋</button>
        <button className="btn sm" onClick={() => zoomBy(0.8)} aria-label="Zoom out">－</button>
        <button className="btn sm" onClick={fit}>Fit</button>
      </div>
      {overlay}
    </div>
  );
}
