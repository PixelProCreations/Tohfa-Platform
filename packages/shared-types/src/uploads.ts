/**
 * The largest file `POST /v1/uploads/sign` will sign, in bytes (25 MiB).
 *
 * One value for the API's sign schema and for any client that tells the user the limit
 * up front (e.g. the admin crop image hint, BR-263), so the number a user reads can never
 * drift from the number the server enforces. The server stays the authority: a client
 * that skips its own check still gets 422 from the sign call before any bytes move.
 */
export const UPLOAD_MAX_BYTES = 26_214_400;

/** UPLOAD_MAX_BYTES in whole MiB, for display ("up to 25 MB"). */
export const UPLOAD_MAX_MEBIBYTES = UPLOAD_MAX_BYTES / (1024 * 1024);
