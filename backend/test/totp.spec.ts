import { base32Decode, base32Encode, matchTotp, newTotpSecret, openSecret, otpauthUrl, sealSecret, totpCode, totpStep } from '../src/auth/totp';

describe('authenticator codes (TOTP)', () => {
  // RFC 6238 test vector: SHA-1, secret "12345678901234567890", time 59 s → 94287082 (8 digits).
  const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

  it('matches the RFC 6238 test vectors (last 6 digits)', () => {
    expect(totpCode(RFC_SECRET, totpStep(59_000))).toBe('287082');
    expect(totpCode(RFC_SECRET, totpStep(1111111109_000))).toBe('081804');
    expect(totpCode(RFC_SECRET, totpStep(2000000000_000))).toBe('279037');
  });

  it('base32 round-trips', () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it('accepts the current code and one step either side, nothing else', () => {
    const at = 1_800_000_000_000;
    const step = totpStep(at);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), null, at)).toBe(step);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), null, at)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), null, at)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), null, at)).toBeNull();
    expect(matchTotp(RFC_SECRET, 'abcdef', null, at)).toBeNull();
  });

  it('refuses a code that was already used', () => {
    const at = 1_800_000_000_000;
    const step = totpStep(at);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), step, at)).toBeNull();
  });

  it('seals the secret so the stored value is useless without the server secret', () => {
    const secret = newTotpSecret();
    const sealed = sealSecret(secret, 'server-secret-a');
    expect(sealed).not.toContain(secret);
    expect(openSecret(sealed, 'server-secret-a')).toBe(secret);
    expect(() => openSecret(sealed, 'server-secret-b')).toThrow();
  });

  it('builds an otpauth link an authenticator app can scan', () => {
    expect(otpauthUrl('ABC', 'a@bmu.edu.in')).toBe('otpauth://totp/BMU%20Hostels%3Aa%40bmu.edu.in?secret=ABC&issuer=BMU%20Hostels&algorithm=SHA1&digits=6&period=30');
  });
});
