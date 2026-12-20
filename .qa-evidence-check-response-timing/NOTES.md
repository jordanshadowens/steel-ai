# Check response timing

Task: `run-67181c0a`  
Date: 2026-12-20

## User problem

Runner run details showed outputs and log events, but did not show how long the response took or how long each step and provider response took. The existing step-timing calculation and timing styles were not rendered. In the evaluation monitor, the response text sat below the transaction table, away from the timing values shown higher on the page.

## Change

- Added a collapsible **Response timing** panel to Runner logs and to the Observability workflow-run detail.
- The panel shows recorded response time when the run includes it, elapsed time from the run timestamps, step durations, and recorded provider and tool response durations.
- Missing timing is labeled as not recorded.
- The evaluation monitor shows first-answer time and total time directly above the response text.

## Screenshots

Screenshots use local production builds and synthetic API responses.

| File | Notes |
| --- | --- |
| `before-runner-desktop.png` | Runner run details before the change |
| `after-runner-desktop.png` | Runner run details with Response timing |
| `before-runner-mobile.png` | Mobile Runner before the change |
| `after-runner-mobile.png` | Mobile Runner with Response timing |
| `after-runner-panel-mobile.png` | Mobile timing panel |
| `after-runner-panel-desktop.png` | Desktop timing panel |
| `after-runner-collapsed.png` | Collapsed panel, with keyboard focus visible |
| `before-observability-run-desktop.png` | Observability workflow run before the change |
| `after-observability-run-desktop.png` | Observability workflow run with Response timing |
| `after-obs-panel.png` | Observability timing panel |
| `before-eval-desktop.png`, `before-eval-mobile.png` | Evaluation monitor viewport before the change. The response section is below this viewport. |
| `after-eval-desktop.png`, `after-eval-mobile.png` | Evaluation monitor viewport after the change. The response section is below this viewport. |
| `before-eval-response-desktop.png`, `before-eval-response-mobile.png` | Prompt and response section before the change |
| `after-eval-response-desktop.png`, `after-eval-response-mobile.png` | Prompt and response section with response timing above the response text |

## Accessibility checks (laboratory)

- The disclosure is a button with `aria-expanded` and `aria-controls`.
- Keyboard check: focus reached the button; Enter collapsed it (`aria-expanded=false`); Space expanded it (`aria-expanded=true`).
- Toggle height measured at 44 px.
- Status is written as text beside each duration, so state does not depend on bar color.
- Timing bars are hidden from assistive technology because the duration and state are text.
- Contrast against the panel background `#162236`:
  - primary text `#f4f7fc`: 14.86:1
  - secondary text `#b5c3d7`: 8.93:1
  - labels `#d4e7fa`: 12.62:1
  - headings `#9ad7fc`: 10.26:1
- Desktop width 1440 and mobile width 390 had no horizontal page overflow.
- This is not a full WCAG 2.2 AA audit.

## Performance (laboratory)

Production preview, local machine, synthetic data. These are laboratory measurements, not real-user 75th-percentile data.

| Page | LCP | CLS |
| --- | --- | --- |
| Runner detail, desktop | 840 ms | 0.0002 |
| Runner detail, mobile | 968 ms | 0.00002 |
| Observability workflow run, desktop | 580 ms | 0.052 |

INP was not measured. No real-user Core Web Vitals data was available.

## Tests

```text
npm run check -w apps/web
npm run build -w apps/web
NODE_ENV=test npm test
```

Typecheck and production build passed. Full test suite passed: root node tests 10/10, web Vitest 52 files and 198 tests, connector tests 34/34.

## Limitations

- Elapsed time uses run creation and last-update timestamps, so it can include approval waits. The label says what the value measures.
- Step bars depend on recorded step events. Provider and tool rows depend on recorded `duration_ms`.
- Screenshots and performance figures use mocked local data.
- Staging login and deployment were not changed.
