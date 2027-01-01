import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Link, useNavigate } from "react-router";
import { useSemesters } from "../context/semesters.js";
import { semesterTitle } from "../utils/format.js";
import Icon from "./Icon.jsx";

export default function CommandPalette({ open, onClose }) {
  const { semesters } = useSemesters();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef(null);
  const dialog = useRef(null);
  const navigate = useNavigate();

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return semesters
      .flatMap((semester) => {
        const title = `${semesterTitle(semester)}, batch ${semester.batch}`;
        const detail = `Examination ${semester.exam_year}`;
        return [
          { to: `/semesters/${semester.id}`, title, detail, icon: "folder" },
          ...semester.courses.map(({ id, code, name }) => ({
            to: `/courses/${id}`,
            title: `${code}: ${name}`,
            detail: title,
            icon: "table",
          })),
        ];
      })
      .filter((item) => {
        const text = `${item.title} ${item.detail}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .slice(0, 8);
  }, [semesters, query]);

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

  const lastRow = Math.max(results.length - 1, 0);

  const choose = (row) => {
    if (!results[row]) return;
    navigate(results[row].to);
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
            placeholder="Search semesters and courses…"
            aria-label="Search semesters and courses"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="command-results" role="listbox" aria-label="Semesters and courses">
          <div className="command-label">{query.trim() ? "MATCHES" : "SEMESTERS AND COURSES"}</div>
          <AnimatePresence initial={false} mode="popLayout">
            {results.map((item, row) => (
              <motion.div key={item.to} layout initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}>
                <Link
                  className={`command-row${selected === row ? " selected" : ""}`}
                  role="option"
                  aria-selected={selected === row}
                  to={item.to}
                  onMouseEnter={() => setSelected(row)}
                  onClick={onClose}
                >
                  <span className="command-icon"><Icon name={item.icon} /></span>
                  <span><strong>{item.title}</strong><small>{item.detail}</small></span>
                </Link>
              </motion.div>
            ))}
          </AnimatePresence>
          {results.length === 0 && <p className="command-empty">Nothing found. Try a course code, a name or a batch.</p>}
        </div>
        <footer className="command-footer"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>Esc</kbd> Close</span></footer>
      </div>
    </dialog>
  );
}
