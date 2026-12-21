# Steel AI homepage release review

The [learning-focused follow-up review](learning-revision.md) records the latest feedback and deployment. The screenshots and scores below document the original homepage redesign.

This review covers the public homepage on top of `release/tim-production-review` (`fa37809`). The objective is to help Tim, an independent developer and IT consultant beginning to deliver AI agents for clients, understand the platform and start a free workspace. The homepage implementation is `b47e14d`.

- [Shared staging walkthrough](https://steel-portal-staging-yl3vqnwyta-uc.a.run.app/)
- [Account-enabled staging](https://steel-web-staging-yl3vqnwyta-uc.a.run.app/)

## Buyer persona and conversion changes

| Tim's need | Original homepage | Revised homepage |
| --- | --- | --- |
| Understand the product quickly | The headline emphasized learning and practice. The illustration conveyed a practice task. | The headline promises reliable client delivery. The supporting copy describes building, testing, troubleshooting and estimating inference costs. A screenshot from the Creator anchors the product preview. |
| Try before paying | Free signup was available, with limited navigation to supporting information. | Start free is visible in the header. The hero explains the free workspace, no credit card requirement and the need for a model API key. The walkthrough CTA opens the account staging signup form. |
| Avoid complicated setup | The practice project was the main entry. | The five-step developer path links to provider setup, the starter, learning, Runner, Observability and the published-workflow SDK documentation. |
| Deliver a solution for a real client | The landing page primarily presented a learning exercise. | Support ticket triage is tied to the included client-intake starter. Lead qualification and document processing are practical project ideas that link to Creator. |
| Troubleshoot failures | The product's execution evidence was difficult to infer from the illustration. | Native controls switch between an illustrative completed run and a recorded-error example. Input, output/error, status, token usage, latency and estimated cost are visible. |
| Quote and compare project costs | Pricing and model tools were available farther down the page. | Cost planning explains the model calculator, hosted Llama and self-hosted inference. Plan cards tie verified limits to practical workspace use, with separate provider inference charges and acquisition CTAs. |
| Trust the developer platform | Public source and documentation were less prominent. | GitHub, quickstart, Shadow Runtime and actual SDK usage are visible. Claims about capabilities and plan entitlements are tied to the release's implementation. |

The product preview uses the actual Creator graph rendered locally with a synthetic client-intake workflow. The example result and telemetry are explicitly labeled illustrative, and demo interaction generates no inference requests. The successful cost is a reproducible estimate from the checked-in model catalog using `(1000 × $0.75 + 250 × $4.50) / 1,000,000 = $0.001875`, displayed as `$0.0019`.

## Screenshots

Before screenshots are from the serving staging revision before this change. After screenshots are from the normal shared staging URL after promotion. The signup screenshot uses an empty account form. All preview data is synthetic.

| Desktop before | Desktop after |
| --- | --- |
| ![Original desktop first screen](before-desktop-viewport.png) | ![Redesigned desktop first screen](after-desktop-viewport.png) |

| Mobile before | Mobile after |
| --- | --- |
| ![Original mobile first screen](before-mobile-viewport.png) | ![Redesigned mobile first screen](after-mobile-viewport.png) |

| Viewport | Before, full page | After, full page |
| --- | --- | --- |
| 1440 × 900 desktop | [Original](before-desktop.jpg) | [Redesigned](after-desktop.jpg) |
| 768 × 1024 tablet | [Original](before-tablet.jpg) | [Redesigned](after-tablet.jpg) |
| 390 × 844 mobile | [Original](before-mobile.jpg) | [Redesigned](after-mobile.jpg) |

Additional evidence includes the [failed run demonstration](after-failed-demo.png) and the [account signup entry](signup-entry.png).

## Evaluation

Scores are an engineering and persona-based review of the implemented homepage. No conversion rate or prospective customer response was measured. The weighted target is 9.00 out of 10.

| Category | Weight | Before | After | Evidence for the scores |
| --- | ---: | ---: | ---: | --- |
| Visual design | 15% | 7.2 | 9.2 | The baseline desktop hero was approximately 840 px high with a 339 px headline. The revised hero is 731 px with a 245 px headline, and the primary action ends at 667 px versus 802 px previously. The after screenshots show consistent alignment and spacing across widths. |
| Brand consistency | 10% | 9.0 | 9.5 | Both versions retain the Steel mark, forest green, cream and editorial type. The revised layout adds the actual Steel workflow graph and uses the same palette throughout the page. |
| Product clarity | 15% | 6.2 | 9.4 | The old practice-oriented headline and preview gave less context for client delivery. The revised headline, product description, input/output, execution status, metrics and developer path explain the tool through an actual workflow. |
| Buyer persona alignment | 20% | 6.8 | 9.4 | The original learning emphasis supported beginners. The revised examples, setup links, failure diagnosis, cost calculator and SDK integration address Tim's client delivery tasks and purchasing criteria directly. |
| Signup experience | 15% | 5.8 | 8.8 | The old walkthrough's signup stayed on its login-off host. The new CTA reaches the account signup form, explains the free plan and validates malformed email locally. The complete email-link registration and account approval flow still require end-to-end verification. |
| Competitive differentiation | 10% | 6.5 | 9.0 | The new page combines the Steel brand, actual workflow canvas, Shadow Runtime, documented SDK, provider choice and project cost planning. The product evidence replaces the previous generic practice illustration. |
| Accessibility | 5% | 8.7 | 9.2 | The baseline also had zero axe findings in four measured views. The revised page has zero axe A/AA findings in both demo states at five widths, verified keyboard skip navigation and primary controls at least 24 px. Manual screen reader testing remains outstanding. |
| Functional correctness | 10% | 7.0 | 9.2 | The old page had fewer destinations and the walkthrough signup routing issue. All 19 distinct revised destinations were checked on both serving hosts, including the real starter launch, account gate and GitHub docs. The demo switches state without model calls. |
| **Weighted total** | **100%** | **6.93** | **9.22** | **Homepage target met.** |

The mobile primary action remains visible on the opening screen at 390 × 844 and 320 × 640. The expanded navigation and product context use more vertical space on mobile, with the graph and demo following the introductory copy.

## Improvement cycles

1. Replaced the practice-led messaging and illustration with a client-delivery hero, product preview, developer path, use cases, cost planning and acquisition CTAs. Captured desktop, tablet and mobile layouts.
2. Examined the responsive screenshots and tightened mobile navigation, headline wrapping and action spacing. Made the bring-your-own-model requirement explicit. Repeated the reflow, demo and accessibility tests.
3. Completed HTML validation, static asset synchronization and cache versioning. Verified the tagged staging revisions before routing traffic, then repeated browser checks on both normal staging URLs. The smoke test isolates workspace visits so the unsaved starter draft cannot affect checks of other destinations.

## Test and release evidence

| Check | Result |
| --- | --- |
| Node / dependency install | Node 24, `npm ci --ignore-scripts` passed. No new application dependencies. |
| Type check | `npm run check` passed. |
| Automated suite | `npm test` passed, 265 tests across the root (20), web UI (205) and connector (40) suites. |
| Build | `npm run build` passed, including the generated public homepage assets. |
| Markup and JavaScript | HTML validation passed on source and public output. `node --check` and `git diff --check` passed. The repository has no standalone lint script. |
| Dependency audit | `npm audit` returned zero vulnerabilities. |
| Browser layout | Firefox at 1440 × 900, 1024 × 768, 768 × 1024, 390 × 844 and 320 × 640. No horizontal overflow, primary CTA within the first screen and no undersized primary controls. |
| Accessibility | Axe WCAG A/AA checks returned zero findings for both demo states at every width on both normal staging hosts. Keyboard skip link passed. |
| Demo | Both states toggle correctly. No runtime inference requests or page errors. |
| Live destinations | 19 distinct links on each normal staging host. Checked the real primary signup and sign-in clicks, invalid email validation, all in-page anchors, GitHub documents, deep links, starter launch and expected account-gated screens. |
| Scope preservation | Both candidates served content matching the built static homepage assets. The existing `/app/`, `/signup` and `/billing` entrypoint files matched their respective prior staging revisions byte for byte. Runtime access modes were preserved. |

Review the browser reports for [baseline axe](baseline-accessibility.json), [shared staging](shared-homepage-smoke.json), [account staging](account-homepage-smoke.json) and [staging static verification](tag-static-verification.json).

To repeat browser verification from the repository root, install project dependencies and Playwright Firefox, optionally set `STEEL_AXE_SCRIPT` to an accessible local `axe-core` script, and run:

```sh
node apps/web/scripts/homepage-smoke.mjs https://steel-portal-staging-yl3vqnwyta-uc.a.run.app ./homepage-evidence --live
```

The homepage-only Cloud Build overlay (`b6b8659d-331f-45a1-b1d8-60d5cfdcf0f8`) was built on the exact serving staging images. Staging traffic was promoted to `steel-portal-staging-00034-jak` and `steel-web-staging-00019-doy`. The prior tagged revisions are available for rollback.

## Remaining validation and release gates

- The public demo is illustrative. The cost estimate follows the checked-in model reference and should be refreshed when model rates change. Live inference was outside this homepage review.
- Signup entry and form validation were exercised. Email delivery, account approval, session restoration and paid checkout require the existing account and billing release gates to be resolved. No accounts were created in this review.
- The account homepage intentionally routes into the current authenticated application. This review covers the homepage and navigation into existing screens. The signed-in application release and runtime recovery have their own verification and deployment gates.
- The automated accessibility result is evidence of the checked rules. Test with assistive technologies and prospective customers before claiming accessibility conformance or improved conversion.

Recommended sequence is to review the normal staging homepage and its screenshots, review this PR against `release/tim-production-review`, complete the existing account/runtime and billing gates, and separately authorize the final production release. No production traffic or billing configuration was changed in this round.

## Design references

The review used usability and content design principles for clear navigation, visible status, error recovery and task-oriented copy. Keyboard focus, reflow and accessible controls were evaluated against WCAG criteria. [Nielsen Norman Group usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/), [WCAG guidance](https://www.w3.org/WAI/standards-guidelines/wcag/), [GOV.UK content design](https://www.gov.uk/guidance/content-design).

Developer-facing product explanation, documentation access and onboarding were reviewed using public examples from [Stripe documentation](https://stripe.com/docs), [Linear](https://linear.app/) and [Vercel](https://vercel.com/).
