# Infra self-check seal timing

Task: `run-f97e177e` (upstream `run-c2bef23c`)  
Date: 2026-12-19

## Purpose

Give infra a repeatable post-deploy self-check for staging-open-runtime seal timing so live hub hangs are caught before declaring staging healthy.

## Commands

```text
npm run test:seal-timing-self-check
npm run test:staging-open-runtime
OPEN_RUNTIME_ORIGIN=http://127.0.0.1:<port> npm run self-check:seal-timing
npm run check
```
