# pt-1 companion (run-a486dd84)

Coding companion to QA `run-2fc3bd95` / scope `run-3917233a` long sync 14s boundary repro #2 pt-1.

## Defects addressed

- **DEF-QA-2FC3-01** — product-tester must seal under 14s with `execution=staging-local`
- **DEF-QA-2FC3-02** — whitespace-only `scope` must 400 fail-fast (not hang)

## Commands

```text
npm run test:pt-1-companion
npm run test:staging-open-runtime
npm run check
```
