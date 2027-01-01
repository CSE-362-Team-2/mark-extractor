import { useRef, useState } from "react";
import { useToast } from "../context/feedback.js";

// The next cell with a mark in one direction, or null.
const neighbour = (cell, key) => {
  const sideways = { ArrowLeft: "previousElementSibling", ArrowRight: "nextElementSibling" }[key];
  const step = key === "ArrowUp" ? "previousElementSibling" : "nextElementSibling";
  let next = cell;
  do {
    next = sideways ? next[sideways] : next.parentElement[step]?.cells[cell.cellIndex];
  } while (next && !next.dataset.mark);
  return next;
};

// A mark in the result sheet. Double-click, Enter or F2 edits it.
// `onSave(mark)` may throw. Without a marksheet to edit, `onUpload` is called.
export default function MarkCell({ label, text, tabIndex, onFocus, onSave, onUpload, children }) {
  const toast = useToast();
  const cell = useRef(null);
  const settled = useRef(true); // false while the typed value may still be saved
  const [draft, setDraft] = useState(null); // null when not editing
  const [saving, setSaving] = useState(false);

  const start = () => {
    if (draft !== null) return;
    if (onUpload) {
      onUpload();
      return;
    }
    settled.current = false;
    setDraft(text);
  };

  const stop = (focus) => {
    settled.current = true;
    focus?.focus();
    setDraft(null);
  };

  // With Enter a refused value stays in the cell to be corrected.
  const commit = async (byEnter) => {
    if (settled.current) return;
    settled.current = true;
    const next = byEnter ? (neighbour(cell.current, "ArrowDown") ?? cell.current) : null;
    const mark = draft.trim();
    if (mark === text) {
      stop(next);
      return;
    }
    setSaving(true);
    try {
      await onSave(mark);
      stop(next);
    } catch (err) {
      toast(err.message, { error: true });
      if (byEnter) settled.current = false;
      else stop();
    } finally {
      setSaving(false);
    }
  };

  const onCellKeyDown = (event) => {
    if (event.target !== cell.current || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" || event.key === "F2") start();
    else if (event.key.startsWith("Arrow")) neighbour(cell.current, event.key)?.focus();
    else return;
    event.preventDefault();
  };

  return (
    <td
      ref={cell}
      className="number mark-cell"
      data-mark={label}
      tabIndex={tabIndex}
      title={onUpload ? "Double-click to upload this marksheet" : "Double-click to edit"}
      onFocus={onFocus}
      onDoubleClick={start}
      onKeyDown={onCellKeyDown}
    >
      {children}
      {draft !== null && (
        <input
          autoFocus
          aria-label={label}
          autoComplete="off"
          maxLength={64}
          inputMode="decimal"
          readOnly={saving}
          value={draft}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => {
            // Not when only the window lost the focus.
            if (window.document.activeElement !== event.target) commit(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(true);
            } else if (event.key === "Escape" && !saving) {
              stop(cell.current);
            }
          }}
        />
      )}
    </td>
  );
}
