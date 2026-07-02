// EXPERIMENTAL / UNUSED in MVP v1.
// Microphone support is deferred to post-MVP. This page is retained in the repo
// but is not reachable from the active popup UI.
import { MESSAGE_TYPES, RESPONSE_MESSAGES } from "../shared/messages.js";
import { MIC_CONSTRAINTS } from "../shared/stream_constants.js";

const statusEl = document.getElementById("status");

console.log("[PERMISSION] initialized");

document.getElementById("enable").addEventListener("click", async () => {
  console.log("[PERMISSION] requesting microphone permission");

  try {
    const priming = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    priming.getTracks().forEach((track) => track.stop());
    console.log("[PERMISSION] permission granted");
  } catch (error) {
    console.error("[PERMISSION] permission denied:", error.message);
    statusEl.textContent = `Status: ${RESPONSE_MESSAGES.MIC_STREAM_FAILED}`;
    return;
  }

  console.log("[PERMISSION] notifying service worker");
  chrome.runtime.sendMessage(
    { type: MESSAGE_TYPES.ACQUIRE_MIC_STREAM },
    (response) => {
      if (chrome.runtime.lastError) {
        console.error("[PERMISSION] send failed:", chrome.runtime.lastError.message);
        statusEl.textContent = `Status: ${RESPONSE_MESSAGES.MIC_STREAM_FAILED}`;
        return;
      }
      statusEl.textContent = `Status: ${response.message}`;
    }
  );
});
