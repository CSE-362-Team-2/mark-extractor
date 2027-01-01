import { useState } from "react";
import Modal from "./Modal.jsx";

// `onSubmit(FormData)` may throw: the message is shown and the values stay.
export default function FormModal({ submitLabel, onSubmit, onClose, children, ...modal }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(new FormData(event.currentTarget));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal {...modal} busy={busy} onClose={onClose}>
      <form className="stacked-form" onSubmit={submit}>
        {children}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions end">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? "Please wait…" : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
