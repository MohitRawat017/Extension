import { MESSAGE_TYPES, MESSAGE_TARGETS, RESPONSE_MESSAGES } from "../shared/messages.js";
import { tabStreamConstraints, MIC_CONSTRAINTS } from "../shared/stream_constants.js";
import { RECORDING_MIME_TYPE, RECORDING_FILENAME } from "../shared/recording_constants.js";
import { CHUNK_TIMESLICE_MS } from "../shared/upload_constants.js";
import {
  MIN_PART_SIZE_BYTES,
  UPLOAD_INIT_URL,
  UPLOAD_CHUNK_URL,
  UPLOAD_COMPLETE_URL,
  UPLOAD_ABORT_URL
} from "../shared/multipart_constants.js";
import { planParts } from "../shared/coalesce.js";

document.title = "offscreen active";

console.log("[OFFSCREEN] initialized");
console.log(document.title);

let tabStream = null;
let micStream = null;

let recorder = null;
let recordedBlob = null;
let playbackContext = null;

let uploadQueue = [];
let chunkCounter = 0;
let totalQueuedBytes = 0;

let uploadState = "idle";
let uploadedChunks = 0;
let uploadedBytes = 0;

// Coalesce the small (~1s) recorder chunks into >=5 MiB multipart parts, since
// S3/MinIO reject non-final parts under 5 MiB. Upload after STOP (Decision 1),
// releasing each part's chunks once the backend ACKs (Decision 2).
async function runUpload() {
  let uploadId = null;
  try {
    console.log("[OFFSCREEN] starting upload");
    const totalChunks = uploadQueue.length;

    const initRes = await fetch(UPLOAD_INIT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: RECORDING_FILENAME,
        chunk_count: totalChunks,
        content_type: RECORDING_MIME_TYPE
      })
    });
    if (!initRes.ok) throw new Error("init failed");
    uploadId = (await initRes.json()).upload_id;

    // Plan >=5 MiB parts from the queue's byte sizes only. No blob data is
    // copied here and uploadQueue is not duplicated: parts reference contiguous
    // ranges of uploadQueue, which remains the single source of truth.
    console.log("[OFFSCREEN] coalescing chunks");
    const plan = planParts(uploadQueue.map((c) => c.size), MIN_PART_SIZE_BYTES);
    const parts = [];

    for (const part of plan) {
      const batch = uploadQueue.slice(part.start, part.start + part.count);
      // Transient per-part buffer required to form the multipart part; released
      // when this iteration ends. Not a persistent duplicate of the queue.
      const partBlob = new Blob(batch.map((c) => c.blob), { type: RECORDING_MIME_TYPE });
      console.log("[OFFSCREEN] uploading part:", part.partNumber, partBlob.size);

      const form = new FormData();
      form.append("upload_id", uploadId);
      form.append("part_number", String(part.partNumber));
      form.append("is_final", part.isFinal ? "true" : "false");
      form.append("chunk_file", partBlob, "part");

      const res = await fetch(UPLOAD_CHUNK_URL, { method: "POST", body: form });
      if (!res.ok) throw new Error("chunk upload failed");
      const { etag } = await res.json();
      parts.push({ part_number: part.partNumber, etag });
      console.log("[OFFSCREEN] part uploaded:", part.partNumber);

      for (const c of batch) {
        uploadedChunks += 1;
        uploadedBytes += c.size;
        c.blob = null;
        console.log("[OFFSCREEN] chunk released:", c.id);
      }
    }

    // Drop the now-empty (blob === null) chunk records in one pass.
    uploadQueue = uploadQueue.filter((c) => c.blob !== null);

    const completeRes = await fetch(UPLOAD_COMPLETE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upload_id: uploadId, parts })
    });
    if (!completeRes.ok) throw new Error("completion failed");

    uploadState = "complete";
    console.log("[OFFSCREEN] upload complete");
  } catch (error) {
    uploadState = "failed";
    console.error("[OFFSCREEN] upload failed:", error.message);
    if (uploadId) {
      try {
        const form = new FormData();
        form.append("upload_id", uploadId);
        await fetch(UPLOAD_ABORT_URL, { method: "POST", body: form });
        console.log("[OFFSCREEN] upload aborted");
      } catch (abortError) {
        console.error("[OFFSCREEN] abort request failed:", abortError.message);
      }
    }
  }
}

