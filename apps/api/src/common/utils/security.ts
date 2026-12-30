import { BadRequestException } from '@nestjs/common';
import { basename, resolve, sep } from 'path';

/**
 * Plain-text policy: this API stores NO rich HTML. Announcements, certificate
 * bodies/templates, names, homework/assignment text etc. are plain text.
 * Anything tag-like is stripped on save (defence in depth for web/mobile/
 * print/PDF renderers), and renderers must still escape via escapeHtml().
 */
export function sanitizePlainText(value: string): string {
  return value
    // Drop dangerous elements together with their content.
    .replace(/<\s*(script|style|iframe|object|embed|form|svg|math|template|noscript)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|form|svg|math|link|meta|base)\b[^>]*\/?>/gi, '')
    // Strip every remaining tag (incl. event-handler attributes on them).
    .replace(/<[^>]*>/g, '')
    // Neutralise stray scriptable URL schemes left as text.
    .replace(/\b(javascript|vbscript|data)\s*:/gi, '$1 :');
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/** Reject prototype-pollution keys anywhere (bounded depth) in client input. */
export function assertNoDangerousKeys(value: unknown, depth = 0): void {
  if (depth > 6 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) { for (const v of value) assertNoDangerousKeys(v, depth + 1); return; }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) throw new BadRequestException(`Invalid field: ${key}`);
    assertNoDangerousKeys((value as Record<string, unknown>)[key], depth + 1);
  }
}

export function isScalar(v: unknown): v is string | number | boolean | null {
  return v === null || ['string', 'number', 'boolean'].includes(typeof v);
}

/** Only http(s) or site-relative URLs may be stored in *Url/link fields. */
export function assertSafeUrl(field: string, value: unknown): void {
  if (value === null || value === undefined || value === '') return;
  if (typeof value !== 'string') throw new BadRequestException(`${field} must be a string`);
  const v = value.trim();
  if (/^\/(?!\/)/.test(v)) return; // site-relative, not protocol-relative
  let url: URL;
  try { url = new URL(v); } catch { throw new BadRequestException(`${field} must be a valid http(s) or relative URL`); }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new BadRequestException(`${field} must use http(s)`);
  }
}

export function finiteNumber(field: string, value: unknown): number {
  const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new BadRequestException(`${field} must be a finite number`);
  return n;
}

/** Money: finite, >0 (or >=0), at most 2dp (rounded), sane upper bound. */
export function moneyAmount(field: string, value: unknown, opts: { allowZero?: boolean; max?: number } = {}): number {
  const n = finiteNumber(field, value);
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  if (opts.allowZero ? rounded < 0 : rounded <= 0) {
    throw new BadRequestException(`${field} must be ${opts.allowZero ? 'non-negative' : 'positive'}`);
  }
  if (rounded > (opts.max ?? 10_000_000)) throw new BadRequestException(`${field} is unreasonably large`);
  return rounded;
}

export function validDate(field: string, value: unknown): Date {
  const d = value instanceof Date ? value : new Date(String(value ?? ''));
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${field} must be a valid date`);
  return d;
}

// ---- Upload sniffing (magic bytes; client MIME/extension are untrusted) ----
export interface SniffedType { mime: string; ext: string }
const startsWith = (buf: Buffer, bytes: number[], offset = 0) =>
  bytes.every((b, i) => buf[offset + i] === b);

/**
 * Identify an upload by content. Returns null for anything not on the
 * allowlist — notably HTML, SVG, scripts and executables (MZ/ELF), however
 * they are named or whatever Content-Type the client claimed.
 * ZIP containers (docx/xlsx) are accepted as generic office zip only when the
 * claimed extension is .docx/.xlsx; the stored extension is canonicalised.
 */
export function sniffFileType(buf: Buffer, claimedExt = ''): SniffedType | null {
  if (!buf.length) return null;
  const ext = claimedExt.toLowerCase();
  // Executables/scripts are never documents, whatever the claimed type.
  if (startsWith(buf, [0x4d, 0x5a]) || startsWith(buf, [0x7f, 0x45, 0x4c, 0x46]) ||
      startsWith(buf, [0xfe, 0xed, 0xfa, 0xce]) || startsWith(buf, [0xcf, 0xfa, 0xed, 0xfe]) ||
      buf.subarray(0, 2).toString('latin1') === '#!') return null;
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: '.pdf' }; // %PDF-
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: '.jpg' };
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: '.png' };
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return { mime: 'image/gif', ext: '.gif' };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp' };
  }
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) { // ZIP -> OOXML only
    if (ext === '.docx') return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: '.docx' };
    if (ext === '.xlsx') return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx' };
    return null;
  }
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0])) { // OLE2 -> legacy Office only
    if (ext === '.doc') return { mime: 'application/msword', ext: '.doc' };
    if (ext === '.xls') return { mime: 'application/vnd.ms-excel', ext: '.xls' };
    return null;
  }
  // Plain text / CSV: no NUL bytes, valid-ish UTF-8, and not markup/script.
  const sample = buf.subarray(0, 8192);
  if (!sample.includes(0)) {
    const text = sample.toString('utf8');
    const head = text.replace(/^\uFEFF/, '').trimStart().toLowerCase();
    const markup = head.startsWith('<') || head.startsWith('#!') ||
      /<\s*(script|html|svg|iframe|body|head)\b/.test(head);
    const controls = [...text].some((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) && !'\n\r\t'.includes(c));
    if (!markup && !controls) {
      return ext === '.csv' ? { mime: 'text/csv', ext: '.csv' } : { mime: 'text/plain', ext: '.txt' };
    }
  }
  return null;
}

/** Basename-only, header-safe download filename. */
export function safeDownloadName(name: unknown, fallback = 'download'): string {
  const base = basename(String(name ?? '').replace(/\\/g, '/'))
    .replace(/[\r\n"\\]/g, '').replace(/[^\w.\- ]+/g, '_').trim();
  return (base && base !== '.' && base !== '..' ? base : fallback).slice(0, 120);
}

/** Resolve `name` inside `dir`, rejecting any traversal outside it. */
export function resolveWithinDir(dir: string, name: string): string {
  const root = resolve(dir);
  const target = resolve(root, basename(String(name).replace(/\\/g, '/')));
  if (target !== root && !target.startsWith(root + sep)) {
    throw new BadRequestException('Invalid file path');
  }
  return target;
}

const SENSITIVE_KEY = /(pass(word)?|token|secret|otp|authorization|cookie|api[-_]?key|credential|card|cvv)/i;

/** Deep-copy with sensitive values redacted — safe for logs/queues. */
export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactSensitive(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redactSensitive(v, depth + 1);
  }
  return out;
}

export const ALLOWED_JOBS = new Set(['announcement.dispatch', 'notification.dispatch', 'report.generate']);

/** BullMQ payloads: known job names, plain small objects, no secrets/PII blobs. */
export function validateJobPayload(name: string, data: unknown): Record<string, unknown> {
  if (!ALLOWED_JOBS.has(name)) throw new BadRequestException(`Unknown job: ${name}`);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new BadRequestException('Job payload must be an object');
  }
  assertNoDangerousKeys(data);
  const clean = redactSensitive(data) as Record<string, unknown>;
  if (JSON.stringify(clean).length > 8192) throw new BadRequestException('Job payload too large');
  return clean;
}
