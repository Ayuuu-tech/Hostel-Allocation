import { canSignIn, canTransition } from '../src/auth/status-policy';

describe('account status lifecycle', () => {
  it.each([
    ['pending_verification', 'active', true],
    ['pending_verification', 'suspended', false],
    ['active', 'suspended', true],
    ['active', 'pending_verification', false],
    ['suspended', 'active', true],
    ['deactivated', 'active', true],
    ['deactivated', 'suspended', false],
    ['active', 'active', false],
  ] as const)('%s → %s allowed: %s', (from, to, expected) => {
    expect(canTransition(from, to)).toBe(expected);
  });

  it('only active and pending accounts can sign in', () => {
    expect(canSignIn('active')).toBe(true);
    expect(canSignIn('pending_verification')).toBe(true);
    expect(canSignIn('suspended')).toBe(false);
    expect(canSignIn('deactivated')).toBe(false);
  });
});
