import { useCallback, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import Toast from "../components/Toast.jsx";
import { FeedbackContext } from "./feedback.js";

export default function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [question, setQuestion] = useState(null);
  const nextId = useRef(0);

  const dismiss = useCallback(
    (id) => setToasts((items) => items.filter((item) => item.id !== id)),
    [],
  );

  const value = useMemo(
    () => ({
      toast: (message, { error = false } = {}) => {
        nextId.current += 1;
        const id = nextId.current;
        setToasts((items) => [...items, { id, message, error }]);
      },
      confirm: (options) =>
        new Promise((resolve) => {
          setQuestion((open) => {
            // One question at a time: a newer one cancels the older.
            open?.resolve(false);
            return { ...options, resolve };
          });
        }),
    }),
    [],
  );

  return (
    <FeedbackContext value={value}>
      {children}
      {question && (
        <ConfirmDialog
          {...question}
          onClose={(accepted) => {
            question.resolve(accepted);
            setQuestion(null);
          }}
        />
      )}
      <div className="toasts" aria-live="polite">
        <AnimatePresence initial={false}>
          {toasts.map((item) => (
            <Toast key={item.id} {...item} onDismiss={dismiss} />
          ))}
        </AnimatePresence>
      </div>
    </FeedbackContext>
  );
}
