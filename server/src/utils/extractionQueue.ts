import { DocumentModel } from "../models/documentModel.js";
import { CourseModel } from "../models/courseModel.js";
import type { DocumentPage, PageData } from "../types/documentType.js";
import { ABSENT_CODES } from "./marks.js";
import { extractorClient, ExtractorError } from "./extractorClient.js";
import { storage } from "./storage.js";

// The password exists only here, in memory, until the job ends.
type Job = { id: string; password: string; controller: AbortController };

const waiting: Job[] = [];
let running: Job | null = null;

const extract = async (job: Job): Promise<void> => {
  // Null when it was cancelled while waiting.
  const document = await DocumentModel.startExtraction(job.id);
  if (!document) return;

  const { signal } = job.controller;
  try {
    const events = extractorClient.extract(
      {
        data: await storage.readSource(job.id, document.filename),
        filename: document.filename,
        mime_type: document.mime_type,
      },
      {
        settings: {
          max_mark: document.max_mark,
          absent_codes: ABSENT_CODES,
          rosters: await CourseModel.getRosters(document.course_id),
        },
        force_ocr: document.force_ocr, 
        password: job.password,
        signal,
      },
    );
    const pages: (PageData & DocumentPage)[] = [];
    for await (const event of events) {
      if (event.type === "progress") {
        await DocumentModel.setProgress(job.id, event.message);
      } else if (event.type === "page") {
        const { type, image_png_base64, ...page } = event;
        const image = Buffer.from(image_png_base64, "base64");
        await storage.savePage(job.id, page.number, image);
        pages.push(page);
      } else if (event.type === "error") {
        throw new ExtractorError(422, event.message);
      } else {
        const saved = await DocumentModel.completeExtraction(
          job.id,
          pages,
          event.records,
          event.warnings,
        );
        // Not saved: a cancel request arrived just before the result.
        if (!saved) await DocumentModel.markCancelled(job.id);
        return;
      }
    }
    throw new ExtractorError(
      503,
      "The extraction service stopped before finishing. Please upload this file again.",
    );
  } catch (error) {
    if (signal.aborted) {
      await DocumentModel.markCancelled(job.id);
    } else if (error instanceof ExtractorError) {
      await DocumentModel.markFailed(job.id, error.message);
    } else {
      console.error("Extraction error:", error);
      await DocumentModel.markFailed(
        job.id,
        "Extraction failed. Please upload this file again.",
      );
    }
  }
};

const runNext = async (): Promise<void> => {
  if (running) return;
  running = waiting.shift() ?? null;
  if (!running) return;
  try {
    await extract(running);
  } catch (error) {
    console.error("Extraction job error:", error);
  } finally {
    running = null;
    void runNext();
  }
};

// In-process and one at a time: the extractor also runs one job at a time.
export const extractionQueue = {
  add(id: string, password: string): void {
    waiting.push({ id, password, controller: new AbortController() });
    void runNext();
  },

  // Call after the document's status has been changed in the database.
  cancel(id: string): void {
    const index = waiting.findIndex((job) => job.id === id);
    if (index >= 0) waiting.splice(index, 1);
    if (running?.id === id) running.controller.abort();
  },
};
