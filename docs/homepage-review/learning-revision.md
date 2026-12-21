# Learning-focused homepage follow-up

The follow-up changes in `eae32a9` address Jordan's six requested updates to the public homepage.

| Feedback | Implemented change |
| --- | --- |
| New headline and supporting copy | The hero uses the exact requested learning-focused headline and supporting sentence, including the free starting point and delivery to clients. |
| Remove the free-workspace note | The repeated note below the hero actions is removed. Workspace costs and provider costs remain explained in the pricing section. |
| Replace the client-intake preview | A large illustrated support chat workflow shows a fictional customer question, model step and response. The support chat guide contains the actual configured Creator canvas and an interactive illustrative test run with success, errors, tokens, estimated cost and latency. |
| Simplify source and quickstart links | The two named links are underlined text with comfortable horizontal spacing. Their decorative arrows and separator are gone. |
| Link practical projects to blogs | Three illustrated cards link to complete [support chat](https://steel-portal-staging-yl3vqnwyta-uc.a.run.app/blog/support-chat.html), [lead qualification](https://steel-portal-staging-yl3vqnwyta-uc.a.run.app/blog/lead-qualification.html) and [document processing](https://steel-portal-staging-yl3vqnwyta-uc.a.run.app/blog/document-processing.html) guides. Each includes a sample input, expected behavior and instructions to build and test in Steel. |
| Remove the decorative arrows | Homepage and blog navigation use descriptive link labels. Thin connector lines in the new illustration communicate workflow order. |

The three blog illustrations are original generated artwork optimized to WebP. All project examples use fictional data. The support image is a diagram of the workflow's real step types, with a separate screenshot of the actual Creator on the article. The sample execution metrics are illustrative. The guide explains the need to connect a model, verify outputs and use a published workflow ID before integration.

## Current staging screenshots

| Previous homepage | Learning-focused homepage |
| --- | --- |
| ![Previous desktop homepage](after-desktop-viewport.png) | ![Updated desktop homepage](learning-desktop.png) |
| ![Previous mobile homepage](after-mobile-viewport.png) | ![Updated mobile homepage](learning-mobile.png) |

![Illustrated project guide cards](learning-blog-index.png)

[Full desktop homepage](learning-full-desktop.jpg) · [Support chat guide](learning-support-guide.jpg)

## Evaluation

The revised heuristic evaluation uses the same rubric weights as the original review. It reflects the user's explicit direction to prioritize learning and practical project resources. A conversion rate and customer response have yet to be measured.

| Category | Weight | Score | Evidence |
| --- | ---: | ---: | --- |
| Visual design | 15% | 9.3 | A readable three-step workflow image replaces the dense initial run panel. The hero has balanced line breaks and simple text links. Cohesive illustrations make the blog cards scannable. |
| Brand consistency | 10% | 9.5 | The existing forest-and-cream colors, Steel mark and editorial type remain recognizable throughout the homepage and articles. |
| Product clarity | 15% | 9.4 | The exact new hero copy covers learning, testing, troubleshooting, costs and client delivery. The illustrated workflow and actual Creator screenshot demonstrate the path from an input to a result. |
| Buyer persona alignment | 20% | 9.6 | The free starting point and three practical project guides give Tim realistic first-agent tasks. The guide instructions cover model setup, testing, diagnosis, costs and integration. |
| Signup experience | 15% | 8.8 | The account entry and form validation are functional. Email delivery and the full account verification flow require their existing release gates. |
| Competitive differentiation | 10% | 9.1 | Steel's specific workflow types, Shadow Runtime, SDK and inference pricing appear with original product examples and illustrations. |
| Accessibility | 5% | 9.2 | The workflow picture has a descriptive equivalent, while the guide includes text-based steps. Responsive navigation and keyboard focus work at five screen widths. Automated axe results cover the homepage and all articles. Manual assistive technology verification remains outstanding. |
| Functional correctness | 10% | 9.3 | The blog cards open real pages, their assets load, related guides and return navigation work, and the support guide's demonstration switches outcomes. Links into the existing workspace and account gates are checked separately below. |
| **Weighted score** | **100%** | **9.30** | **Homepage target met.** |

## Verification

The public source changes are limited to homepage and blog assets, their publication in the Vite build, and the existing homepage tests and smoke script. Local checks passed for Node type checking, the full 265-test public suite, build, HTML validation and eight focused landing page tests. The imagery, cards and articles passed layout, keyboard, accessibility and navigation checks. The exact homepage and blog assets are included in the public release manifest.

Cloud Build `2130c496-e3ff-4373-b2dd-5addc7b3cff9` succeeded using the previous serving staging images as its bases. The tagged revisions were verified against the built public files. All 11 homepage and blog assets matched, and the existing `/app/`, `/signup` and `/billing` entrypoint files matched the prior staging revisions byte for byte. Staging traffic now serves `steel-portal-staging-00036-neg` and `steel-web-staging-00021-pim`.

Both normal staging hosts passed 25 distinct link checks and five screen widths (1440, 1024, 768, 390 and 320 px). Every size passed automated axe A/AA scans of the homepage, successful and failed support guide demo, lead qualification guide and document processing guide. This gives 50 final staging scans with zero automated findings across both services. The [shared staging browser report](learning-shared-smoke.json), [account staging browser report](learning-account-smoke.json) and [static deployment verification](learning-static-verification.json) contain the measured results.

The final dependency audit surfaced a newly reviewed `parse5` advisory. The lockfile now uses 8.1.1, the patched version within jsdom's existing dependency range. This package is used by the browser DOM tests. A clean install, type check, 265 tests and build passed after the patch. The dependency audit returned zero vulnerabilities and the 11 deployed public assets remained byte-identical. [GitHub security advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84).

The updated user-facing pages use the existing staging account routes, workspace screens and model pricing. The project instructions and demo provide sample scenarios. Full live inference, email registration and paid billing verification remain covered by the existing production release gates.
