import { useState } from "react";
import { Link } from "react-router";
import { isActive, plural } from "../utils/format.js";
import Icon from "./Icon.jsx";

const stateOf = (document, optional) => {
  if (!document) return ["empty", optional ? "Only if needed" : "Not uploaded"];
  if (isActive(document)) return ["processing", document.progress];
  if (document.status === "error") return ["error", document.error];
  if (document.status === "cancelled") return ["cancelled", "Reading was cancelled"];
  if (document.review_count) return ["review", `${plural(document.review_count, "row")} to check`];
  return ["ready", "Ready"];
};

// One marksheet of a course. A file can be dropped on the card.
export default function SlotCard({ slot, document, needed, onUpload, onTemplate, onDelete }) {
  const [over, setOver] = useState(false);
  const [kind, text] = needed ? ["review", needed] : stateOf(document, slot.optional);
  const active = document && isActive(document);

  return (
    <article
      className={`slot-card slot-${kind}${over ? " drop" : ""}`}
      aria-label={`${slot.label} marksheet`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files") || active) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (active || !event.dataTransfer.files.length) return;
        event.preventDefault();
        setOver(false);
        onUpload(event.dataTransfer.files[0]);
      }}
    >
      <header>
        <h3>{slot.label}</h3>
        <span>{slot.max_mark} marks</span>
        {document && !active && (
          <button
            className="icon-button"
            aria-label={`Delete the ${slot.label} marksheet`}
            onClick={onDelete}
          >
            <Icon name="trash" />
          </button>
        )}
      </header>
      <p className="slot-state" role="status">
        <i aria-hidden="true" />
        {text}
      </p>
      {document && (
        <p className="slot-file">
          {document.filename}
          {document.status === "ready" && ` · ${plural(document.row_count, "row")}`}
        </p>
      )}
      <footer>
        {document?.status === "ready" || active ? (
          <Link className="button small primary" to={`/documents/${document.id}`}>
            {active ? "Show progress" : "Review"}
          </Link>
        ) : (
          <button className="button small primary" onClick={() => onUpload()}>
            <Icon name="upload" />
            Upload
          </button>
        )}
        {document?.status === "ready" && (
          <button className="text-button" onClick={() => onUpload()}>
            Replace
          </button>
        )}
        <button className="text-button" onClick={onTemplate}>
          <Icon name="download" />
          Template
        </button>
      </footer>
    </article>
  );
}
