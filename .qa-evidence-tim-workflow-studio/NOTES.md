# Workflow studio verification for PR #66

Browser checks used headless Chromium against the production build served locally, with mocked `/api/` responses for the sample workflow `test` (USER INPUT → IF/ELSE → Finish).

## Folders

- `before-main/`: `main` at `a1e460a`, before the studio layout.
- `before-pr-99a2cb3/`: this branch at `99a2cb3`, before the follow-up fixes.
- `after/`: this branch with the follow-up fixes, including desktop, mobile (390×844), and landscape (667×375) screenshots, `accessibility.json`, and `performance.json`.

## Flows exercised

- Workflow screen with left navigation for Orchestrate, Access Point, Logs, and Monitoring.
- IF/ELSE node selection, SETTINGS tab, LAST RUN tab, and arrow-key movement between the tabs.
- Test Run from the header: enter inputs, review inputs, start the run, and read status, token use, estimated cost, latency, response, and logs.
- "View result in LAST RUN" with a selected step and with no step selected.
- Empty LAST RUN, failed run, Test Run start failure, LAST RUN load failure, and Logs load failure.
- Evaluation views: Eval monitor, Evaluations, Workflow Runs, Executions, Audit trail, Traffic, Usage, Fleet, Logs, and Metrics, on desktop and mobile.
- Workflow Runner, Data Designer, Settings, landing page, signup, and billing.

## Accessibility

Automated checks covered text contrast, accessible names, image alternatives, target size, horizontal overflow, and keyboard focus indicators on the pages above.

## Performance

`after/performance.json` contains laboratory measurements from headless Chromium. No real-user measurements were available, so these values are not 75th-percentile field data.
