import { env } from "../config/env.js";
import type { MarkRecord } from "../types/documentType.js";
import type {
  ExtractEvent,
  PageImage,
  ReextractPayload,
  ReextractResult,
  StudentList,
  ValidatePayload,
  ValidationSettings,
} from "../types/extractorType.js";
import { HttpError } from "./httpError.js";

// `status` is the extractor's own status, or 503 when it cannot be reached.
export class ExtractorError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ExtractorError";
  }
}

const UNAVAILABLE = "The extraction service is unavailable. Try again shortly.";

const request = async (
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  let res: Response;
  try {
    res = await fetch(`${env.extractorUrl}${path}`, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    console.error("Extractor request failed:", error);
    throw new ExtractorError(503, UNAVAILABLE);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      detail?: unknown;
    } | null;
    throw new ExtractorError(
      res.status,
      typeof body?.detail === "string"
        ? body.detail
        : "The extraction service could not process this request.",
    );
  }
  return res;
};

const postJson = async <T>(path: string, payload: unknown): Promise<T> => {
  const res = await request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as T;
};

const postWithPages = async <T>(
  path: string,
  payload: unknown,
  images: PageImage[],
): Promise<T> => {
  const form = new FormData();
  form.set("payload", JSON.stringify(payload));
  for (const { number, data } of images) {
    form.append(
      "pages",
      new Blob([new Uint8Array(data)], { type: "image/png" }),
      `${number}.png`,
    );
  }
  const res = await request(path, { method: "POST", body: form });
  return (await res.json()) as T;
};

export const extractorClient = {
  // Yields events as they arrive. Abort `signal` to cancel the extraction.
  async *extract(
    file: { data: Uint8Array; filename: string; mime_type: string },
    options: {
      settings: ValidationSettings;
      force_ocr: boolean;
      password?: string;
      signal?: AbortSignal;
    },
  ): AsyncGenerator<ExtractEvent> {
    const form = new FormData();
    form.set(
      "file",
      new Blob([new Uint8Array(file.data)], { type: file.mime_type }),
      file.filename,
    );
    form.set("settings", JSON.stringify(options.settings));
    form.set("force_ocr", String(options.force_ocr));
    if (options.password) form.set("password", options.password);

    const res = await request("/extract", {
      method: "POST",
      body: form,
      signal: options.signal ?? null,
    });
    if (!res.body) throw new ExtractorError(503, UNAVAILABLE);

    // A line can span chunks, and page lines carry a whole image: collect the
    // pieces and join once instead of growing one string repeatedly.
    const decoder = new TextDecoder();
    let pending: string[] = [];
    try {
      for await (const chunk of res.body) {
        const lines = decoder.decode(chunk, { stream: true }).split("\n");
        pending.push(lines[0] ?? "");
        for (const next of lines.slice(1)) {
          const line = pending.join("");
          pending = [next];
          if (line.trim()) yield JSON.parse(line) as ExtractEvent;
        }
      }
    } catch (error) {
      if (options.signal?.aborted || error instanceof SyntaxError) throw error;
      console.error("Extractor stream failed:", error);
      throw new ExtractorError(503, UNAVAILABLE);
    }
    const last = pending.join("") + decoder.decode();
    if (last.trim()) yield JSON.parse(last) as ExtractEvent;
  },

  reextract: (payload: ReextractPayload, images: PageImage[]) =>
    postWithPages<ReextractResult>("/reextract", payload, images),

  validate: async (payload: ValidatePayload): Promise<MarkRecord[]> =>
    (await postJson<{ records: MarkRecord[] }>("/validate", payload)).records,

  readStudents: async (data: Uint8Array, filename: string): Promise<StudentList> => {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(data)]), filename);
    const res = await request("/students", { method: "POST", body: form });
    return (await res.json()) as StudentList;
  },
};

// For requests that wait for the answer: an unusable input is the client's
// mistake, everything else means the service is down.
export const fromExtractor = async <T>(call: Promise<T>): Promise<T> => {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ExtractorError && error.status < 500) {
      throw new HttpError(422, 364, error.message);
    }
    // Unreachable, failed, or stopped halfway through its answer.
    console.error("Extractor error:", error);
    throw new HttpError(
      503,
      365,
      "The extraction service is unavailable. Nothing was changed. Try again shortly",
    );
  }
};
