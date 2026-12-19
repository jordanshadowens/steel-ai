/**
 * Empty/demo JSON for staging login-off when the portal still 401s
 * `/cloud-runtime/api/observability/*` before open-runtime can answer.
 * Kept separate from localWalkthrough to avoid a session ↔ walkthrough import cycle.
 */
export function localObservabilityJson(pathname: string): unknown {
  if (pathname.endsWith('/traffic') || pathname.includes('/traffic?')) {
    return { source: 'staging-local', exchanges: [] };
  }
  if (pathname.endsWith('/usage') || pathname.includes('/usage?')) {
    return { source: 'staging-local', conversations: [] };
  }
  if (pathname.endsWith('/events') || pathname.includes('/events?')) {
    return { source: 'staging-local', events: [] };
  }
  if (pathname.includes('/agent-runs')) {
    return { agents: [], source: 'staging-local' };
  }
  return { ok: true, source: 'staging-local' };
}
