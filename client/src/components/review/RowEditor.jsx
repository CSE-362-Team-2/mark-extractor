import { useRef, useState } from "react";
import { useToast } from "../../context/feedback.js";
import Icon from "../Icon.jsx";

// Keeps the focus in the input, so a click on a button does not count as
// leaving the row, which would save it.
const keepFocus = (event) => event.preventDefault();

// Takes the place of `row` in the table, or is a new row when `row` is null.
// `start` is the field to begin with: "roll" or "mark".
// `onSave(values, goOn)` resolves to false when nothing was saved, or throws.
// The typed values stay in both cases.
export default function RowEditor({ row, page, start, saving, onSave, onClose }) {
  const toast = useToast();
  const settled = useRef(false); // true while saving and after closing
  const [before] = useState({ roll: row?.roll ?? "", mark: row?.mark ?? "" });
  const [roll, setRoll] = useState(before.roll);
  const [mark, setMark] = useState(before.mark);

  const close = () => {
    settled.current = true;
    onClose();
  };

  // Leaving the row saves a change. Only Enter or the button confirms a row
  // whose values are right already.
  const save = async (confirmed) => {
    if (settled.current) return;
    const values = { roll: roll.trim(), mark: mark.trim() };
    if (!confirmed && values.roll === before.roll && values.mark === before.mark) {
      close();
      return;
    }
    if (!values.roll) {
      toast("Enter a roll number.", { error: true });
      return;
    }
    settled.current = true;
    try {
      settled.current = await onSave(values, confirmed);
    } catch (err) {
      settled.current = false;
      toast(err.message, { error: true });
    }
  };

  const field = (name, label, value, setValue) => (
    <input
      autoFocus={start === name}
      aria-label={label}
      placeholder={row ? undefined : label}
      autoComplete="off"
      maxLength={64}
      inputMode={name === "roll" ? "numeric" : "decimal"}
      readOnly={saving}
      value={value}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setValue(event.target.value)}
    />
  );

  const changedElsewhere = row && (row.roll !== before.roll || row.mark !== before.mark);
  return (
    <tr
      className="selected editing"
      tabIndex={-1}
      data-row={row?.id}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target.matches("input")) {
          event.preventDefault();
          save(true);
        } else if (event.key === "Escape" && !saving) {
          close();
        }
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        // Only the window lost the focus.
        if (window.document.activeElement === event.target) return;
        // A new row often needs a look at the source before it is complete.
        if (row) save(false);
      }}
    >
      <td>{field("roll", "Roll number", roll, setRoll)}</td>
      <td>{field("mark", "Mark", mark, setMark)}</td>
      <td className="editing-note">
        {changedElsewhere
          ? `Saved meanwhile: ${row.roll || "—"} → ${row.mark || "—"}`
          : row
            ? "Enter saves, Esc cancels"
            : `New row on page ${page}`}
      </td>
      <td>
        <button
          className="row-verify"
          aria-label="Save and verify"
          title="Save and verify (Enter)"
          disabled={saving}
          onMouseDown={keepFocus}
          onClick={() => save(true)}
        >
          <Icon name="check" />
        </button>
      </td>
      <td>
        <button
          className="icon-button"
          aria-label="Cancel"
          title="Cancel (Esc)"
          disabled={saving}
          onMouseDown={keepFocus}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </td>
    </tr>
  );
}
