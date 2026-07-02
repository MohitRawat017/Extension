import { MESSAGE_TYPES, MESSAGE_TARGETS, RESPONSE_MESSAGES } from "../shared/messages.js";

const VERSION = chrome.runtime.getManifest().version;

console.log(`[SERVICE_WORKER] initialized v${VERSION}`);

self.addEventListener("activate", () => {
  console.log("[SERVICE_WORKER] activated");
});

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) {
    return;
  }

  console.log("[SERVICE_WORKER] creating offscreen");
  await chrome.offscreen.createDocument({
    url: "offscreen/offscreen.html",
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "Future recording operations"
  });
}

function forwardToOffscreen(type, payload) {
  return chrome.runtime.sendMessage({
    target: MESSAGE_TARGETS.OFFSCREEN,
    type,
    payload
  });
}

async function handleMessage(request) {
  switch (request.type) {
    case MESSAGE_TYPES.PING:
      return { success: true, message: RESPONSE_MESSAGES.PING };
    case MESSAGE_TYPES.START:
      return { success: true, message: RESPONSE_MESSAGES.START };
    case MESSAGE_TYPES.STOP:
      return { success: true, message: RESPONSE_MESSAGES.STOP };

    case MESSAGE_TYPES.CREATE_OFFSCREEN:
      try {
        await ensureOffscreen();
        return { success: true, message: RESPONSE_MESSAGES.OFFSCREEN_CREATED };
      } catch (error) {
        return { success: false, message: error.message };
      }

    case MESSAGE_TYPES.PING_OFFSCREEN:
      await ensureOffscreen();
      console.log("[SERVICE_WORKER] sending offscreen message");
      return forwardToOffscreen(MESSAGE_TYPES.PING_OFFSCREEN);

    case MESSAGE_TYPES.ACQUIRE_TAB_STREAM:
      try {
        await ensureOffscreen();
        console.log("[SERVICE_WORKER] requesting tab stream");
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
        console.log("[SERVICE_WORKER] received stream id");
        return forwardToOffscreen(MESSAGE_TYPES.ACQUIRE_TAB_STREAM, { streamId });
      } catch (error) {
        console.error("[SERVICE_WORKER] tab stream failed:", error.message);
        return { success: false, message: RESPONSE_MESSAGES.TAB_STREAM_FAILED };
      }

    // EXPERIMENTAL / UNUSED in MVP v1 — microphone deferred to post-MVP (no UI trigger).
    case MESSAGE_TYPES.ACQUIRE_MIC_STREAM:
      await ensureOffscreen();
      console.log("[SERVICE_WORKER] requesting microphone");
      return forwardToOffscreen(MESSAGE_TYPES.ACQUIRE_MIC_STREAM);

    case MESSAGE_TYPES.GET_STREAM_STATUS:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.GET_STREAM_STATUS);

    case MESSAGE_TYPES.START_RECORDING:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.START_RECORDING);

    case MESSAGE_TYPES.STOP_RECORDING:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.STOP_RECORDING);

    case MESSAGE_TYPES.GET_RECORDING_STATUS:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.GET_RECORDING_STATUS);

    case MESSAGE_TYPES.DOWNLOAD_RECORDING:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.DOWNLOAD_RECORDING);

    case MESSAGE_TYPES.GET_UPLOAD_QUEUE_STATUS:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.GET_UPLOAD_QUEUE_STATUS);

    case MESSAGE_TYPES.CLEAR_UPLOAD_QUEUE:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.CLEAR_UPLOAD_QUEUE);

    case MESSAGE_TYPES.START_UPLOAD:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.START_UPLOAD);

    case MESSAGE_TYPES.GET_UPLOAD_STATUS:
      await ensureOffscreen();
      return forwardToOffscreen(MESSAGE_TYPES.GET_UPLOAD_STATUS);

    default:
      return { success: false, message: RESPONSE_MESSAGES.UNSUPPORTED };
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.target === MESSAGE_TARGETS.OFFSCREEN) {
    return false;
  }

  console.log(`[SERVICE_WORKER] received ${request.type}`);

  (async () => {
    const response = await handleMessage(request);
    console.log("[SERVICE_WORKER] sending response");
    sendResponse(response);
  })();

  return true;
});