export const managedSqlIdentifier = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

export function managedSqlColumnsError(columns: unknown): string | undefined {
  if (!Array.isArray(columns) || columns.length < 1 || columns.length > 24 ||
      columns.some(name => typeof name !== 'string' || !managedSqlIdentifier.test(name))) {
    return 'Enter 1 to 24 column names using letters, numbers, or underscores.';
  }
  if (new Set(columns.map(name => name.toLowerCase())).size !== columns.length) {
    return 'List each column once.';
  }
}

export function managedSqlLookupError(config: Record<string, unknown>): string | undefined {
  const raw = config.managed_sql;
  if (Object.keys(config).length !== 1 || typeof raw !== 'object' || !raw || Array.isArray(raw)) {
    return 'Select one workspace SQL source.';
  }
  const lookup = raw as Record<string, unknown>;
  if (Object.keys(lookup).some(key => !['table', 'limit', 'columns'].includes(key))) {
    return 'Use only a table, optional columns, and a row limit.';
  }
  if (typeof lookup.table !== 'string' || !managedSqlIdentifier.test(lookup.table)) {
    return 'Enter a workspace SQL table name.';
  }
  if (typeof lookup.limit !== 'number' || !Number.isInteger(lookup.limit) || lookup.limit < 1 || lookup.limit > 50) {
    return 'Choose a row limit from 1 to 50.';
  }
  if (Object.hasOwn(lookup, 'columns')) return managedSqlColumnsError(lookup.columns);
}
