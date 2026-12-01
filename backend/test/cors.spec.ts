import { corsAllowed } from '../src/config/cors';

describe('corsAllowed', () => {
  const dev = corsAllowed('http://localhost:3000', false);
  const prod = corsAllowed('https://hostels.bmu.edu.in, https://admin.bmu.edu.in', true);

  it('allows the configured origins (comma-separated)', () => {
    expect(prod('https://hostels.bmu.edu.in')).toBe(true);
    expect(prod('https://admin.bmu.edu.in')).toBe(true);
    expect(dev('http://localhost:3000')).toBe(true);
  });

  it('in development, allows devices on the same Wi-Fi (private addresses)', () => {
    for (const o of ['http://10.7.10.177:3000', 'http://192.168.1.20:3000', 'http://172.20.0.5:3000', 'http://localhost:3001']) expect(dev(o)).toBe(true);
  });

  it('never allows public sites, and in production nothing beyond the list', () => {
    expect(dev('https://evil.example.com')).toBe(false);
    expect(dev('http://172.32.0.1:3000')).toBe(false); // outside 172.16–31
    expect(prod('http://10.7.10.177:3000')).toBe(false);
    expect(prod('http://localhost:3000')).toBe(false);
  });

  it('allows requests without an Origin header (same-origin, curl, server-side)', () => {
    expect(prod(undefined)).toBe(true);
  });
});
