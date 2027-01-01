import { useEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";

const reading = (roll, mark) => `${roll || "(blank)"} → ${mark || "(blank)"}`;

// Edits `row`, or adds a row to `page` when `row` is null. `latest` is the row
// as saved now: it differs from `row` after a change in another tab.
// onSave and onDelete throw when it fails, and the typed values stay.
export default function RowEditor({
  row,
  latest,
  page,
  saving,
  onSave,
  onDelete,
  onClose,
}) {
  const dialog = useRef(null);
  const rollInput = useRef(null);
  const [roll, setRoll] = useState(row?.roll ?? "");
  const [mark, setMark] = useState(row?.mark ?? "");
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    rollInput.current.focus();
    rollInput.current.select();
    return () => element.close();
  }, []);

  const run = async (action) => {
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.message);
    }
  };

  const changedElsewhere =
    row && latest && (latest.roll !== row.roll || latest.mark !== row.mark);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="edit-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(() => onSave({ roll: roll.trim(), mark: mark.trim(), reviewed: true }));
        }}
      >
        <button
          type="button"
          className="icon-button dialog-close"
          aria-label="Close row editor"
          disabled={saving}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        <div className="eyebrow">CHECK AGAINST THE SOURCE</div>
        <h2 id="edit-title">
          {row ? `Edit roll ${row.roll || "—"}` : "Add a student row"}
        </h2>
        <p className="dialog-description">
          {row
            ? `Original reading: ${reading((latest ?? row).raw_roll, (latest ?? row).raw_mark)} · Page ${row.page}`
            : `Add a missing student to page ${page}.`}
        </p>
        <div className="form-fields">
          <label>
            Roll number
            <input
              ref={rollInput}
              autoComplete="off"
              maxLength={64}
              inputMode="numeric"
              required
              value={roll}
              onChange={(event) => setRoll(event.target.value)}
            />
          </label>
          <label>
            Marks
            <input
              autoComplete="off"
              maxLength={64}
              inputMode="decimal"
              placeholder="Blank or AB counts as 0"
              value={mark}
              onChange={(event) => setMark(event.target.value)}
            />
          </label>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {changedElsewhere && (
          <p className="row-issues">
            Saved in the meantime: {reading(latest.roll, latest.mark)}
          </p>
        )}
        <p className="dialog-note">
          Saving verifies your reading. Validation errors still need correction.
        </p>
        <div className={`dialog-actions${row ? "" : " end"}`}>
          {row && (
            <button
              type="button"
              className="text-button danger-text"
              disabled={saving}
              onClick={() => run(onDelete)}
            >
              <Icon name="trash" />
              Delete row
            </button>
          )}
          <button className="button primary" type="submit" disabled={saving}>
            <Icon name="check" />
            Save & verify
          </button>
        </div>
      </form>
    </dialog>
  );
}
