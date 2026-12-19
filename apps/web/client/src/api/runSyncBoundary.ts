/**
 * QA long-sync boundary for staging agent runs (run-bd9a3d26 / DEF-STG-01).
 *
 * Live staging historically left product-tester at local_running/hub until the
 * portal returned 504 (~30s). QA gates seal within 14s.
 */

/** Client create-run wall-clock budget aligned with the QA 14s sync gate. */
export const RUN_CREATE_SYNC_BUDGET_MS = 14_000;
