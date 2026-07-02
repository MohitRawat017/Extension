// Phase 9 — Production/demo configuration.
//
// Flip DEBUG_MODE to true to expose the full developer button panel used during
// Phases 1-8. With it false, the popup shows only the production recording flow.
export const DEBUG_MODE = false;

// Production UI tuning.
export const UPLOAD_POLL_INTERVAL_MS = 750; // how often the popup polls upload progress
export const STOP_SETTLE_MS = 1200;         // wait for the final chunk to settle after STOP
