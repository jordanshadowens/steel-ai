# Evaluator corrections for PR #66

These files record the corrections requested in the review of `60bfe46`.

## Folders

- `before/`: `1f1069d`, the branch head before these corrections. Screenshots and layout measurements show the landscape and mobile problems from the review.
- `after/`: the corrected branch. Screenshots cover 667×375 landscape, 390×844 and 320×640 mobile, and 1440×900 desktop. It also contains layout measurements, keyboard focus measurements, accessibility checks, performance measurements, layout-shift comparison, and the Playwright result list.
- `evaluations/`: Evaluations view results for four combinations of API response shapes on this branch, `99a2cb3`, and `main` at `a1e460a`.

## Corrections

1. At 667×375 with IF/ELSE selected, the node is at x 83–323 and y 246–309. The canvas controls start at y 323, and the node panel starts at x 339. The controls and the panel cover 0% of the node, and all nine sample points on the node reach the node. Before the correction, the controls covered 26% and the panel covered 61%.
2. At 667×375 with Test Run open, Add step and AI Assist are hidden and overlap the panel by 0 px². Closing Test Run shows both again.
3. At 390×844 and 320×640, the glow around the docked AI Assist button is removed, and the workflow name starts 20 px to the right of the button. Points on the name text reach the name field.
4. Seven Playwright tests cover Test Run, LAST RUN, the empty LAST RUN state, the landscape selected node, keyboard focus in the landscape canvas controls, landscape Test Run overlap, and the mobile workflow name.

The landscape canvas controls with the node panel open sit on one row that scrolls sideways. When keyboard focus moves to a control that is partly outside the row, the row scrolls so the control and its focus outline are fully visible.

## Evaluations

`AgentEvaluations.tsx` reads `history?.skills.map(...)` on line 26 and `currentData?.agents.map(...)` on line 62. If either `/api/skills/observability` or `/api/observability/agent-runs` returns `{}`, the view shows “Couldn’t open this view”. This happens on this branch, at `99a2cb3`, and on `main`. When both responses contain their arrays, `{ "skills": [] }` and `{ "agents": [] }`, the view opens on all three builds. The observability source is identical on this branch and on `main`.
