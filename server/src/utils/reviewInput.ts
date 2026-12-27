import type { Layout } from "../types/documentType.js";
import type {
  ReextractScope,
  RowValues,
  SettingsChange,
} from "../types/reviewType.js";
import { HttpError } from "./httpError.js";

export type Body = Record<string, unknown>;

const isObject = (value: unknown): value is Body =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// PostgreSQL cannot store NUL characters or broken surrogate pairs.
const isText = (value: unknown, maxLength: number): value is string =>
  typeof value === "string" &&
  value.length <= maxLength &&
  !value.includes("\0") &&
  value.isWellFormed();

const isPositive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

export const parseBody = async (json: Promise<unknown>): Promise<Body> => {
  const body = await json.catch(() => null);
  if (!isObject(body)) {
    throw new HttpError(400, 350, "Send a JSON object");
  }
  return body;
};

export const parseVersion = ({ version }: Body): number => {
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new HttpError(400, 351, "`version` must be the document's current version");
  }
  return version as number;
};

// Blank values are kept: the extractor reports them as missing.
export const parseRow = ({ roll, mark, reviewed = true }: Body): RowValues => {
  if (!isText(roll, 64) || !isText(mark, 64)) {
    throw new HttpError(
      400,
      352,
      "Roll and mark must be text of at most 64 characters",
    );
  }
  if (typeof reviewed !== "boolean") {
    throw new HttpError(400, 353, "`reviewed` must be true or false");
  }
  return { roll, mark, reviewed };
};

export const parsePage = ({ page }: Body): number => {
  // 1000 also keeps the value inside PostgreSQL's integer range.
  if (!Number.isInteger(page) || (page as number) < 1 || (page as number) > 1000) {
    throw new HttpError(400, 354, "`page` must be a page number");
  }
  return page as number;
};

export const parseSettings = (body: Body): SettingsChange => {
  const change: SettingsChange = {};
  const { max_mark, absent_codes, allow_fractions } = body;

  if (max_mark !== undefined) {
    if (max_mark !== null && !isPositive(max_mark)) {
      throw new HttpError(
        400,
        357,
        "The maximum mark must be a positive number, or null to clear it",
      );
    }
    change.max_mark = max_mark;
  }
  if (absent_codes !== undefined) {
    if (
      !Array.isArray(absent_codes) ||
      absent_codes.length > 20 ||
      !absent_codes.every((code) => isText(code, 16))
    ) {
      throw new HttpError(
        400,
        358,
        "Use at most 20 absent codes of at most 16 characters each",
      );
    }
    const codes = absent_codes.map((code: string) => code.trim()).filter(Boolean);
    change.absent_codes = [...new Set(codes)];
  }
  if (allow_fractions !== undefined) {
    if (typeof allow_fractions !== "boolean") {
      throw new HttpError(400, 359, "`allow_fractions` must be true or false");
    }
    change.allow_fractions = allow_fractions;
  }
  return change;
};

export const parseScope = ({ scope }: Body): ReextractScope => {
  if (scope !== "page" && scope !== "all" && scope !== "auto") {
    throw new HttpError(400, 360, "`scope` must be page, all or auto");
  }
  return scope;
};

const isRange = (value: unknown): value is [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((n) => typeof n === "number" && n >= 0 && n <= 1) &&
  value[0] < value[1];

export const parseLayout = ({ layout }: Body): Layout => {
  if (!isObject(layout)) {
    throw new HttpError(400, 361, "Select the roll and marks columns first");
  }
  const { roll, mark, top, bottom, max_mark = null, automatic = false } = layout;
  if (
    !isRange(roll) ||
    !isRange(mark) ||
    roll[1] > mark[0] ||
    !isRange([top, bottom])
  ) {
    throw new HttpError(
      400,
      362,
      "Select separate roll and marks columns from left to right, and a non-empty row area",
    );
  }
  const { label = "Custom marks column" } = layout;
  if (
    !isText(label, 500) ||
    (max_mark !== null && !isPositive(max_mark)) ||
    typeof automatic !== "boolean"
  ) {
    throw new HttpError(400, 363, "The marks column details are invalid");
  }
  return {
    roll,
    mark,
    top: top as number,
    bottom: bottom as number,
    label,
    max_mark,
    automatic,
  };
};
