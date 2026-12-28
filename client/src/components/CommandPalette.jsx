import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Link, useNavigate } from "react-router";
import { isActive, statusLabel, useDocuments } from "../context/documents.js";
import Icon from "./Icon.jsx";

export default function CommandPalette({ open, onClose }) {
  const { documents, openUpload } = useDocuments();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef(null);
  const dialog = useRef(null);
  const navigate = useNavigate();

  const results = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return documents
      .filter((document) => !normalized || document.filename.toLowerCase().includes(normalized))
      .slice(0, 8);
  }, [documents, query]);

  useEffect(() => {
    if (!open) return undefined;
    const currentDialog = dialog.current;
    currentDialog?.showModal();
    const id = requestAnimationFrame(() => input.current?.focus());
    return () => {
      cancelAnimationFrame(id);
      if (currentDialog?.open) currentDialog.close();
    };
  }, [open]);

  // Without a search, the first row is "New document" and the documents follow.
  const offset = query.trim() ? 0 : 1;
  const lastRow = Math.max(results.length + offset - 1, 0);

  const choose = (row) => {
    if (row < offset) {
      onClose();
      openUpload();
      return;
    }
    const document = results[row - offset];
    if (!document) return;
    navigate(`/documents/${document.id}`);
    onClose();
  };

  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      className="command-palette"
      aria-label="Command palette"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="command-box">
        <div className="command-search">
          <Icon name="search" />
          <input
            ref={input}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); setSelected((value) => Math.min(value + 1, lastRow)); }
              if (event.key === "ArrowUp") { event.preventDefault(); setSelected((value) => Math.max(value - 1, 0)); }
              if (event.key === "Enter") { event.preventDefault(); choose(selected); }
            }}
            placeholder="Search documents or jump to an action…"
            aria-label="Search documents or actions"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="command-results" role="listbox" aria-label="Commands and documents">
          {offset === 1 && (
            <button className={`command-row command-action${selected === 0 ? " selected" : ""}`} onMouseEnter={() => setSelected(0)} onClick={() => choose(0)}>
              <span className="command-icon"><Icon name="plus" /></span>
              <span><strong>New document</strong><small>Upload a marksheet for extraction</small></span>
              <kbd>↵</kbd>
            </button>
          )}
          <div className="command-label">{query.trim() ? "MATCHING DOCUMENTS" : "YOUR DOCUMENTS"}</div>
          <AnimatePresence initial={false} mode="popLayout">
            {results.map((document, index) => {
              const row = index + offset;
              return (
                <motion.div key={document.id} layout initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}>
                  <Link
                    className={`command-row${selected === row ? " selected" : ""}`}
                    role="option"
                    aria-selected={selected === row}
                    to={`/documents/${document.id}`}
                    onMouseEnter={() => setSelected(row)}
                    onClick={onClose}
                  >
                    <span className="command-icon"><Icon name="file" /></span>
                    <span><strong>{document.filename}</strong><small>{statusLabel(document)}{isActive(document) ? ` · ${document.progress}` : ""}</small></span>
                    <span className={`command-status ${document.status}`} />
                  </Link>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {results.length === 0 && <p className="command-empty">No documents found. Try another name.</p>}
        </div>
        <footer className="command-footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>Esc</kbd> Close</span></footer>
      </div>
    </dialog>
  );
}
