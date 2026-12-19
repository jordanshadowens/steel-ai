/**
 * Pure evaluators for the QA 16s long-sync seal boundary (DEF-QA-16S-01).
 *
 * Used by post-deploy smoke (`staging-qa16s-boundary-smoke.mjs`) and unit tests.
 * Live portal product-tester previously hung at local_running/hub past 16s;
 * a healthy open-runtime revision must seal (or 400 fail-fast) under this gate.
 */

/** QA long-sync seal boundary (ms) — mandatory gate from run-5facbb46 / run-b9d94bdb. */
export const QA16S_LONG_SYNC_BOUNDARY_MS = 16_000;

/** Stricter sync ceiling (ms) used by earlier 14s gates. */
export const QA16S_SYNC_BOUNDARY_MS = 14_000;

/** Observed client TimeoutError window (ms). */
export const QA16S_CLIENT_TIMEOUT_MS = 15_000;

/**
 * @typedef {{
 *   ok: boolean,
 *   reasons: string[],
 *   status: number | null,
 *   elapsed_ms: number,
 *   timedOut: boolean,
 *   runStatus: string | null,
 *   currentStep: string | null,
 *   execution: string | null,
 *   under16s: boolean,
 *   under14s: boolean,
 * }} Qa16sSealGateResult
 */

/**
 * Evaluate one POST /api/runs (or /cloud-runtime/api/runs) sample against the
 * 16s long-sync seal boundary.
 *
 * @param {{
 *   status: number | null,
 *   elapsed_ms: number,
 *   timedOut?: boolean,
 *   body?: object | null,
 *   expectHttpStatus?: number,
 * }} args
 * @returns {Qa16sSealGateResult}
 */
export function evaluateQa16sSealGate(args) {
  const expectHttpStatus = args.expectHttpStatus ?? 200;
  const timedOut = Boolean(args.timedOut);
  const status = args.status;
  const elapsed_ms = Number(args.elapsed_ms) || 0;
  const body = args.body && typeof args.body === 'object' ? args.body : null;
  const run = body?.run && typeof body.run === 'object' ? body.run : null;
  const runStatus = run?.status != null
    ? String(run.status)
    : body?.status != null
      ? String(body.status)
      : null;
  const currentStep = run?.current_step != null ? String(run.current_step) : null;
  const execution = body?.outputs?.execution != null
    ? String(body.outputs.execution)
    : run?.outputs?.execution != null
      ? String(run.outputs.execution)
      : body?.execution != null
        ? String(body.execution)
        : null;

  /** @type {string[]} */
  const reasons = [];
  const under16s = !timedOut && elapsed_ms < QA16S_LONG_SYNC_BOUNDARY_MS;
  const under14s = !timedOut && elapsed_ms < QA16S_SYNC_BOUNDARY_MS;

  if (timedOut) {
    reasons.push(`timed out before response (elapsed ${elapsed_ms}ms)`);
  }
  if (status !== expectHttpStatus) {
    reasons.push(`expected HTTP ${expectHttpStatus}, got ${status}`);
  }
  if (!under16s) {
    reasons.push(`exceeded ${QA16S_LONG_SYNC_BOUNDARY_MS}ms long-sync boundary (${elapsed_ms}ms)`);
  }

  if (expectHttpStatus === 200) {
    if (runStatus !== 'sealed') {
      reasons.push(`expected status=sealed, got ${runStatus}`);
    }
    if (currentStep === 'hub') {
      reasons.push('current_step=hub (hub hang regression)');
    }
    if (runStatus === 'local_running') {
      reasons.push('status=local_running (hub hang regression)');
    }
    if (execution !== 'staging-local') {
      reasons.push(`expected execution=staging-local, got ${execution}`);
    }
  }

  if (expectHttpStatus === 400) {
    const errorText = body?.error != null ? String(body.error) : '';
    if (!/missing required input/i.test(errorText)) {
      reasons.push('expected Missing required input error body');
    }
  }

  return {
    ok: reasons.length === 0,
    reasons,
    status,
    elapsed_ms,
    timedOut,
    runStatus,
    currentStep,
    execution,
    under16s,
    under14s,
  };
}

/**
 * Build the default post-deploy smoke cases for DEF-QA-16S-01.
 * Includes product-tester (primary hang), infra-agent, project-manager control,
 * and missing-scope fail-fast.
 *
 * @param {string} [buildRef]
 */
export function defaultQa16sSmokeCases(buildRef = 'run-fd6cbfb1') {
  return [
    {
      id: 'TC-16S-PT',
      workflow_id: 'product-tester',
      inputs: {
        scope: 'run-5facbb46 long sync 16s boundary infra smoke',
        build_ref: buildRef,
      },
      expectHttpStatus: 200,
    },
    {
      id: 'TC-16S-INFRA',
      workflow_id: 'infra-agent',
      inputs: {
        task: 'Confirm staging open-runtime 16s seal path without login',
        environment: 'staging',
      },
      expectHttpStatus: 200,
    },
    {
      id: 'TC-16S-PM',
      workflow_id: 'project-manager',
      inputs: { goal: 'Coordinate 16s boundary infra smoke' },
      expectHttpStatus: 200,
    },
    {
      id: 'TC-16S-MISSING',
      workflow_id: 'product-tester',
      inputs: {},
      expectHttpStatus: 400,
    },
  ];
}
