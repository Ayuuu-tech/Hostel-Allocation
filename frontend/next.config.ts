import path from 'node:path';
import type { NextConfig } from 'next';

// Content-Security-Policy for every page. Scripts and styles come only from this site; the API is
// the only other place the app talks to; frames are limited to the two virtual-tour hosts.
// 'unsafe-inline' scripts: Next.js inlines its bootstrap scripts (nonces would make every page dynamic).
const api = new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').origin;
const media = process.env.NEXT_PUBLIC_MEDIA_ORIGIN ?? ''; // S3/MinIO host for uploaded 360° photos, if not the API
const dev = process.env.NODE_ENV !== 'production';
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // In development the API may be reached on the laptop's Wi-Fi address (see lib/api.ts).
  `img-src 'self' data: blob: ${api} ${media}${dev ? ' http://*:4000' : ''}`,
  "font-src 'self' data:",
  `connect-src 'self' ${api} ${api.replace(/^http/, 'ws')} ${media}${dev ? ' ws://localhost:* http://*:4000 ws://*:4000' : ''}`,
  'frame-src https://www.google.com https://www.easytourz.com https://easytourz.com',
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]
  .map((d) => d.replace(/\s+/g, ' ').trim())
  .join('; ');

const nextConfig: NextConfig = {
  output: 'standalone',
  // Let phones and laptops on the same Wi-Fi open the dev server at http://<laptop-ip>:3000.
  // and through a public Cloudflare quick tunnel (scripts/tunnel-proxy.mjs + cloudflared).
  allowedDevOrigins: ['10.*.*.*', '192.168.*.*', '172.*.*.*', '*.local', '*.trycloudflare.com'],
  // Use /shared's TypeScript source directly (not its built dist), so edits there show up in
  // dev immediately instead of a stale cached copy.
  turbopack: {
    root: path.resolve(__dirname, '..'),
    resolveAlias: { '@haas/shared': '../shared/src/index.ts' },
  },
  outputFileTracingRoot: path.resolve(__dirname, '..'),
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' }, // nobody may frame HAAS (clickjacking)
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: CSP },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