async function handleMessage(request) {
  switch (request.type) {
    case MESSAGE_TYPES.PING_OFFSCREEN:
      return { success: true, message: RESPONSE_MESSAGES.OFFSCREEN_PONG };

    case MESSAGE_TYPES.ACQUIRE_TAB_STREAM:
      try {
        console.log("[OFFSCREEN] acquiring tab stream");
        tabStream = await navigator.mediaDevices.getUserMedia(
          tabStreamConstraints(request.payload.streamId)
        );

        // tabCapture reroutes tab audio into the capture stream, muting local
        // playback. Route it back so the user still hears the tab.
        console.log("[OFFSCREEN] restoring tab audio");
        playbackContext = new AudioContext();
        playbackContext
          .createMediaStreamSource(tabStream)
          .connect(playbackContext.destination);

        console.log("[OFFSCREEN] tab stream ready");
        return { success: true, message: RESPONSE_MESSAGES.TAB_STREAM_READY };
      } catch (error) {
        console.error("[OFFSCREEN] tab stream failed:", error.message);
        return { success: false, message: RESPONSE_MESSAGES.TAB_STREAM_FAILED };
      }

    // EXPERIMENTAL / UNUSED in MVP v1 — microphone deferred to post-MVP (no UI trigger).
    case MESSAGE_TYPES.ACQUIRE_MIC_STREAM:
      try {
        console.log("[OFFSCREEN] acquiring microphone");
        micStream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
        console.log("[OFFSCREEN] microphone ready");
        return { success: true, message: RESPONSE_MESSAGES.MIC_STREAM_READY };
      } catch (error) {
        console.error("[OFFSCREEN] microphone failed:", error.message);
        return { success: false, message: RESPONSE_MESSAGES.MIC_STREAM_FAILED };
      }

    case MESSAGE_TYPES.GET_STREAM_STATUS: {
      const payload = {
        tabVideo: tabStream ? tabStream.getVideoTracks().length : 0,
        tabAudio: tabStream ? tabStream.getAudioTracks().length : 0,
        micAudio: micStream ? micStream.getAudioTracks().length : 0
      };
      console.log("[OFFSCREEN] stream status", payload);
      return { success: true, message: RESPONSE_MESSAGES.STREAM_STATUS, payload };
    }

    case MESSAGE_TYPES.START_RECORDING:
      if (!tabStream) {
        console.error("[OFFSCREEN] no tab stream to record");
        return { success: false, message: RESPONSE_MESSAGES.RECORDING_FAILED };
      }
      if (!MediaRecorder.isTypeSupported(RECORDING_MIME_TYPE)) {
        console.error("[OFFSCREEN] unsupported mime type:", RECORDING_MIME_TYPE);
        return { success: false, message: RESPONSE_MESSAGES.RECORDING_FAILED };
      }

      uploadQueue = [];
      chunkCounter = 0;
      totalQueuedBytes = 0;
      recordedBlob = null;
      recorder = new MediaRecorder(tabStream, { mimeType: RECORDING_MIME_TYPE });

      recorder.onstart = () => console.log("[OFFSCREEN] recording started");
      recorder.ondataavailable = (event) => {
        if (event.data.size === 0) {
          return;
        }
        const chunk = {
          id: ++chunkCounter,
          timestamp: Date.now(),
          size: event.data.size,
          blob: event.data
        };
        uploadQueue.push(chunk);
        totalQueuedBytes += chunk.size;
        console.log("[OFFSCREEN] received chunk:", chunk.id, chunk.size);
        console.log("[OFFSCREEN] queue size:", uploadQueue.length);
        console.log("[OFFSCREEN] queued bytes:", totalQueuedBytes);
      };
      recorder.onstop = () => {
        recordedBlob = new Blob(
          uploadQueue.map((chunk) => chunk.blob),
          { type: RECORDING_MIME_TYPE }
        );
        console.log("[OFFSCREEN] recording stopped, blob size:", recordedBlob.size);
      };
      recorder.onerror = (event) => console.error("[OFFSCREEN] recorder error:", event.error);

      recorder.start(CHUNK_TIMESLICE_MS);
      return { success: true, message: RESPONSE_MESSAGES.RECORDING_STARTED };

    case MESSAGE_TYPES.STOP_RECORDING:
      if (!recorder || recorder.state === "inactive") {
        console.error("[OFFSCREEN] no active recording");
        return { success: false, message: RESPONSE_MESSAGES.RECORDING_FAILED };
      }
      recorder.stop();
      recorder = null;

      if (tabStream) {
        tabStream.getTracks().forEach((track) => {
          console.log("[OFFSCREEN] stopping track:", track.kind, track.readyState);
          track.stop();
        });
        tabStream = null;
      }

      if (playbackContext) {
        console.log("[OFFSCREEN] closing audio context");
        playbackContext.close();
        playbackContext = null;
      }

      return { success: true, message: RESPONSE_MESSAGES.RECORDING_STOPPED };

    case MESSAGE_TYPES.GET_RECORDING_STATUS: {
      const payload = { state: recorder ? recorder.state : "inactive" };
      console.log("[OFFSCREEN] recording status", payload);
      return { success: true, message: RESPONSE_MESSAGES.RECORDING_STATUS, payload };
    }

    case MESSAGE_TYPES.DOWNLOAD_RECORDING: {
      if (!recordedBlob || recordedBlob.size === 0) {
        console.error("[OFFSCREEN] no recording to download");
        return { success: false, message: RESPONSE_MESSAGES.RECORDING_FAILED };
      }
      const url = URL.createObjectURL(recordedBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = RECORDING_FILENAME;
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);
      console.log("[OFFSCREEN] recording downloaded");
      return { success: true, message: RESPONSE_MESSAGES.RECORDING_READY };
    }

    case MESSAGE_TYPES.GET_UPLOAD_QUEUE_STATUS: {
      const payload = { chunks: uploadQueue.length, bytes: totalQueuedBytes };
      console.log("[OFFSCREEN] upload queue status", payload);
      return { success: true, message: RESPONSE_MESSAGES.UPLOAD_QUEUE_STATUS, payload };
    }

    case MESSAGE_TYPES.CLEAR_UPLOAD_QUEUE:
      uploadQueue = [];
      chunkCounter = 0;
      totalQueuedBytes = 0;
      console.log("[OFFSCREEN] upload queue cleared");
      return { success: true, message: RESPONSE_MESSAGES.UPLOAD_QUEUE_CLEARED };

    case MESSAGE_TYPES.START_UPLOAD:
      if (recorder) {
        console.error("[OFFSCREEN] cannot upload while recording");
        return { success: false, message: RESPONSE_MESSAGES.UPLOAD_FAILED };
      }
      if (uploadQueue.length === 0) {
        console.error("[OFFSCREEN] no chunks to upload");
        return { success: false, message: RESPONSE_MESSAGES.UPLOAD_FAILED };
      }
      if (uploadState === "uploading") {
        console.error("[OFFSCREEN] upload already in progress");
        return { success: false, message: RESPONSE_MESSAGES.UPLOAD_FAILED };
      }
      uploadState = "uploading";
      uploadedChunks = 0;
      uploadedBytes = 0;
      runUpload();
      return { success: true, message: RESPONSE_MESSAGES.UPLOAD_STARTED };

    case MESSAGE_TYPES.GET_UPLOAD_STATUS: {
      const remaining = uploadQueue.filter((c) => c.blob !== null).length;
      const payload = {
        state: uploadState,
        chunks_uploaded: uploadedChunks,
        chunks_total: uploadedChunks + remaining,
        bytes_uploaded: uploadedBytes
      };
      let message = RESPONSE_MESSAGES.UPLOAD_PROGRESS;
      if (uploadState === "complete") message = RESPONSE_MESSAGES.UPLOAD_COMPLETE;
      else if (uploadState === "failed") message = RESPONSE_MESSAGES.UPLOAD_FAILED;
      console.log("[OFFSCREEN] upload status", payload);
      return { success: true, message, payload };
    }

    default:
      return { success: false, message: RESPONSE_MESSAGES.UNSUPPORTED };
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.target !== MESSAGE_TARGETS.OFFSCREEN) {
    return false;
  }

  console.log(`[OFFSCREEN] received ${request.type}`);

  (async () => {
    const response = await handleMessage(request);
    console.log("[OFFSCREEN] sending response");
    sendResponse(response);
  })();

  return true;
});