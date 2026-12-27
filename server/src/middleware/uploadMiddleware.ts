import { bodyLimit } from "hono/body-limit";
import { MAX_UPLOAD_BYTES, TOO_LARGE } from "../utils/uploadFile.js";

// Stops reading an oversized request early. The multipart framing needs a
// little extra room, so the controller still checks the file itself.
export const uploadLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES + 1024 * 1024,
  onError: (c) => c.json(TOO_LARGE, 413),
});
