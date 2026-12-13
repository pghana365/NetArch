import type { Product } from './types.ts';

export function validLink(value?: string | null) {
  if (!value || !/^https?:\/\/[^/\s]/i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const u = new URL(value);
    return !u.username && !u.password && u.hostname.includes('.') && !u.hostname.includes('..');
  } catch { return false; }
}

export function checkedDate(value?: string | null) {
  return !!value && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value && Date.parse(value) <= Date.now();
}

// Evidence completeness is enforceable locally. Manufacturer identity and claims need human review.
export function verifiedSpecs(p: Omit<Product, 'id'>) {
  return p.verification === 'verified' && !!p.sku.trim() && checkedDate(p.lastVerified) &&
    validLink(p.officialUrl) && validLink(p.datasheetUrl) && validLink(p.specSource) &&
    !/\(demo\)|\[demo profile\]/i.test(p.manufacturer + p.model) &&
    Object.values(p.specs).some(v => Array.isArray(v) ? v.length > 0 : v != null && v !== '');
}

export function priceEvidence(p: Product) {
  const v = p.price;
  return p.verification !== 'demo' && v && v.amount > 0 && v.sourceType !== 'technician' &&
    v.source.trim() && /^[A-Z]{3}$/.test(v.currency) && checkedDate(v.verifiedOn) ? v : null;
}

export function statusOf(p: Product) {
  return p.verification === 'demo' ? 'demo' : verifiedSpecs(p) ? 'verified' : 'unverified';
}

// Advisory pilot review intervals only. These never change a saved verification date.
export function reviewDate(date: string | null | undefined, days: number, now = Date.now()) {
  const time = date ? Date.parse(date) : NaN;
  if (!Number.isFinite(time) || time > now) return 'missing or invalid date';
  return now - time > days * 86400000 ? 'review due' : 'dated';
}

export function captureEvidence(points: { timestamp?: string | null }[], now = Date.now()) {
  let first = Infinity, last = -Infinity, dated = 0;
  for (const p of points) {
    const time = Date.parse(p.timestamp ?? '');
    if (!Number.isFinite(time) || time > now) continue;
    first = Math.min(first,time);
    last = Math.max(last,time);
    dated++;
  }
  const range = dated ? new Date(first).toISOString() + ' to ' + new Date(last).toISOString() : 'unknown';
  const status = !dated || dated < points.length ? 'incomplete dates' : reviewDate(new Date(first).toISOString(), 365, now);
  return { range, status, dated };
}
