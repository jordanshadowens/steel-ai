# Workflow studio verification for PR #66

Browser checks used headless Chromium against the production build served locally, with mocked `/api/` responses for the sample workflow `test` (USER INPUT → IF/ELSE → Finish).

## Folders

- `before-main/`: `main` at `a1e460a`, before the studio layout.
- `before-pr-99a2cb3/`: this branch at `99a2cb3`, before the follow-up fixes. `short-phone-workflow-settings.png` shows the 320×480 setup panel with the Workflow id field below the visible area.
- `after/`: this branch with the follow-up fixes, including desktop, mobile (390×844), landscape (667×375), and short-phone screenshots, `accessibility.json`, and `performance.json`.

## Flows exercised

- Workflow screen with left navigation for Orchestrate, Access Point, Logs, and Monitoring.
- IF/ELSE node selection, SETTINGS tab, LAST RUN tab, and arrow-key movement between the tabs.
- Test Run from the header: enter inputs, review inputs, start the run, and read status, token use, estimated cost, latency, response, and logs.
- "View result in LAST RUN" with a selected step and with no step selected.
- Empty LAST RUN, failed run, Test Run start failure, LAST RUN load failure, and Logs load failure.
- New workflow setup at 320×480 and 360×500: the Workflow id label and field are visible, and Save remains clickable.
- Start screen on phones from 320×480 to 414×600: AI Assist does not overlap New workflow or Open workflow.
- Evaluation views: Eval monitor, Evaluations, Workflow Runs, Executions, Audit trail, Traffic, Usage, Fleet, Logs, and Metrics, on desktop and mobile.
- Workflow Runner, Data Designer, Settings, landing page, signup, and billing.

## Accessibility

Automated checks covered text contrast, accessible names, image alternatives, target size, horizontal overflow, and keyboard focus indicators on the pages above.

## Performance

`after/performance.json` contains laboratory measurements from headless Chromium. No real-user measurements were available, so these values are not 75th-percentile field data.

## Local end-to-end failures

The creator Playwright suite at `99a2cb3` recorded 11 failures. Six were caused by the studio layout and pass on the current branch:

- edit a workflow in landscape without the inspector covering canvas controls
- find and show a step with the inspector open at 320px, 820px, and 920px
- repair a branch whose saved destination is missing
- preview separates the default path from a failure destination

The other five also fail on `main` at `a1e460a`:

- the workspace header fits a phone and the retired Templates link opens Creator: the development server shows Evaluation and Settings, so the primary navigation has 5 links instead of 3.
- a long account name leaves Sign out accessible on a phone: the email field is visible before the direct sign-in disclosure is opened.
- the Library refreshes when a workflow disappears before opening, restoring from Trash refreshes both workflow lists, and editing a published workflow creates a separate draft version: local mode adds seven published agent workflows to library responses, so the expected empty-list messages do not appear.

"Trash shows loading and retry before showing an empty list" was not among the 11 failures. It failed intermittently in later full runs. When it failed, the library showed "Trash 7" with the seven published agent workflows. It also failed once in three repeated runs at `99a2cb3`. It passed in the latest full run on this branch and in four repeated runs on `main`.
