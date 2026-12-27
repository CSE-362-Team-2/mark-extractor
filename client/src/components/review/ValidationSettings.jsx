import { useState } from "react";
import Icon from "../Icon.jsx";

const parseCodes = (text) =>
  text
    .split(",")
    .map((code) => code.trim())
    .filter(Boolean);

// onSave throws when it fails, and the typed values stay.
export default function ValidationSettings({ document, saving, onSave }) {
  // Only what the user changed, so nothing else is overwritten.
  const [draft, setDraft] = useState({});
  const values = {
    max_mark: document.max_mark ?? "",
    absent_codes: document.absent_codes.join(", "),
    allow_fractions: document.allow_fractions,
    ...draft,
  };
  const change = (field, value) => setDraft((current) => ({ ...current, [field]: value }));

  const submit = async (event) => {
    event.preventDefault();
    const body = { ...draft };
    if ("max_mark" in draft) {
      body.max_mark = draft.max_mark === "" ? null : Number(draft.max_mark);
    }
    if ("absent_codes" in draft) body.absent_codes = parseCodes(draft.absent_codes);
    if (await onSave(body)) setDraft({});
  };

  return (
    <details className="validation-settings">
      <summary>
        <Icon name="sliders" />
        Validation settings
        <span>
          <Icon name="chevron-down" />
        </span>
      </summary>
      <form onSubmit={submit}>
        <label htmlFor="max-mark">Maximum mark</label>
        <div>
          <input
            id="max-mark"
            type="number"
            min="0.01"
            step="any"
            placeholder="From column header"
            value={values.max_mark}
            onChange={(event) => change("max_mark", event.target.value)}
          />
          <button
            className="button small secondary"
            type="submit"
            disabled={saving || !Object.keys(draft).length}
          >
            Apply
          </button>
        </div>
        <label htmlFor="absent-codes">Absent or withheld codes</label>
        <div>
          <input
            id="absent-codes"
            type="text"
            placeholder="AB, W, —"
            value={values.absent_codes}
            onChange={(event) => change("absent_codes", event.target.value)}
          />
        </div>
        <label className="checkbox-option">
          <input
            type="checkbox"
            checked={values.allow_fractions}
            onChange={(event) => change("allow_fractions", event.target.checked)}
          />
          <span>Accept fraction marks like 12/15</span>
        </label>
        <p>
          Leave the maximum blank to use the selected column’s header. Codes are compared
          without case.
        </p>
      </form>
    </details>
  );
}
