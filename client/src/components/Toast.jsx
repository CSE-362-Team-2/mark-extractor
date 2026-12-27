import { useEffect } from "react";
import Icon from "./Icon.jsx";

export default function Toast({ id, message, error, onDismiss }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(id), error ? 7500 : 4200);
    return () => clearTimeout(timer);
  }, [id, error, onDismiss]);

  return (
    <div className={`toast${error ? " error" : ""}`}>
      <Icon name={error ? "flag" : "check-circle"} />
      <span>{message}</span>
    </div>
  );
}
