import { NavLink } from "react-router";
import { AnimatePresence, motion } from "motion/react";
import { isActive, plural, statusLabel, useDocuments } from "../context/documents.js";
import Icon from "./Icon.jsx";

const indicator = (document) => {
  if (document.status === "error") return "error";
  if (document.status === "cancelled") return "cancelled";
  if (isActive(document)) return "processing";
  return document.review_count ? "review" : "";
};

const subtitle = (document) =>
  document.status === "ready"
    ? `${plural(document.row_count, "row")} · ${plural(document.page_count, "page")}`
    : statusLabel(document);

export default function RecentDocuments() {
  const { documents, openUpload } = useDocuments();
  return (
    <>
      <div className="recent-heading">
        <span>RECENT DOCUMENTS</span>
        <button
          className="icon-button"
          aria-label="Add a document"
          onClick={() => openUpload()}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="recent-list">
        {!documents.length && (
          <div className="sidebar-empty">Your marksheets will appear here.</div>
        )}
        <AnimatePresence initial={false}>
          {documents.slice(0, 15).map((document, index) => (
            <motion.div
              key={document.id}
              layout
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12, height: 0, marginBottom: 0 }}
              transition={{ duration: 0.22, delay: Math.min(index * 0.025, 0.2) }}
            >
              <NavLink
                to={`/documents/${document.id}`}
                title={document.filename}
                className={({ isActive: current }) =>
                  `recent-item${current ? " current" : ""}`
                }
              >
                <span className="recent-file-icon">
                  <Icon name="file" />
                </span>
                <span className="recent-text">
                  <strong>{document.filename}</strong>
                  <small>{subtitle(document)}</small>
                </span>
                <span className={`recent-indicator ${indicator(document)}`} />
              </NavLink>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}
