export const MESSAGE_TYPES = {
    PING: "PING",
    START: "START",
    STOP: "STOP",
    CREATE_OFFSCREEN: "CREATE_OFFSCREEN",
    PING_OFFSCREEN: "PING_OFFSCREEN",
    ACQUIRE_TAB_STREAM: "ACQUIRE_TAB_STREAM",
    ACQUIRE_MIC_STREAM: "ACQUIRE_MIC_STREAM",
    GET_STREAM_STATUS: "GET_STREAM_STATUS",
    START_RECORDING: "START_RECORDING",
    STOP_RECORDING: "STOP_RECORDING",
    GET_RECORDING_STATUS: "GET_RECORDING_STATUS",
    DOWNLOAD_RECORDING: "DOWNLOAD_RECORDING",
    GET_UPLOAD_QUEUE_STATUS: "GET_UPLOAD_QUEUE_STATUS",
    CLEAR_UPLOAD_QUEUE: "CLEAR_UPLOAD_QUEUE",
    START_UPLOAD: "START_UPLOAD",
    GET_UPLOAD_STATUS: "GET_UPLOAD_STATUS"
};

export const MESSAGE_TARGETS = {
    OFFSCREEN: "offscreen"
};

export const RESPONSE_MESSAGES = {
    PING: "pong",
    START: "start acknowledged",
    STOP: "stop acknowledged",
    UNSUPPORTED: "unsupported message",
    OFFSCREEN_CREATED: "offscreen created",
    OFFSCREEN_PONG: "offscreen pong",
    TAB_STREAM_READY: "tab stream ready",
    MIC_STREAM_READY: "microphone stream ready",
    STREAM_STATUS: "stream status",
    TAB_STREAM_FAILED: "tab stream failed",
    MIC_STREAM_FAILED: "microphone failed",
    RECORDING_STARTED: "recording started",
    RECORDING_STOPPED: "recording stopped",
    RECORDING_READY: "recording ready",
    RECORDING_STATUS: "recording status",
    RECORDING_FAILED: "recording failed",
    UPLOAD_QUEUE_STATUS: "upload queue status",
    UPLOAD_QUEUE_CLEARED: "upload queue cleared",
    UPLOAD_STARTED: "upload started",
    UPLOAD_PROGRESS: "upload progress",
    UPLOAD_COMPLETE: "upload complete",
    UPLOAD_FAILED: "upload failed"
};