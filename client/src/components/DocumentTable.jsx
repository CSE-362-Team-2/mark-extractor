import { Link } from "react-router";
import { dateLabel, isActive, statusLabel, useDocuments } from "../context/documents.js";
import Icon from "./Icon.jsx";

export default function DocumentTable() {
  const { documents, loading, error, refresh, remove } = useDocuments();

  return (
    <section className="library-section" aria-labelledby="library-title">
      <div className="section-heading">
        <div>
          <h2 id="library-title">Your documents</h2>
          <p>Open a marksheet to review its rows or export it again.</p>
        </div>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}{" "}
          <button className="text-button" onClick={refresh}>
            Try again
          </button>
        </p>
      )}
      {loading && <p role="status">Loading…</p>}
      {!loading && !error && !documents.length && (
        <p className="dialog-description">
          No documents yet. Add a marksheet to get started.
        </p>
      )}
      {documents.length > 0 && (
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
              {documents.map((document) => {
                const ready = document.status === "ready";
                return (
                  <tr key={document.id}>
                    <td className="library-name">
                      <Link to={`/documents/${document.id}`}>{document.filename}</Link>
                    </td>
                    <td>{statusLabel(document)}</td>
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
