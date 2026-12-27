import { createContext, useContext } from "react";

export const DocumentsContext = createContext(null);

// { documents, loading, error, refresh(), update(document), remove(document),
//   importFile(file), openUpload({ forceOcr }) }
// `remove` asks first and resolves to true when the document was deleted.
export const useDocuments = () => useContext(DocumentsContext);

export const isActive = (document) =>
  ["queued", "processing", "cancelling"].includes(document.status);

export const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export const statusLabel = (document) =>
  ({
    queued: "Waiting to extract",
    processing: "Extracting…",
    cancelling: "Cancelling…",
    cancelled: "Cancelled",
    error: "Needs attention",
    ready: "Ready",
  })[document.status] ?? document.status;

export const dateLabel = (value) => {
  const date = new Date(value);
  const day = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return `${day} at ${time}`;
};
