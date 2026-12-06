const isProd = process.env.NODE_ENV === 'production';
// HSTS and upgrade-insecure-requests break plain-http deployments (e.g. a LAN VM before TLS is set up), so they are opt-in.
const https = process.env.FORCE_HTTPS === 'true';
const clerk = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const apiOrigin = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').origin; } catch { return ''; }
})();

// Next.js needs inline bootstrap scripts, so script-src allows 'unsafe-inline' (and 'unsafe-eval' only in dev for HMR).
// Everything else is locked to this origin, the API origin, and (when enabled) Clerk.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}${clerk ? ' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com' : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${clerk ? ' https://img.clerk.com' : ''}`,
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin}${clerk ? ' https://*.clerk.accounts.dev https://*.clerk.com' : ''}`,
  `frame-src ${clerk ? 'https://challenges.cloudflare.com https://*.clerk.accounts.dev' : "'none'"}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd && https ? ['upgrade-insecure-requests'] : []),
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@pathpilot/shared'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          ...(isProd && https ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
        ],
      },
    ];
  },
};
export default nextConfig;
