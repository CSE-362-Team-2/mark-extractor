import type { ContentfulStatusCode } from "hono/utils/http-status";

// Thrown by models and utils; app.onError turns it into { errCode, errMsg }.
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly errCode: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
