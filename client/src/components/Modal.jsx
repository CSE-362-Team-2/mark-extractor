import { useEffect, useId, useRef } from "react";
import Icon from "./Icon.jsx";

// A dialog with a title and a close button. `busy` keeps it open.
export default function Modal({ title, description, icon, busy = false, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A file input also fires a cancel event, which bubbles here.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <button
        type="button"
        className="icon-button dialog-close"
        aria-label="Close"
        disabled={busy}
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
      {icon && (
        <div className="dialog-icon">
          <Icon name={icon} />
        </div>
      )}
      <h2 id={titleId}>{title}</h2>
      {description && <p className="dialog-description">{description}</p>}
      {children}
    </dialog>
  );
}
