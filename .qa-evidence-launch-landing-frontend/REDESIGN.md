# Landing redesign — obviously different first viewport

Task: `landing-does-not-look-new-frontend`  
Date: 2026-12-18  
PR: https://github.com/jordanshadowens/steel-ai/pull/23

## Before vs after

| | Before (navy SaaS hero) | After (light industrial) |
|---|---|---|
| First viewport | Dark navy full-bleed slab; text left + inset product card right | Light steel plate with **oversized brand**, then a **full-bleed product plane** under the copy |
| Body bg | `#0b1220` navy gradient | `#e6edf5` cool steel wash |
| Nav | Dark translucent bar | Light translucent bar |
| Features | Dark card grid | Light underline rows |
| Fonts | Space Grotesk + DM Sans | Archivo + Source Sans 3 |

Screenshots:
- Before: `landing-desktop.png` (prior navy capture retained)
- After: `landing-v2-desktop.png`, `landing-v2-mobile.png`

## Deploy notes

- Staging portal root must republish `public/index.html`, `landing.css`, `landing.js` (and/or bake `CREATOR_REF` that includes this commit).
- `https://steelai.dev/` is served outside this public client repo (typically `steel-ai-core` / website publishing). Updating steelai.dev requires that host’s deploy of the same landing assets — this PR only ships them in `steel-ai` `apps/web`.
- Staging login stays off; CTA script unchanged (`primary: /signup`, walkthrough sign-in → `/app/`).

Not a production release recommendation.
