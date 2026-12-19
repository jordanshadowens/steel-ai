import { describe, expect, it } from 'vitest';
import { signupIntent } from './AccountGate';

describe('signupIntent (mode=local launch surface)', () => {
  it('detects hash, path, and intent query signup CTAs', () => {
    expect(signupIntent({ pathname: '/app', search: '', hash: '#/signup' })).toBe(true);
    expect(signupIntent({ pathname: '/signup', search: '', hash: '' })).toBe(true);
    expect(signupIntent({ pathname: '/', search: '?intent=signup', hash: '' })).toBe(true);
    expect(signupIntent({ pathname: '/app', search: '', hash: '#/creator?intent=signup' })).toBe(true);
  });

  it('ignores sign-in and unrelated routes', () => {
    expect(signupIntent({ pathname: '/app', search: '', hash: '#/signin' })).toBe(false);
    expect(signupIntent({ pathname: '/settings', search: '', hash: '' })).toBe(false);
    expect(signupIntent({ pathname: '/', search: '?intent=billing', hash: '' })).toBe(false);
  });
});
