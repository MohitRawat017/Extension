import { MESSAGE_TYPES } from "../shared/messages.js";
import { DEBUG_MODE, UPLOAD_POLL_INTERVAL_MS, STOP_SETTLE_MS } from "../shared/config.js";

const el = (id) => document.getElementById(id);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ----------------------------------------------------------------- messaging
function send(type) {
  console.log(`[POPUP] sending ${type}`);
  chrome.runtime.sendMessage({ type }, (response) => {
    if (chrome.runtime.lastError) {
      console.error("[POPUP] send failed:", chrome.runtime.lastError.message);
      return;
    }
    if (response && response.payload) console.log("[POPUP] payload", response.payload);
    const statusEl = el("status");
    if (statusEl && response) statusEl.textContent = `Status: ${response.message}`;
  });
}

function sendAsync(type) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type }, (response) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(response);
    });
  });
}

// ----------------------------------------------------------- developer panel
function initDebugPanel() {
  el("debug-panel").hidden = false;
  const wire = (id, type) => {
    const node = el(id);
    if (node) node.addEventListener("click", () => send(type));
  };
  wire("start", MESSAGE_TYPES.START);
  wire("stop", MESSAGE_TYPES.STOP);
  wire("ping", MESSAGE_TYPES.PING);
  wire("create-offscreen", MESSAGE_TYPES.CREATE_OFFSCREEN);
  wire("ping-offscreen", MESSAGE_TYPES.PING_OFFSCREEN);
  wire("acquire-tab", MESSAGE_TYPES.ACQUIRE_TAB_STREAM);
  wire("stream-status", MESSAGE_TYPES.GET_STREAM_STATUS);
  wire("start-recording", MESSAGE_TYPES.START_RECORDING);
  wire("stop-recording", MESSAGE_TYPES.STOP_RECORDING);
  wire("recording-status", MESSAGE_TYPES.GET_RECORDING_STATUS);
  wire("download-recording", MESSAGE_TYPES.DOWNLOAD_RECORDING);
  wire("upload-queue-status", MESSAGE_TYPES.GET_UPLOAD_QUEUE_STATUS);
  wire("clear-upload-queue", MESSAGE_TYPES.CLEAR_UPLOAD_QUEUE);
  wire("start-upload", MESSAGE_TYPES.START_UPLOAD);
  wire("upload-status", MESSAGE_TYPES.GET_UPLOAD_STATUS);
}

// ----------------------------------------------------------- production panel
const SESSION_KEY = "prodSession";
let currentState = "idle";
let timerInterval = null;
let pollInterval = null;

// Popup-owned session memory (survives the popup closing; no manifest permission
// needed since localStorage is available to extension pages).
function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || {}; }
  catch { return {}; }
}
function saveSession(obj) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(obj)); }
  catch (e) { console.warn("[POPUP] session save failed", e); }
}

