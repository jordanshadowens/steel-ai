const credentialQuery = /^(?:access[_-]?token|api[_-]?key|auth(?:orization)?|credential|key|oauth[_-]?token|password|secret|signature|token|x-(?:amz|goog)-.+)$/i;
const reference = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+|\[\d+\])*$/;

export function httpConnectionError(value: unknown): string | undefined {
  if (typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value)) return;
  return 'Choose a valid HTTPS connection reference.';
}

// Mirror the Runtime's literal-path syntax. Credentials are configured in Settings.
export function httpLiteralPathError(value: unknown): string | undefined {
  const relative = 'Enter a path on the connected service, such as /health.';
  if (typeof value !== 'string' || !/^\/(?!\/)/.test(value)) return relative;
  if (value.length > 4096) return 'Use a path of 4,096 characters or fewer.';
  if (/[\s\u0000-\u001f\u007f\\#]/u.test(value)) return relative;
  const queryStart = value.indexOf('?');
  const pathname = queryStart === -1 ? value : value.slice(0, queryStart);
  try {
    for (const segment of pathname.split('/')) {
      const decoded = decodeURIComponent(segment);
      if (decoded === '.' || decoded === '..' || !/^[A-Za-z0-9._~!$&'()*+,;=:@-]*$/.test(decoded)) return relative;
    }
  } catch {
    return relative;
  }
  if (queryStart !== -1) {
    const parameters = new URLSearchParams(value.slice(queryStart + 1).replaceAll(';', '&'));
    for (const key of parameters.keys()) {
      if (credentialQuery.test(key)) return 'Set credentials in HTTPS service settings.';
      if (/[\s\u0000-\u001f\u007f%]/u.test(key)) return relative;
    }
  }
}

export function httpReferenceRoot(value: unknown): string | undefined {
  if (typeof value === 'string' && reference.test(value)) return value.split(/[.\[]/, 1)[0];
}

export function httpBoundPathError(source: unknown, visibleRoots: ReadonlySet<string>): string | undefined {
  const root = source && typeof source === 'object' && Object.keys(source).length === 1 && 'from' in source
    ? httpReferenceRoot(source.from) : undefined;
  if (!root || !visibleRoots.has(root)) return 'Choose an input or an earlier step result containing a path.';
}
