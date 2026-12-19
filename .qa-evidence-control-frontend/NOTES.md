# Control frontend evidence

Task: `control` (`run-87f68652`)  
Date: 2026-12-19

## User problem

Create workspace on the light industrial landing (`landing-v2`) handed operators into a dark navy `/signup` bridge (system fonts, `#0b1220`). That break in visual and brand continuity at the primary conversion step violated consistency and increased drop-off risk before AccountGate.

## Control design decision

This is a **control** condition: no experimental landing redesign. Align the existing signup/billing bridges to the already-approved landing-v2 / AccountGate light tokens so the journey stays coherent.

## Before / after (HTML artifacts)

| File | Notes |
| --- | --- |
| `signup-before.html` | Prior dark navy bridge |
| `signup-after.html` | Light industrial bridge with brand, skip link, status, focus-visible |
| `billing-before.html` | Minimal unstyled billing hop |
| `billing-after.html` | Light plate + status + focus-visible |

Screenshots: Playwright Chromium could not launch in this lab container (`libglib-2.0.so.0` missing). Before/after HTML artifacts above are the visual evidence; reopen them file:// with scripts stripped for review, or capture PNGs after portal publish of `public/signup`.

## Accessibility (lab, not a full audit)

- Signup bridge: skip link, brand landmark home link, `role="status"`, ≥44px primary CTA, `:focus-visible`, `prefers-reduced-motion`
- Color: same steel/slate + `#1f6fbf` accent on light plate as landing-v2; contrast intended for AA on primary text/CTA
- **Do not mark WCAG 2.2 AA as fully passed** without a dedicated audit

## Performance (lab)

- `/signup` remains a static HTML bridge with immediate `location.replace` to `/app/#/signup`
- No SPA boot on the bridge itself; Core Web Vitals **not** measured with RUM
- Field targets remain LCP ≤2.5s / INP ≤200ms / CLS ≤0.1 after portal publish

## Tests run

```text
npm run check -w apps/web
npm run test -w apps/web -- src/landing/landingContent.test.ts
```

AccountGate React tests were attempted but failed in this environment with `React.act is not a function` (tooling/React version interaction; unrelated to bridge HTML). Landing content tests covering signup/billing bridges passed.
