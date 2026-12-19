import { describe, expect, it } from 'vitest';
import { settingsSectionFromLocation } from './Settings';

describe('Settings launch deep links (mode=local)', () => {
  it('maps ?section= query to AI / database / tokens / billing', () => {
    expect(settingsSectionFromLocation({
      pathname: '/settings',
      search: '?section=ai',
      hash: '',
    })).toBe('ai');
    expect(settingsSectionFromLocation({
      pathname: '/settings',
      search: '?section=database',
      hash: '',
    })).toBe('database');
    expect(settingsSectionFromLocation({
      pathname: '/settings',
      search: '?section=tokens',
      hash: '',
    })).toBe('tokens');
    expect(settingsSectionFromLocation({
      pathname: '/settings',
      search: '?section=billing',
      hash: '',
    })).toBe('billing');
  });

  it('maps /app hash routes used by landing CTAs', () => {
    expect(settingsSectionFromLocation({
      pathname: '/app',
      search: '',
      hash: '#/settings?section=database',
    })).toBe('database');
    expect(settingsSectionFromLocation({
      pathname: '/app',
      search: '',
      hash: '#/settings?section=tokens',
    })).toBe('tokens');
    expect(settingsSectionFromLocation({
      pathname: '/app',
      search: '',
      hash: '#/settings?section=billing',
    })).toBe('billing');
    expect(settingsSectionFromLocation({
      pathname: '/app',
      search: '',
      hash: '#/api-keys',
    })).toBe('tokens');
    expect(settingsSectionFromLocation({
      pathname: '/app',
      search: '',
      hash: '#/billing',
    })).toBe('billing');
  });

  it('defaults unknown sections to AI provider', () => {
    expect(settingsSectionFromLocation({
      pathname: '/settings',
      search: '?section=unknown',
      hash: '',
    })).toBe('ai');
    expect(settingsSectionFromLocation({
      pathname: '/settings',
      search: '',
      hash: '',
    })).toBe('ai');
  });
});
