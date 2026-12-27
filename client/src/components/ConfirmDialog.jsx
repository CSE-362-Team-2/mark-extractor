import { useEffect, useRef } from "react";

// Use through useConfirm() from context/feedback.js.
export default function ConfirmDialog({
  title,
  message,
  label = "Continue",
  danger = false,
  onClose,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose(false);
      }}
    >
      <h2 id="confirm-title">{title}</h2>
      <p className="dialog-description">{message}</p>
      <div className="dialog-actions end">
        <button className="button secondary" onClick={() => onClose(false)}>
          Cancel
        </button>
        <button
          className={`button primary${danger ? " danger" : ""}`}
          onClick={() => onClose(true)}
        >
          {label}
        </button>
      </div>
    </dialog>
  );
}
