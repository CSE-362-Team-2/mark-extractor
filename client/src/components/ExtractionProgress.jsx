import { isActive, useDocuments } from "../context/documents.js";
import Icon from "./Icon.jsx";

const describe = ({ status, error }) => {
  if (status === "error") {
    return {
      badge: "LET’S TAKE ANOTHER LOOK",
      title: "We couldn’t read this file",
      note: /password/i.test(error)
        ? "Use the upload dialog again and enter the PDF password there."
        : "Try an upright, clear PDF or image. Your original file has not been changed.",
    };
  }
  if (status === "cancelled") {
    return {
      badge: "EXTRACTION STOPPED",
      title: "Extraction cancelled",
      note: "You can upload another document whenever you’re ready.",
    };
  }
  return {
    badge: "WORKING ON IT",
    title: status === "queued" ? "Your document is in line" : "Reading your marksheet",
    note: "You can leave this page open. Your document will appear here when it’s ready.",
  };
};

// Every state of a document before it can be reviewed.
export default function ExtractionProgress({ document, onCancel, onRemove }) {
  const { openUpload } = useDocuments();
  const active = isActive(document);
  const { badge, title, note } = describe(document);

  return (
    <section className="progress-panel" aria-live="polite">
      <div className="processing-symbol">
        <Icon name="scan-file" />
      </div>
      <div className="small-pill">{badge}</div>
      <h2>{title}</h2>
      <p>{document.error || document.progress}</p>
      {active && (
        <div className="indeterminate">
          <span />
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
            Cancel extraction
          </button>
        ) : (
          <>
            <button className="button secondary" onClick={() => openUpload()}>
              Choose another file
            </button>
            <button className="text-button danger-text" onClick={onRemove}>
              Remove document
            </button>
          </>
        )}
      </div>
    </section>
  );
}
