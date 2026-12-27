import type { ValidationSettings } from "./extractorType.js";

export type RowValues = { roll: string; mark: string; reviewed: boolean };

// Only the settings that were sent.
export type SettingsChange = Partial<ValidationSettings>;

export type ReextractScope = "page" | "all" | "auto";
