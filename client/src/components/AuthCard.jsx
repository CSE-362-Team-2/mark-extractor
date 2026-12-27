import { useState } from "react";
import Brand from "./Brand.jsx";

// Shared by the login and register pages. `onSubmit` receives the form values.
export default function AuthCard({
  title,
  description,
  submitLabel,
  onSubmit,
  footer,
  children,
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setBusy(true);
    try {
      await onSubmit(values);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Brand />
        <h1>{title}</h1>
        <p className="dialog-description">{description}</p>
        <form onSubmit={submit}>
          {children}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary full-width" disabled={busy}>
            {busy ? "Please wait…" : submitLabel}
          </button>
        </form>
        <p className="auth-switch">{footer}</p>
      </div>
    </div>
  );
}
