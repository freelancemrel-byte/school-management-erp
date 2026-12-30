import { csvEscape, invoiceTotals, libraryFine, toCsv } from './domain';
import {
  assertNoDangerousKeys, assertSafeUrl, escapeHtml, moneyAmount,
  redactSensitive, resolveWithinDir, safeDownloadName, sanitizePlainText,
  sniffFileType, validateJobPayload,
} from './security';

describe('CSV injection', () => {
  it.each(['=2+5', '+2+5', '-2+5', '@SUM(A1)', '\t=cmd', '\r=cmd', ' =HYPERLINK("x")'])(
    'prefixes formula cell %j', (v) => { expect(csvEscape(v)).toContain(`'${v.trimStart() === v ? v : ''}`.slice(0, 1) + ''); expect(csvEscape(v).replace(/^"/, '')).toMatch(/^'/); },
  );
  it('keeps genuine negative numbers numeric and escapes quotes/commas', () => {
    expect(csvEscape(-42.5)).toBe('-42.5');
    expect(csvEscape('a,"b"')).toBe('"a,""b"""');
    expect(toCsv([{ name: '=evil', amount: -5 }])).toBe("name,amount\n'=evil,-5");
  });
});

describe('money domain guards', () => {
  it('invoiceTotals clamps negative/huge discount, tax and items', () => {
    expect(invoiceTotals([{ amount: 1000 }], -500, -100)).toEqual({ subtotal: 1000, discount: 0, tax: 0, total: 1000 });
    expect(invoiceTotals([{ amount: 1000 }], 99999, 99999).discount).toBe(1000);
    expect(invoiceTotals([{ amount: -100 }, { amount: NaN }], 0, 0).total).toBe(0);
  });
  it('libraryFine never negative', () => {
    expect(libraryFine(new Date('2026-01-01'), new Date('2026-01-10'), -5)).toBe(0);
    expect(libraryFine(new Date('2026-01-01'), new Date('2026-01-10'), NaN)).toBe(0);
  });
  it('moneyAmount rejects zero/negative/NaN/huge', () => {
    for (const v of [0, -1, NaN, Infinity, 'x', 1e12]) expect(() => moneyAmount('amount', v)).toThrow();
    expect(moneyAmount('amount', '10.005')).toBe(10.01);
    expect(moneyAmount('discount', 0, { allowZero: true })).toBe(0);
  });
});

describe('stored XSS plain-text policy', () => {
  it('strips script, event handlers and javascript: URLs', () => {
    const out = sanitizePlainText('<script>alert(1)</script>Hello <b onclick="x()">World</b> <a href="javascript:alert(1)">link</a>');
    expect(out).not.toMatch(/<|script|onclick|javascript:/i);
    expect(out).toContain('Hello');
    expect(sanitizePlainText('<svg onload=alert(1)></svg>Hi')).toBe('Hi');
    expect(sanitizePlainText('<img src=x onerror=alert(1)>Name')).toBe('Name');
  });
  it('escapeHtml escapes all metacharacters', () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  });
  it('assertSafeUrl rejects scriptable schemes', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', '//evil.example/x']) {
      expect(() => assertSafeUrl('url', u)).toThrow();
    }
    expect(() => assertSafeUrl('url', 'https://example.com/a')).not.toThrow();
    expect(() => assertSafeUrl('url', '/uploads/a.pdf')).not.toThrow();
  });
});

describe('prototype pollution / job payloads / redaction', () => {
  it('rejects __proto__/constructor keys at any depth', () => {
    expect(() => assertNoDangerousKeys(JSON.parse('{"__proto__":{"polluted":1}}'))).toThrow();
    expect(() => assertNoDangerousKeys({ a: [{ constructor: 1 }] })).toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('validateJobPayload whitelists names, caps size, redacts secrets', () => {
    expect(() => validateJobPayload('evil.job', {})).toThrow();
    expect(() => validateJobPayload('report.generate', { blob: 'x'.repeat(9000) })).toThrow();
    expect(validateJobPayload('announcement.dispatch', { announcementId: 'a1', password: 'hunter2', token: 't' }))
      .toEqual({ announcementId: 'a1', password: '[redacted]', token: '[redacted]' });
    expect(redactSensitive({ nested: { apiKey: 'k' } })).toEqual({ nested: { apiKey: '[redacted]' } });
  });
});

describe('upload magic-byte sniffing', () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
  it('accepts real pdf/png/jpeg and canonicalises extension', () => {
    expect(sniffFileType(pdf, '.html')).toEqual({ mime: 'application/pdf', ext: '.pdf' });
    expect(sniffFileType(png, '.exe')).toEqual({ mime: 'image/png', ext: '.png' });
    expect(sniffFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), '.jpg')?.ext).toBe('.jpg');
  });
  it('rejects HTML/SVG/executable/script disguised as images', () => {
    expect(sniffFileType(Buffer.from('<html><script>alert(1)</script>'), '.png')).toBeNull();
    expect(sniffFileType(Buffer.from('<svg onload=alert(1)>'), '.png')).toBeNull();
    expect(sniffFileType(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), '.png')).toBeNull(); // MZ exe
    expect(sniffFileType(Buffer.from([0x7f, 0x45, 0x4c, 0x46]), '.jpg')).toBeNull(); // ELF
    expect(sniffFileType(Buffer.from('#!/bin/sh\nrm -rf /'), '.txt')).toBeNull();
    expect(sniffFileType(Buffer.alloc(0), '.pdf')).toBeNull();
  });
  it('zip only as docx/xlsx, plain text/csv only when not markup', () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]);
    expect(sniffFileType(zip, '.docx')?.ext).toBe('.docx');
    expect(sniffFileType(zip, '.jar')).toBeNull();
    expect(sniffFileType(Buffer.from('a,b\n1,2'), '.csv')).toEqual({ mime: 'text/csv', ext: '.csv' });
    expect(sniffFileType(Buffer.from('hello world'), '.html')).toEqual({ mime: 'text/plain', ext: '.txt' });
  });
});

describe('download path safety', () => {
  it('resolveWithinDir neutralises traversal', () => {
    expect(resolveWithinDir('/srv/uploads', '../../etc/passwd')).toBe('/srv/uploads/passwd');
    expect(resolveWithinDir('/srv/uploads', '..\\..\\secret.txt')).toBe('/srv/uploads/secret.txt');
  });
  it('safeDownloadName strips path, quotes and CRLF header injection', () => {
    expect(safeDownloadName('../../etc/passwd')).toBe('passwd');
    expect(safeDownloadName('a"\r\nSet-Cookie: x.pdf')).not.toMatch(/["\r\n]/);
  });
});
