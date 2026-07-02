export const CHROME_MEDIA_SOURCE_TAB = "tab";

export function tabStreamConstraints(streamId) {
  return {
    audio: {
      mandatory: {
        chromeMediaSource: CHROME_MEDIA_SOURCE_TAB,
        chromeMediaSourceId: streamId
      }
    },
    video: {
      mandatory: {
        chromeMediaSource: CHROME_MEDIA_SOURCE_TAB,
        chromeMediaSourceId: streamId
      }
    }
  };
}

// EXPERIMENTAL / UNUSED in MVP v1 — microphone deferred to post-MVP.
export const MIC_CONSTRAINTS = {
  audio: true,
  video: false
};
