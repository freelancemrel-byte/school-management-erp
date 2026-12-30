/** @type {import('next').NextConfig} */

// Security headers. CSP notes:
// - script-src needs 'unsafe-inline' for Next.js inline bootstrap scripts
//   (no nonce middleware in this app); 'unsafe-eval' is added ONLY in
//   development, where React Refresh / HMR require it.
// - connect-src allows the configured API origin (NEXT_PUBLIC_API_URL is
//   inlined at build time, so this config sees the same value) plus
//   ws:/wss: in development for HMR.
// - img-src allows https: logos (school logoUrl is admin-entered data;
//   the URL scheme is also validated in lib/safe-url.ts before rendering).
const isDev = process.env.NODE_ENV !== 'production';
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
let apiOrigin = '';
try { apiOrigin = new URL(apiUrl).origin; } catch { apiOrigin = ''; }

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https:${isDev ? ' http:' : ''}`,
  "font-src 'self' data:",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}${isDev ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // NOTE: no upgrade-insecure-requests — the documented local Docker stack
  // serves the production build over plain http://localhost.
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
];

// HSTS only when this is a production build served for an HTTPS API origin
// (the documented production setup sets NEXT_PUBLIC_API_URL=https://...).
// Sending HSTS over plain-HTTP local Docker would be ignored by browsers
// anyway, and must never pin a dev hostname to HTTPS.
if (!isDev && apiUrl.startsWith('https://')) {
  securityHeaders.push({
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  });
}

const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};
export default nextConfig;
