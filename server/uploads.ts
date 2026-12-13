import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { imageSize } from 'image-size';
import { UPLOAD_DIR } from './db.ts';

export const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 25) * 1024 * 1024;

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 2, fields: 20 } });

export type Sniffed = 'png' | 'jpg' | 'pdf' | 'zip' | 'text' | 'unknown';

/** Determine the real type from file content. The client-provided mime type/extension is never trusted. */
export function sniff(buf: Buffer): Sniffed {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 1024).toString('latin1').includes('%PDF-')) return 'pdf';
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 3 || buf[2] === 5)) return 'zip';
  const head = buf.subarray(0, 4096);
  if (!head.includes(0)) return 'text';
  return 'unknown';
}

export const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', pdf: 'application/pdf', csv: 'text/csv; charset=utf-8', json: 'application/json; charset=utf-8' };

export function storeFile(buf: Buffer, ext: 'png' | 'jpg' | 'pdf' | 'csv' | 'json'): string {
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf, { flag: 'wx' });
  return name;
}

export function removeFiles(names: string[]) {
  for (const n of names) {
    if (!/^[a-f0-9-]{36}\.(png|jpg|pdf|csv|json)$/.test(n)) continue;
    try { fs.unlinkSync(path.join(UPLOAD_DIR, n)); } catch { /* already gone */ }
  }
}

export class ImageInputError extends Error {
  constructor(public status: 400 | 413, message: string) { super(message); }
}

export function dimensions(buf: Buffer): { width: number; height: number } {
  const unreadable = new ImageInputError(400, 'Could not read image dimensions. Check the file or re-export as PNG or JPEG.');
  let d;
  try { d = imageSize(buf); } catch { throw unreadable; }
  if (!d.width || !d.height) throw unreadable;
  if (d.width * d.height > 120_000_000) throw new ImageInputError(413, 'Image is too large (over 120 megapixels). Upload a smaller copy and retain the original.');
  return { width: d.width, height: d.height };
}
