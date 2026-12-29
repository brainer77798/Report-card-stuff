import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

function supabaseOrigins(raw: string | undefined): { http: string; ws: string } {
  if (!raw) return { http: '', ws: '' };
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { http: '', ws: '' };
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return { http: parsed.origin, ws: `${wsProtocol}//${parsed.host}` };
  } catch {
    return { http: '', ws: '' };
  }
}

const supabase = supabaseOrigins(process.env.NEXT_PUBLIC_SUPABASE_URL);

// Content-Security-Policy. Next.js requires inline scripts for hydration; a nonce-based
// policy can replace 'unsafe-inline' later (see docs/security.md).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval'" : ''} https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase.http}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabase.http} ${supabase.ws} https://challenges.cloudflare.com`,
  'frame-src https://challenges.cloudflare.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]
  .join('; ')
  .replace(/\s{2,}/g, ' ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: {
    root: process.cwd(),
  },
  serverExternalPackages: ['exceljs', 'jspdf'],
  experimental: {
    serverActions: { bodySizeLimit: '8mb' },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
