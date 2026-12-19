# Control frontend evidence

Task: `control frontend` (`run-e6e19f51`)  
Date: 2026-12-19

## User problem

Create workspace on the light industrial landing (`landing-v2`) handed operators into a dark navy `/signup` bridge (system fonts, `#0b1220`). That break in visual and brand continuity at the primary conversion step violated consistency and increased drop-off risk before AccountGate.

## Control design decision

This is a **control** condition: no experimental landing redesign. Align the existing signup/billing bridges to the already-approved landing-v2 / AccountGate light tokens so the journey stays coherent. (Main still had the navy hop; prior control PR #32 was open/unmerged.)

## Before / after (HTML artifacts)

| File | Notes |
| --- | --- |
| `signup-before.html` | Prior dark navy bridge (main) |
| `signup-after.html` | Light industrial bridge with brand, skip link, status, focus-visible |
| `billing-before.html` | Minimal unstyled billing hop |
| `billing-after.html` | Light plate + status + Source Sans 3 + focus-visible |

Lab Chromium screenshots blocked (`libglib-2.0.so.0` missing). Reopen HTML file:// with scripts stripped for visual review.

## Accessibility (lab, not a full audit)

- Signup bridge: skip link, brand landmark home link, `role="status"`, ≥44px primary CTA, `:focus-visible`, `prefers-reduced-motion`
- Color: same steel/slate + `#1f6fbf` accent on light plate as landing-v2; contrast intended for AA on primary text/CTA
- **Do not mark WCAG 2.2 AA as fully passed** without a dedicated audit

## Performance (lab)

- `/signup` remains a static HTML bridge with immediate `location.replace` to `/app/#/signup`
- Core Web Vitals **not** measured with RUM
- Field targets remain LCP ≤2.5s / INP ≤200ms / CLS ≤0.1 after portal publish

## Tests run

```text
npm run check -w apps/web
npm run test -w apps/web -- src/landing/landingContent.test.ts
```
