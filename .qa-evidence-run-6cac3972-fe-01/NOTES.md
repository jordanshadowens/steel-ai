# Frontend marketing polish — run-6cac3972-fe-01

Date: 2026-12-19  
Branch: cursor/run-6cac3972-fe-01-marketing-polish  
Scope: Landing + in-app copy/hierarchy on existing launch surfaces only. Auth stays mode=local / login-off. No deploy. No staging login enablement.

## User problem
Operators need production activity and evaluation transactions together (“prove runs”), but landing/in-app copy still read like generic SaaS and under-named the Evaluation surface. Staging Create workspace must not imply private signup.

## Solution
- Keep brand-first hero + approved headline “AI workflows you can author, run, and prove.”
- Tighten supporting/Evaluate/Evaluation feature copy for eval transactions + production activity.
- State staging walkthrough ≠ live production telemetry.
- AccountGate signup path: signup unavailable → shared walkthrough.
- Observability intro + walkthrough note; shell label “Shared walkthrough” on staging.

## Tests (lab)
```text
npm run check -w apps/web
NODE_ENV=test npm run test -w apps/web -- \
  src/landing/landingContent.test.ts \
  src/cloud/Billing.test.tsx \
  src/cloud/Billing.walkthrough.test.tsx \
  src/observability/Observability.test.tsx \
  src/observability/Observability.find.test.tsx \
  src/observability/EvaluationMonitor.test.tsx \
  src/auth/AccountGate.test.tsx
```
Result: typecheck pass; 7 files / 26 tests passed.

## Accessibility (lab, not a full audit)
- Landing: existing skip link, landmarks, ≥44px CTAs, focus-visible, reduced-motion retained.
- Observability: h1 + status note for walkthrough; find form + tab groups unchanged.
- **Do not mark WCAG 2.2 AA as fully passed** without a dedicated audit.

## Performance (lab)
- `/` remains static HTML/CSS/JS (no SPA boot).
- Core Web Vitals not measured with RUM; laboratory only.
- Field targets remain LCP ≤2.5s / INP ≤200ms / CLS ≤0.1 after portal republish.

## Screenshots
Staging portal still serves prior publish until redeploy. Lab verification is source + unit tests. Prior landing captures remain in `.qa-evidence-launch-landing-frontend/` for visual system baseline (light industrial v2).

## Out of scope / not claimed
- Production release recommendation
- Staging login enablement / DATABASE_URL
- Live Stripe / live production telemetry
- Hub URL as execution backend
