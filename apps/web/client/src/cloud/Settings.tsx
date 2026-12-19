import { useEffect, useState } from 'react';
import { routeHref } from '../app/router';
import { ApiKeys } from './ApiKeys';
import { Billing } from './Billing';
import { Connections } from './Connections';
import './settings.css';

export const SETTINGS_LAUNCH_SECTIONS = [
  ['ai', 'AI provider'],
  ['database', 'Database'],
  ['tokens', 'Personal access tokens'],
  ['billing', 'Billing'],
] as const;

export type SettingsLaunchSection = typeof SETTINGS_LAUNCH_SECTIONS[number][0];

/**
 * Resolve Settings launch section from the current location.
 * Covers deep links used by landing CTAs: ?section=, #/api-keys, #/billing.
 * Extracted for unit coverage without mounting Stripe/Firebase UI.
 */
export function settingsSectionFromLocation(
  location: Pick<Location, 'hash' | 'pathname' | 'search'> = window.location,
): SettingsLaunchSection {
  // Mirror routeSearch(): under /app the query lives on the hash; elsewhere on search.
  const query = location.pathname.startsWith('/app')
    ? (location.hash.split('?')[1] ?? location.search)
    : location.search;
  const requested = new URLSearchParams(query).get('section');
  if (requested === 'database' || requested === 'tokens' || requested === 'billing' || requested === 'ai') {
    return requested;
  }
  const path = `${location.pathname}${location.hash}`;
  if (/(?:#|^)\/api-keys(?:\?|$)/.test(path)) return 'tokens';
  if (/(?:#|^)\/billing(?:\?|$)/.test(path)) return 'billing';
  return 'ai';
}

export function Settings() {
  const [section, setSection] = useState(() => settingsSectionFromLocation());
  useEffect(() => {
    const refresh = () => setSection(settingsSectionFromLocation());
    window.addEventListener('hashchange', refresh);
    window.addEventListener('popstate', refresh);
    return () => {
      window.removeEventListener('hashchange', refresh);
      window.removeEventListener('popstate', refresh);
    };
  }, []);

  return <div className="workspace-keys workspace-settings">
    <h1>Settings</h1>
    <div className="workspace-settings-layout">
      <nav aria-label="Settings sections">
        {SETTINGS_LAUNCH_SECTIONS.map(([id, label]) => <a key={id} aria-current={section === id ? 'page' : undefined}
          href={routeHref('settings', new URLSearchParams({section: id}))}>{label}</a>)}
      </nav>
      <div className="workspace-settings-list">
        {section === 'tokens' ? <ApiKeys />
          : section === 'billing' ? <Billing />
          : <Connections key={section} section={section} />}
      </div>
    </div>
  </div>;
}
