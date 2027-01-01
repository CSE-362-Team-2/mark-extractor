import { Link } from "react-router";
import { isActive } from "../utils/format.js";
import PointField from "./fx/PointField.jsx";
import { motion } from "motion/react";

const describe = ({ status, error }) => {
  if (status === "error") {
    return {
      badge: "LET’S TAKE ANOTHER LOOK",
      title: "We couldn’t read this file",
      note: /password/i.test(error)
        ? "Upload the file again from the course page and enter its password."
        : "Try a clear, upright scan, or an Excel file. Your original file has not been changed.",
    };
  }
  if (status === "cancelled") {
    return {
      badge: "EXTRACTION STOPPED",
      title: "Extraction cancelled",
      note: "You can upload it again from the course page.",
    };
  }
  return {
    badge: "WORKING ON IT",
    title: status === "queued" ? "Your marksheet is in line" : "Reading your marksheet",
    note: "You can leave this page. Reading goes on, and the course page shows when it is ready.",
  };
};

// Every state of a document before it can be reviewed.
export default function ExtractionProgress({ document, onCancel, onRemove }) {
  const { status } = document;
  const active = isActive(document);
  const { badge, title, note } = describe(document);

  return (
    <section className={`progress-panel progress-${status}`} aria-live="polite">
      <div className="progress-visual" aria-hidden="true">
        <PointField shape={status === "ready" ? "tick" : "sheet"} scan={active} alert={status === "error"} count={900} />
        <motion.div className="progress-orbit orbit-one" animate={active ? { rotate: 360 } : { rotate: 0 }} transition={{ duration: 22, repeat: active ? Infinity : 0, ease: "linear" }} />
        <motion.div className="progress-orbit orbit-two" animate={active ? { rotate: -360 } : { rotate: 0 }} transition={{ duration: 31, repeat: active ? Infinity : 0, ease: "linear" }} />
      </div>
      <div className="progress-copy">
        <motion.div className="small-pill" layout>{badge}</motion.div>
        <motion.h2 key={title} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>{title}</motion.h2>
        {status !== "cancelled" && <p className="progress-message">{document.error || document.progress}</p>}
        {active && (
          <div className="progress-track" role="progressbar" aria-label="Extraction in progress">
            <motion.span initial={{ x: "-100%" }} animate={{ x: ["-100%", "250%"] }} transition={{ duration: 1.65, repeat: Infinity, ease: "easeInOut" }} />
          </div>
        )}
        <p className="progress-note">{note}</p>
        <div className="progress-actions">
          {active ? (
            <button
              className="button secondary"
              disabled={document.status === "cancelling"}
              onClick={onCancel}
            >
              {document.status === "cancelling" ? "Stopping…" : "Cancel extraction"}
            </button>
          ) : (
            <>
              <Link className="button secondary" to={`/courses/${document.course_id}`}>
                Back to the course
              </Link>
              <button className="text-button danger-text" onClick={onRemove}>
                Delete marksheet
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
