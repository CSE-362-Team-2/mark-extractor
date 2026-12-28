import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AnimatePresence, motion } from "motion/react";
import { dateLabel, isActive, statusLabel, useDocuments } from "../context/documents.js";
import Icon from "./Icon.jsx";

export default function DocumentTable() {
  const { documents, loading, error, refresh, remove } = useDocuments();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const filtered = useMemo(() => documents.filter((document) => {
    const matchesName = document.filename.toLowerCase().includes(query.trim().toLowerCase());
    const matchesStatus = status === "all" || document.status === status;
    return matchesName && matchesStatus;
  }), [documents, query, status]);

  return (
    <section className="library-section" aria-labelledby="library-title">
      <div className="section-heading">
        <div>
          <h2 id="library-title">Your documents</h2>
          <p>Open a marksheet to review its rows or export it again.</p>
        </div>
        {documents.length > 0 && (
          <div className="library-tools">
            <label className="library-search">
              <Icon name="search" />
              <input
                aria-label="Search documents"
                placeholder="Find a document…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="ready">Ready</option>
              <option value="queued">Queued</option>
              <option value="processing">Processing</option>
              <option value="cancelling">Cancelling</option>
              <option value="error">Needs attention</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}{" "}
          <button className="text-button" onClick={refresh}>
            Try again
          </button>
        </p>
      )}
      {loading && (
        <div className="table-skeleton" role="status" aria-label="Loading documents">
          {Array.from({ length: 4 }, (_, index) => <span key={index} style={{ "--row": index }} />)}
        </div>
      )}
      {!loading && !error && !documents.length && (
        <p className="dialog-description">
          No documents yet. Add a marksheet to get started.
        </p>
      )}
      {!loading && documents.length > 0 && filtered.length === 0 && (
        <div className="library-empty">No documents match your search and filter.</div>
      )}
      {!loading && filtered.length > 0 && (
        <div className="data-table">
          <table>
            <thead>
              <tr>
                <th>Document</th>
                <th>Status</th>
                <th>Rows</th>
                <th>Need a look</th>
                <th>Added</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
              {filtered.map((document) => {
                const ready = document.status === "ready";
                return (
                  <motion.tr
                    key={document.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.2 }}
                  >
                    <td className="library-name">
                      <Link to={`/documents/${document.id}`}>{document.filename}</Link>
                    </td>
                    <td><span className={`status-badge status-${document.status}`}>{statusLabel(document)}</span></td>
                    <td>{ready ? document.row_count : "—"}</td>
                    <td>{ready ? document.review_count : "—"}</td>
                    <td>{dateLabel(document.created_at)}</td>
                    <td>
                      <button
                        className="icon-button"
                        aria-label={`Delete ${document.filename}`}
                        title={
                          isActive(document)
                            ? "Cancel the extraction before deleting"
                            : "Delete document"
                        }
                        disabled={isActive(document)}
                        onClick={() => remove(document)}
                      >
                        <Icon name="trash" />
                      </button>
                    </td>
                  </motion.tr>
                );
              })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
