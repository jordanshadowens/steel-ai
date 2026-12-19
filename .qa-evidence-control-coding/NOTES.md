# Control coding evidence

Task: `run-de07052a` (`task: control coding`)  
Date: 2026-12-19

## User problem

Conversion path is landing-v2 (light) → `/signup` bridge → `/app/#/signup` AccountGate. Frontend control work aligns the bridge; coding must keep AccountGate on the same light industrial plate so Create workspace does not feel like a theme break.

## Solution

Scoped `.account-gate` tokens to landing-v2 control values (`#e6edf5`, `#1f6fbf`, light `color-scheme`), 44px primary CTA, focus-visible, reduced-motion. Tests cover CSS tokens, account-mode BASIC signup framing, and staging walkthrough continue.

## Tests

```text
npm run check -w apps/web
npm test -w apps/web -- src/auth/AccountGate.control.test.tsx src/auth/AccountGate.test.tsx
```
