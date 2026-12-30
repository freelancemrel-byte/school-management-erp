import { isCsrfSafe } from './csrf.guard';

const origins = ['http://localhost:3000'];
const cookieReq = (headers: Record<string, string>) => ({
  method: 'POST', headers, cookies: { access_token: 'x' },
});

describe('CSRF origin check (cookie auth)', () => {
  it('allows safe methods', () => {
    expect(isCsrfSafe({ method: 'GET', headers: { origin: 'https://evil.example' }, cookies: { access_token: 'x' } }, origins)).toBe(true);
  });
  it('allows Bearer requests regardless of origin (mobile/e2e)', () => {
    expect(isCsrfSafe(cookieReq({ authorization: 'Bearer t', origin: 'https://evil.example' }), origins)).toBe(true);
  });
  it('allows allowlisted origin', () => {
    expect(isCsrfSafe(cookieReq({ origin: 'http://localhost:3000' }), origins)).toBe(true);
  });
  it('allows same-origin (Host match, proxied deployment)', () => {
    expect(isCsrfSafe(cookieReq({ origin: 'https://school.example', host: 'school.example' }), origins)).toBe(true);
  });
  it('blocks cross-site cookie POST', () => {
    expect(isCsrfSafe(cookieReq({ origin: 'https://evil.example', host: 'school.example' }), origins)).toBe(false);
  });
  it('blocks cross-site referer when origin absent', () => {
    expect(isCsrfSafe(cookieReq({ referer: 'https://evil.example/form', host: 'school.example' }), origins)).toBe(false);
  });
  it('allows non-browser cookie clients with no Origin/Referer', () => {
    expect(isCsrfSafe(cookieReq({}), origins)).toBe(true);
  });
  it('does not apply when no auth cookie is present (login)', () => {
    expect(isCsrfSafe({ method: 'POST', headers: { origin: 'https://evil.example' }, cookies: {} }, origins)).toBe(true);
  });
});
