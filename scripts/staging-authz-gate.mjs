/**
 * Strict unauthenticated JSON authz gate for staging smoke (DEF-06/07/08).
 *
 * A response passes only when:
 * - HTTP status is 401
 * - Content-Type includes application/json
 * - body text JSON.parse succeeds
 * - parsed value is a non-array object with a string `error`
 * - parsed value has NO `transactions` array (key absent or not an array)
 */

/**
 * @typedef {{
 *   status: number,
 *   contentType: string | null | undefined,
 *   bodyText: string,
 * }} AuthzResponseInput
 */

/**
 * @typedef {{
 *   ok: boolean,
 *   status: number,
 *   contentType: string,
 *   isJsonContentType: boolean,
 *   parseOk: boolean,
 *   errorField: string | null,
 *   hasTransactionsArray: boolean,
 *   reasons: string[],
 *   json: object | null,
 * }} AuthzGateResult
 */

/**
 * Evaluate one unauthenticated authz response against the strict 401 JSON gate.
 * @param {AuthzResponseInput} input
 * @returns {AuthzGateResult}
 */
export function evaluateUnauthorizedJsonGate(input) {
  const status = Number(input.status);
  const contentType = String(input.contentType || '');
  const bodyText = String(input.bodyText ?? '');
  const isJsonContentType = contentType.toLowerCase().includes('application/json');
  /** @type {string[]} */
  const reasons = [];

  if (status !== 401) {
    reasons.push(`expected status 401, got ${status}`);
  }
  if (!isJsonContentType) {
    reasons.push('content-type must include application/json');
  }

  let json = null;
  let parseOk = false;
  try {
    json = JSON.parse(bodyText);
    parseOk = true;
  } catch {
    reasons.push('body must JSON.parse successfully');
  }

  let errorField = null;
  let hasTransactionsArray = false;

  if (parseOk) {
    if (json === null || typeof json !== 'object' || Array.isArray(json)) {
      reasons.push('body must be a JSON object (error payload)');
      json = null;
    } else {
      if (typeof json.error === 'string' && json.error.length > 0) {
        errorField = json.error;
      } else {
        reasons.push('body must be an error object with a non-empty string error field');
      }
      hasTransactionsArray = Array.isArray(json.transactions);
      if (hasTransactionsArray) {
        reasons.push('body must not include a transactions array');
      }
    }
  }

  return {
    ok: reasons.length === 0,
    status,
    contentType,
    isJsonContentType,
    parseOk,
    errorField,
    hasTransactionsArray,
    reasons,
    json,
  };
}
