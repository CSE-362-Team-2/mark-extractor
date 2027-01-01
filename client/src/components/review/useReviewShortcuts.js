import { useEffect, useRef } from "react";

const MOVES = ["ArrowUp", "ArrowDown", "Home", "End"];

// Ignored while typing in a field or when a dialog is open.
export function useReviewShortcuts({ onMove, onVerify, onEdit, onSearch, onCancel }) {
  const handler = useRef(null);
  useEffect(() => {
    handler.current = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (window.document.querySelector("dialog[open]")) return;
      if (event.target.closest("input, textarea, select, [contenteditable]")) return;

      const { key } = event;
      if (key === "Escape") onCancel();
      else if (key === "/") {
        event.preventDefault();
        onSearch();
      } else if (MOVES.includes(key) && !event.shiftKey) {
        event.preventDefault();
        onMove(key);
      } else if (key === "F2") {
        event.preventDefault();
        onEdit();
      } else if (key.toLowerCase() === "r") onVerify();
      // Enter on a button or link must still press it.
      else if (key === "Enter" && !event.target.closest("button, a, summary")) onVerify();
    };
  });

  useEffect(() => {
    const listener = (event) => handler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
