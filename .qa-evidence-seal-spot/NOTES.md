# Seal spot (run-803b8c62)

Task: `run-2caf50de` (upstream `run-803b8c62`)  
Date: 2026-12-19

## Purpose

Dedicated seal-timing spot-check for staging-open-runtime so regressions that leave agents at `local_running`/`hub` past the 14s sync boundary fail CI before deploy.

## Commands

```text
npm run test:seal-spot
npm run test:staging-open-runtime
npm run check
```
