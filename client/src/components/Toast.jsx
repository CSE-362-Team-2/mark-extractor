import { useEffect, useState } from "react";
import { motion } from "motion/react";
import Icon from "./Icon.jsx";

export default function Toast({ id, message, error, onDismiss }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return undefined;
    const timer = setTimeout(() => onDismiss(id), error ? 7500 : 4200);
    return () => clearTimeout(timer);
  }, [id, error, onDismiss, paused]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 16, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      className={`toast${error ? " error" : ""}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <Icon name={error ? "flag" : "check-circle"} />
      <span>{message}</span>
      <button className="toast-close" aria-label="Dismiss notification" onClick={() => onDismiss(id)}>
        <Icon name="close" />
      </button>
    </motion.div>
  );
}
