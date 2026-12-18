# Launch landing frontend evidence

Task: `launch-landing-frontend-impl`  
Date: 2026-12-18

## Screenshots (lab)

| File | Notes |
| --- | --- |
| `landing-desktop.png` | Full landing at `/` (1440×900), localhost walkthrough host |
| `landing-mobile.png` | Full landing stacked layout (390×844) with sticky Create CTA |
| `observability-eval-default.png` | Local `/app/#/observability` without runtime config shows AccountGate error — expected offline; Eval-default change is covered by unit tests |

## Accessibility (lab, not a full audit)

- Landing: skip link, landmarks, ≥44px CTAs, focus-visible styles, `prefers-reduced-motion`
- Color: steel/slate + signal cyan on deep navy; contrast intended for AA on primary text/CTAs
- **Do not mark WCAG 2.2 AA as fully passed** without a dedicated audit

## Performance (lab)

- `/` is static HTML/CSS/JS (no SPA boot)
- Core Web Vitals **not** measured with RUM; laboratory only
- Target LCP ≤2.5s / INP ≤200ms / CLS ≤0.1 remain field targets after portal publish

## Tests run

```text
npm run check -w apps/web
npm run test -w apps/web -- src/landing/landingContent.test.ts src/cloud/Billing.test.tsx src/observability/Observability.test.tsx src/observability/EvaluationMonitor.test.tsx src/auth/AccountGate.test.tsx
```

Pre-existing flake: `UsageMeter.test.tsx` can fail when local Observability middleware returns empty usage (unrelated to this change).
