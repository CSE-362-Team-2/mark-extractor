import { useEffect, useRef } from "react";
import Icon from "./Icon.jsx";

const SHORTCUTS = [
  [["/"], "Search"],
  [["↑", "↓"], "Move row"],
  [["Home", "End"], "First / last row"],
  [["R"], "Verify and go on"],
  [["F2"], "Edit row"],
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
          <strong>Create a semester.</strong> Set the batch, year and semester, and
          upload its student list.
        </li>
        <li>
          <strong>Add the courses.</strong> A theory, lab or viva course asks for
          different marksheets. Each one has a template to fill in or print.
        </li>
        <li>
          <strong>Upload the marksheets.</strong> Excel, CSV, PDF, scans and photos
          work, also straight from the semester page. Handwritten marks are read too, but
          every one must be checked.
        </li>
        <li>
          <strong>Check the rows.</strong> Compare each roll and mark with the original
          row. Double-click a value to correct it, here or in the result sheet of the
          course. Blank marks and AB count as 0.
        </li>
        <li>
          <strong>Download the results.</strong> When no open points are left, you get the
          course sheets and the CGPA sheet in one workbook.
        </li>
      </ol>
      <p className="dialog-note">Upright, ruled tables with a printed roll column work best.</p>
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
