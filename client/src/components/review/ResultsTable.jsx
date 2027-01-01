import { useEffect, useRef } from "react";
import Icon from "../Icon.jsx";
import { needsConfidenceCheck } from "./reviewRows.js";
import RowEditor from "./RowEditor.jsx";

const EMPTY_MESSAGES = {
  all: "Try a different roll number or change the filter.",
  review: "No rows currently need review.",
  confidence: "No rows are below the confidence threshold.",
};

const emptyMessage = (total, { query, filter }) => {
  if (!total) {
    return "Select the roll and marks columns on the source, then re-extract the page.";
  }
  return EMPTY_MESSAGES[query.trim() ? "all" : filter];
};

function ResultRow({ row, selected, disabled, onSelect, onVerify, onEdit }) {
  const low = needsConfidenceCheck(row);
  const tone = { "Needs review": "needs-review", Reviewed: "reviewed" }[row.status] ?? "";
  const name = `roll ${row.roll || "blank"}`;
  return (
    <tr
      data-row={row.id}
      tabIndex={0}
      aria-selected={selected}
      className={`${selected ? "selected" : ""}${low ? " low-confidence" : ""}`}
      onClick={() => onSelect(row)}
      onFocus={() => onSelect(row)}
      title="Double-click to edit"
      onDoubleClick={(event) =>
        onEdit(row, event.target.closest("td").cellIndex === 0 ? "roll" : "mark")
      }
    >
      <td>{row.roll || "—"}</td>
      <td>{row.mark || "—"}</td>
      <td>
        <span className={`row-status ${tone}`} title={row.issues.join("; ")}>
          {row.status}
        </span>
        {low && (
          <span
            className="confidence-chip"
            title={`OCR confidence ${row.confidence.toFixed(2)}`}
          >
            {Math.round(row.confidence * 100)}%
          </span>
        )}
      </td>
      <td>
        <button
          className={`row-verify${row.reviewed ? " done" : ""}`}
          disabled={disabled || row.reviewed}
          title={row.reviewed ? "This row is already reviewed" : "Mark this row reviewed (R)"}
          aria-label={row.reviewed ? "Already reviewed" : `Mark ${name} reviewed`}
          onClick={() => onVerify(row)}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Icon name="check" />
        </button>
      </td>
      <td>
        <button
          className="icon-button"
          aria-label={`Edit ${name}`}
          disabled={disabled}
          onClick={() => onEdit(row)}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Icon name="edit" />
        </button>
      </td>
    </tr>
  );
}

// Everything above the row detail: filters, sorting, search and the table.
// `editor` is { row, start } for the row that is edited in place, or null.
export default function ResultsTable({
  records,
  rows,
  selectedId,
  view,
  editor,
  page,
  disabled,
  searchRef,
  tableRef,
  onView,
  onSelect,
  onVerify,
  onEdit,
  onSave,
  onClose,
}) {
  const scroller = useRef(null);

  // Scrolls the table only, never the whole page.
  useEffect(() => {
    const box = scroller.current;
    const row = box.querySelector("tr.selected");
    if (!row) return;
    const header = box.querySelector("thead").offsetHeight;
    const top = row.offsetTop - header;
    const bottom = row.offsetTop + row.offsetHeight - box.clientHeight;
    if (box.scrollTop > top) box.scrollTop = top;
    else if (box.scrollTop < bottom) box.scrollTop = bottom;
  }, [selectedId]);

  const adding = Boolean(editor && !editor.row);
  useEffect(() => {
    if (adding) scroller.current.scrollTop = 0;
  }, [adding]);

  const rowEditor = (row) => (
    <RowEditor
      key={row?.id ?? "new"}
      row={row}
      page={page}
      start={editor.start}
      saving={disabled}
      onSave={(values, goOn) => onSave(row, values, goOn)}
      onClose={() => onClose(row)}
    />
  );

  const tabs = [
    ["all", "All rows", records.length],
    ["review", "Needs review", records.filter((row) => row.issues.length).length],
    ["confidence", "Low confidence", records.filter(needsConfidenceCheck).length],
  ];

  return (
    <>
      <div className="results-tools">
        <div className="filter-tabs">
          {tabs.map(([filter, label, count]) => (
            <button
              key={filter}
              className={`filter-tab${view.filter === filter ? " active" : ""}`}
              aria-pressed={view.filter === filter}
              onClick={() => onView({ filter })}
            >
              {label} <span>{count}</span>
            </button>
          ))}
        </div>
        <select
          className="sort-select"
          aria-label="Sort rows"
          value={view.sort}
          onChange={(event) => onView({ sort: event.target.value })}
        >
          <option value="source">Source order</option>
          <option value="confidence">Lowest confidence first</option>
        </select>
        <label className="search-field">
          <Icon name="search" />
          <input
            ref={searchRef}
            type="search"
            placeholder="Search roll number…"
            aria-label="Search roll number"
            value={view.query}
            onChange={(event) => onView({ query: event.target.value })}
          />
          <kbd>/</kbd>
        </label>
      </div>

      <div className="table-scroll" ref={scroller}>
        <table>
          <thead>
            <tr>
              <th>ROLL NUMBER</th>
              <th>MARKS</th>
              <th>STATUS</th>
              <th>REVIEW</th>
              <th aria-label="Edit" />
            </tr>
          </thead>
          <tbody ref={tableRef}>
            {adding && rowEditor(null)}
            {rows.map((row) =>
              row.id === editor?.row?.id ? (
                rowEditor(row)
              ) : (
                <ResultRow
                  key={row.id}
                  row={row}
                  selected={row.id === selectedId}
                  disabled={disabled}
                  onSelect={onSelect}
                  onVerify={onVerify}
                  onEdit={onEdit}
                />
              ),
            )}
          </tbody>
        </table>
        {!rows.length && !adding && (
          <div className="empty-rows">
            <span>
              <Icon name="search" />
            </span>
            <h3>No rows found</h3>
            <p>{emptyMessage(records.length, view)}</p>
          </div>
        )}
      </div>
      <div className="table-summary">
        <span>
          Showing {rows.length} of {records.length} rows
        </span>
        <span>
          <kbd>R</kbd> verifies and goes on, <kbd>F2</kbd> edits
        </span>
      </div>
    </>
  );
}
