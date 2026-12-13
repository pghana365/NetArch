import { useEffect, useState, type ReactNode } from 'react';
import type { ValidationStatus } from '@shared/types.ts';

export const STATUS_LABEL: Record<ValidationStatus, string> = { pass: 'Pass', warning: 'Warning', fail: 'Fail', unverified: 'Unverified' };
export const StatusBadge = ({ s }: { s: ValidationStatus }) => <span className={`badge ${s}`}>{STATUS_LABEL[s]}</span>;
export const Badge = ({ kind, children }: { kind: string; children: ReactNode }) => <span className={`badge ${kind}`}>{children}</span>;

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <span className="faint small" style={{ marginTop: 2 }}>{hint}</span>}
    </label>
  );
}

/** Number input that keeps its own text while typing and commits valid numbers. Empty => null. */
export function NumInput({ value, onChange, min, max, step, placeholder, disabled }: { value: number | null | undefined; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; placeholder?: string; disabled?: boolean }) {
  const [txt, setTxt] = useState(value == null ? '' : String(value));
  useEffect(() => { setTxt((t) => (Number(t) === value || (t === '' && value == null) ? t : value == null ? '' : String(value))); }, [value]);
  return (
    <input
      className="input num" type="number" inputMode="decimal" value={txt} min={min} max={max} step={step ?? 'any'} placeholder={placeholder} disabled={disabled}
      onChange={(e) => {
        setTxt(e.target.value);
        if (e.target.value === '') return onChange(null);
        const n = Number(e.target.value);
        if (Number.isFinite(n) && (min == null || n >= min) && (max == null || n <= max)) onChange(n);
      }}
    />
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <div className="mh">{title}<button className="btn sm ghost right" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="mb">{children}</div>
        {footer && <div className="mf">{footer}</div>}
      </div>
    </div>
  );
}

export const Card = ({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <section className="card"><div className="ch"><h3>{title}</h3><span className="right row">{actions}</span></div><div className="cb">{children}</div></section>
);

export const fmt = (n: number | null | undefined, d = 0) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 }));
export const money = (n: number | null | undefined, cur: string) => (n == null ? '—' : `${cur} ${fmt(n, 2)}`);

export function download(url: string) {
  const a = document.createElement('a');
  a.href = url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
}

export function confirmAction(msg: string) { return window.confirm(msg); }
