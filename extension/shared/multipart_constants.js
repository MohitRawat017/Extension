export const MIN_PART_SIZE_BYTES = 5 * 1024 * 1024;

const BACKEND_BASE_URL = "http://localhost:8000/api/v1/upload";

export const UPLOAD_INIT_URL = `${BACKEND_BASE_URL}/init`;
export const UPLOAD_CHUNK_URL = `${BACKEND_BASE_URL}/chunk`;
export const UPLOAD_COMPLETE_URL = `${BACKEND_BASE_URL}/complete`;
export const UPLOAD_ABORT_URL = `${BACKEND_BASE_URL}/abort`;