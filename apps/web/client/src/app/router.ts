import { useEffect, useState } from 'react';

export type Route = 'creator' | 'runner' | 'designer' | 'observability' | 'settings' | 'pricing' | 'usage' | 'tutorial' | 'signin' | 'monitoring';

function cloudRoute(path: string): Route | undefined {
  if (import.meta.env.VITE_STEEL_CLOUD !== '1') return;
  switch (path) {
    case '/settings':
    case '/connections':
    case '/api-keys':
      return 'settings';
    case '/pricing': return 'pricing';
    case '/usage': return 'usage';
    case '/tutorial': return 'tutorial';
    case '/signin': return 'signin';
    case '/monitoring': return 'monitoring';
  }
}

// History routing in production (/ → Creator). Before the route cutover the
// bundle is served from /app/, where pathname routing cannot work, so the
// hash carries the destination instead. Both shapes parse here.
export function parseRoute(): Route {
  const { pathname, hash } = window.location;
  const path = pathname.startsWith('/app') ? hash.slice(1).split('?')[0] : pathname;
  const destination = cloudRoute(path);
  if (destination) return destination;
  if (path === '/observability') return 'observability';
  if (path === '/runner' || path.startsWith('/runner/')) {
    return 'runner';
  }
  if (path === '/designer' || path.startsWith('/designer/')) {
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
