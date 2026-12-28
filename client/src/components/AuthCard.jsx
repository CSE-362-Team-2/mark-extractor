import { useState } from "react";
import { motion } from "motion/react";
import Brand from "./Brand.jsx";
import BorderBeam from "./fx/BorderBeam.jsx";
import PointField from "./fx/PointField.jsx";
import Icon from "./Icon.jsx";
import { useTheme } from "../context/theme.js";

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
  const { theme, toggleTheme } = useTheme();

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
    <div className="auth-page auth-scene">
      <PointField shape="scatter" palette={theme === "dark" ? "default" : "forest"} count={450} />
      <button className="theme-toggle auth-theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
        <Icon name={theme === "dark" ? "sun" : "moon"} />
        <span>{theme === "dark" ? "Light" : "Dark"}</span>
      </button>
      <motion.div
        className="auth-card spotlight"
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      >
        <BorderBeam duration={15} />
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
      </motion.div>
    </div>
  );
}