function fmtElapsed(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(t / 3600))}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}`;
}

function stopTimer() { if (timerInterval) { clearInterval(timerInterval); timerInterval = null; } }
function stopPoll() { if (pollInterval) { clearInterval(pollInterval); pollInterval = null; } }

function startTimer(startedAt) {
  stopTimer();
  const tick = () => { el("prod-timer").textContent = fmtElapsed(Date.now() - startedAt); };
  tick();
  timerInterval = setInterval(tick, 1000);
}

function pctFrom(payload) {
  const total = (payload && payload.chunks_total) || 0;
  const done = (payload && payload.chunks_uploaded) || 0;
  return total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
}

function renderState(state, data = {}) {
  currentState = state;
  const status = el("prod-status");
  const timer = el("prod-timer");
  const progWrap = el("prod-progress-wrap");
  const progBar = el("prod-progress-bar");
  const progText = el("prod-progress-text");
  const primary = el("prod-primary");
  const retry = el("prod-retry");
  const reset = el("prod-reset");

  timer.hidden = true;
  progWrap.hidden = true;
  progText.hidden = true;
  retry.hidden = true;
  reset.hidden = true;
  primary.hidden = false;
  primary.disabled = false;
  status.className = "status";

  switch (state) {
    case "idle":
      status.textContent = data.message || "Ready";
      primary.textContent = "Start Recording";
      break;
    case "recording":
      status.textContent = "Recording…";
      timer.hidden = false;
      primary.textContent = "Stop Recording";
      break;
    case "stopping":
      status.textContent = data.message || "Finishing…";
      primary.hidden = true;
      break;
    case "uploading":
      status.textContent = "Uploading…";
      progWrap.hidden = false;
      progText.hidden = false;
      progBar.style.width = `${data.pct || 0}%`;
      progText.textContent = `${data.pct || 0}%`;
      primary.hidden = true;
      break;
    case "complete":
      status.textContent = "✓ Upload Complete";
      status.className = "status complete";
      primary.hidden = true;
      reset.hidden = false;
      reset.textContent = "Record Again";
      break;
    case "failed":
      status.textContent = data.message || "Upload Failed";
      status.className = "status failed";
      primary.hidden = true;
      retry.hidden = false;
      reset.hidden = false;
      reset.textContent = "Start Over";
      break;
  }
}

async function startRecording() {
  renderState("stopping", { message: "Preparing…" });
  try {
    await sendAsync(MESSAGE_TYPES.CREATE_OFFSCREEN);
    const tab = await sendAsync(MESSAGE_TYPES.ACQUIRE_TAB_STREAM);
    if (!tab || !tab.success) throw new Error((tab && tab.message) || "tab capture failed");
    const rec = await sendAsync(MESSAGE_TYPES.START_RECORDING);
    if (!rec || !rec.success) throw new Error((rec && rec.message) || "recording failed");
    const startedAt = Date.now();
    saveSession({ phase: "recording", startedAt });
    startTimer(startedAt);
    renderState("recording");
  } catch (e) {
    console.error("[POPUP] start failed:", e.message);
    saveSession({ phase: "idle" });
    renderState("idle", { message: `Could not start: ${e.message}` });
  }
}

async function stopRecording() {
  stopTimer();
  renderState("stopping", { message: "Finishing…" });
  try {
    await sendAsync(MESSAGE_TYPES.STOP_RECORDING);
    await settleQueueThenUpload();
  } catch (e) {
    console.error("[POPUP] stop failed:", e.message);
    saveSession({ phase: "failed" });
    renderState("failed", { message: "Stop failed" });
  }
}

// Wait for the final ondataavailable/onstop chunk to land in the queue before
// uploading (STOP returns before that async chunk arrives).
async function settleQueueThenUpload() {
  let last = -1;
  let stableMs = 0;
  let waited = 0;
  const step = 300;
  while (stableMs < STOP_SETTLE_MS && waited < 8000) {
    const r = await sendAsync(MESSAGE_TYPES.GET_UPLOAD_QUEUE_STATUS);
    const count = (r && r.payload && r.payload.chunks) || 0;
    if (count === last) stableMs += step;
    else { stableMs = 0; last = count; }
    await delay(step);
    waited += step;
  }
  await startUpload();
}

async function startUpload() {
  renderState("uploading", { pct: 0 });
  saveSession({ phase: "uploading" });
  try {
    const started = await sendAsync(MESSAGE_TYPES.START_UPLOAD);
    if (!started || !started.success) {
      saveSession({ phase: "failed" });
      renderState("failed", { message: (started && started.message) || "Upload failed to start" });
      return;
    }
    pollUpload();
  } catch (e) {
    saveSession({ phase: "failed" });
    renderState("failed", { message: e.message });
  }
}

function pollUpload() {
  stopPoll();
  pollInterval = setInterval(async () => {
    try {
      const r = await sendAsync(MESSAGE_TYPES.GET_UPLOAD_STATUS);
      const p = (r && r.payload) || {};
      if (p.state === "complete") {
        stopPoll();
        saveSession({ phase: "complete" });
        renderState("complete");
      } else if (p.state === "failed") {
        stopPoll();
        saveSession({ phase: "failed" });
        renderState("failed");
      } else {
        renderState("uploading", { pct: pctFrom(p) });
      }
    } catch (e) {
      console.warn("[POPUP] poll error", e.message);
    }
  }, UPLOAD_POLL_INTERVAL_MS);
}

async function resetSession() {
  stopTimer();
  stopPoll();
  try { await sendAsync(MESSAGE_TYPES.CLEAR_UPLOAD_QUEUE); } catch (e) { /* best effort */ }
  saveSession({ phase: "idle" });
  renderState("idle");
}

// Rebuild the view when the popup reopens mid-session (it closes on focus loss).
async function reconstruct() {
  const stored = loadSession();
  if (!stored.phase || stored.phase === "idle") {
    renderState("idle");
    return;
  }

  let recState = "inactive";
  try {
    const r = await sendAsync(MESSAGE_TYPES.GET_RECORDING_STATUS);
    recState = (r && r.payload && r.payload.state) || "inactive";
  } catch (e) { /* offscreen may not exist */ }

  if (recState === "recording") {
    const startedAt = stored.startedAt || Date.now();
    saveSession({ phase: "recording", startedAt });
    startTimer(startedAt);
    renderState("recording");
    return;
  }

  try {
    const r = await sendAsync(MESSAGE_TYPES.GET_UPLOAD_STATUS);
    const p = (r && r.payload) || {};
    if (p.state === "uploading") {
      renderState("uploading", { pct: pctFrom(p) });
      pollUpload();
      return;
    }
    if (stored.phase === "complete" && p.state === "complete") { renderState("complete"); return; }
    if (stored.phase === "failed" && p.state === "failed") { renderState("failed"); return; }
  } catch (e) { /* ignore */ }

  renderState("idle");
}

function initProductionPanel() {
  el("production-panel").hidden = false;
  el("prod-primary").addEventListener("click", () => {
    if (currentState === "idle") startRecording();
    else if (currentState === "recording") stopRecording();
  });
  el("prod-retry").addEventListener("click", () => startUpload());
  el("prod-reset").addEventListener("click", () => resetSession());
  reconstruct();
}

// ----------------------------------------------------------------- entry
if (DEBUG_MODE) initDebugPanel();
else initProductionPanel();
