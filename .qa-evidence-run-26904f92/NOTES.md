# Frontend UX — QA 14s boundary #2 (run-26904f92)

Date: 2026-12-19  
Branch: cursor/run-26904f92-runner-14s-boundary-ux

## User problem
When staging agent runs hang on hub (DEF-STG-01), operators see opaque TimeoutError (~15s) or 504 (~30s) with no actionable Runner status. System status is invisible past the 14s sync seal boundary.

## Solution
- Fail closed: `createRun` aborts at CLIENT_SYNC_BOUNDARY_MS (14s).
- Map timeout/504/abort to operator-readable copy (seal locally; no hub wait).
- RunMonitor warns on `local_running` + `current_step=hub` and when past 14s.
- Staging walkthrough note on Runner when mode=local.

## Accessibility (lab)
- Timeout / hub warnings use `role="alert"` or `role="status"`.
- Existing Runner keyboard/landmarks unchanged.
- Not a full WCAG 2.2 AA audit pass.

## Performance (lab)
- Client abort at 14s avoids waiting for ~15s TimeoutError / ~30s 504 (INP-adjacent: shorter blocked UI on Start).
- No field CWV/RUM this run.

## Out of scope
- Does not redeploy open-runtime (infra). Does not enable staging login. No production release recommendation.
