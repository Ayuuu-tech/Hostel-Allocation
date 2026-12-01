/** Private-network hosts: localhost and home/campus Wi-Fi ranges (10.x, 172.16–31.x, 192.168.x). */
const PRIVATE_HOST = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * Which browser origins may call the API. FRONTEND_ORIGIN may list several, comma-separated.
 * Outside production any private-network origin is allowed too, so phones and laptops on the
 * same Wi-Fi can use the app running on a dev machine (http://<laptop-ip>:3000).
 */
export function corsAllowed(configured: string, production: boolean) {
  const list = configured
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return (origin: string | undefined) => {
    if (!origin) return true; // same-origin or non-browser clients (curl, tests)
    if (list.includes(origin)) return true;
    if (production) return false;
    try {
      return PRIVATE_HOST.test(new URL(origin).hostname);
    } catch {
      return false;
    }
  };
}

export type CorsOriginFn = (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void;
