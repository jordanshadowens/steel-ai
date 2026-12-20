import { useEffect, useState } from 'react';

export type Route = 'creator' | 'runner' | 'designer' | 'observability' | 'settings' | 'learn' | 'models';

// History routing in production (/ → Creator). Before the route cutover the
// bundle is served from /app/, where pathname routing cannot work, so the
// hash carries the destination instead. Both shapes parse here.
export function parseRoute(): Route {
  const { pathname, hash } = window.location;
  if (pathname.startsWith('/app')) {
    const hashPath = hash.split('?')[0];
    if (hashPath === '#/learn') return 'learn';
    if (hashPath === '#/models') return 'models';
    // Billing/settings entry must work even when VITE_STEEL_CLOUD is unset.
    if (['#/billing', '#/settings', '#/usage', '#/pricing'].includes(hashPath)) return 'settings';
    if (hashPath === '#/signup' || hashPath === '#/signin') return 'creator';
    if (import.meta.env.VITE_STEEL_CLOUD === '1' && ['#/connections', '#/api-keys'].includes(hashPath)) return 'settings';
    if (hash.startsWith('#/runner')) {
      return 'runner';
    }
    if (hash.startsWith('#/observability')) return 'observability';
    if (hash.startsWith('#/designer')) {
      return 'designer';
    }
    return 'creator';
  }
  if (pathname === '/learn') return 'learn';
  if (pathname === '/models') return 'models';
  if (pathname === '/pricing' || pathname === '/usage') return 'settings';
  if (pathname === '/billing' || pathname === '/signup' || pathname === '/signin') {
    return pathname === '/billing' ? 'settings' : 'creator';
  }
  // /settings is always Settings (billing deep links); other cloud aliases stay cloud-gated.
  if (pathname === '/settings') return 'settings';
  if (import.meta.env.VITE_STEEL_CLOUD === '1' && ['/connections', '/api-keys'].includes(pathname)) return 'settings';
  if (pathname === '/observability') return 'observability';
  if (pathname === '/runner' || pathname.startsWith('/runner/')) {
    return 'runner';
  }
  if (pathname === '/designer' || pathname.startsWith('/designer/')) {
    return 'designer';
  }
  return 'creator';
}

export function routeSearch(): URLSearchParams {
  const {pathname, hash, search} = window.location;
  return new URLSearchParams(pathname.startsWith('/app') ? hash.split('?')[1] ?? search : search);
}

export function routeHref(route: Route, query?: URLSearchParams): string {
  const path = route === 'creator' ? '/' : `/${route}`;
  const suffix = query?.size ? `?${query}` : '';
  return (window.location.pathname.startsWith('/app') ? '#' : '') + path + suffix;
}

export function navigate(route: Route, query?: URLSearchParams): void {
  const href = routeHref(route, query);
  if (window.location.pathname.startsWith('/app')) {
    window.location.hash = href;
    window.dispatchEvent(new PopStateEvent('popstate'));
    return;
  }
  window.history.pushState(null, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parseRoute);
  useEffect(() => {
    const onChange = () => {
      const { pathname, hash } = window.location;
      const path = pathname.startsWith('/app') ? hash.slice(1) : pathname;
      if (path === '/templates' || path.startsWith('/templates/')) {
        window.history.replaceState(window.history.state, '', routeHref('creator'));
      }
      // Normalize launch aliases onto Settings billing without expanding marketing scope.
      if (pathname.startsWith('/app') && ['#/billing', '#/usage', '#/pricing'].includes(hash.split('?')[0])) {
        const params = routeSearch();
        params.set('section', 'billing');
        window.history.replaceState(
          window.history.state,
          '',
          routeHref('settings', params),
        );
      } else if (
        !pathname.startsWith('/app') &&
        (pathname === '/billing' || pathname === '/signup' || pathname === '/signin')
      ) {
        const target =
          pathname === '/billing'
            ? routeHref('settings', new URLSearchParams({ section: 'billing' }))
            : routeHref('creator');
        window.history.replaceState(window.history.state, '', target);
      }
      setRoute(parseRoute());
    };
    onChange();
    window.addEventListener('popstate', onChange);
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('popstate', onChange);
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return route;
}
