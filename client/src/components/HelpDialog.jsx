import { useEffect, useRef } from "react";
import Icon from "./Icon.jsx";

const SHORTCUTS = [
  [["/"], "Search"],
  [["↑", "↓"], "Move row"],
  [["Home", "End"], "First / last row"],
  [["R"], "Review selected row"],
  [["Esc"], "Cancel selection"],
];

export default function HelpDialog({ onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="help-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button
        className="icon-button dialog-close"
        aria-label="Close help"
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
      <div className="dialog-icon">
        <Icon name="brand" />
      </div>
      <h2 id="help-title">A quick guide to Result Desk</h2>
      <ol className="help-steps">
        <li>
          <strong>Upload a PDF or image.</strong> We read embedded PDF text when
          available; otherwise, OCR reads the image.
        </li>
        <li>
          <strong>Check the highlighted columns.</strong> Green is the roll,
          amber is the marks column. Drag new regions and re-extract if needed.
        </li>
        <li>
          <strong>Review each student.</strong> Click a result to see the
          original row, then edit it or mark it verified. Missing marks stay
          blank.
        </li>
        <li>
          <strong>Build your spreadsheet.</strong> Select source columns or draw
          custom ones, rename headings, reorder columns, and edit cells.
        </li>
        <li>
          <strong>Save or export.</strong> Save the layout for later, or
          download it as Excel or CSV.
        </li>
      </ol>
      <p className="dialog-note">Printed, upright tables work best.</p>
      <div className="keyboard-guide">
        {SHORTCUTS.map(([keys, label]) => (
          <span key={label}>
            {keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}{" "}
            {label}
          </span>
        ))}
      </div>
    </dialog>
  );
}
