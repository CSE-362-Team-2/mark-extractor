import { useState } from "react";
import { isActive } from "../utils/format.js";
import MarkCell from "./MarkCell.jsx";

const show = (value) => value ?? "—";
const mark = (slot) => (row) => show(row.marks[slot]?.text || (row.marks[slot] && "0"));

// Title, value and, for a mark that can be edited, its marksheet.
const COLUMNS = {
  viva: [["Total (100)", mark("viva"), "viva"]],
  lab: [
    ["Tutorial (60)", mark("tutorial"), "tutorial"],
    ["Final (40)", mark("final"), "final"],
    ["Total (100)", (row) => show(row.total)],
  ],
  theory: [
    ["Tutorial (40)", mark("tutorial"), "tutorial"],
    ["1st (60)", mark("examiner1"), "examiner1"],
    ["2nd (60)", mark("examiner2"), "examiner2"],
    ["Diff.", (row) => show(row.difference)],
    [
      "3rd (60)",
      (row) => (row.third_needed ? row.marks.examiner3?.text || "Needed" : ""),
      "examiner3",
    ],
    ["Average (60)", (row) => show(row.average)],
    ["Total (100)", (row) => show(row.total)],
  ],
};

// Names and calculated cells cannot be edited themselves. A double-click there
// edits the mark to the left, or the first one.
const editNearest = (event) => {
  const cell = event.target.closest("td");
  if (cell.dataset.mark) return;
  const marks = [...event.currentTarget.querySelectorAll("[data-mark]")];
  const nearest = marks.findLast(({ cellIndex }) => cellIndex < cell.cellIndex) ?? marks[0];
  nearest?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
};

// The same columns as the generated sheet. Works like a spreadsheet: one cell
// can be reached with Tab, and the arrow keys move between the marks.
export default function CourseResults({ type, rows, documents, onSave, onUpload }) {
  const [focused, setFocused] = useState(null);
  const columns = COLUMNS[type];

  const editable = (row, slot) => {
    if (!slot || (slot === "examiner3" && !row.third_needed)) return false;
    const document = documents.find((item) => item.slot === slot);
    return !document || !isActive(document);
  };
  const keys = rows.flatMap((row) =>
    columns
      .filter(([, , slot]) => editable(row, slot))
      .map(([, , slot]) => `${row.exam_roll} ${slot}`),
  );
  const tabStop = keys.includes(focused) ? focused : keys[0];
  const hasSheet = (slot) =>
    documents.some((document) => document.slot === slot && document.status === "ready");

  return (
    <div className="data-table result-table">
      <table>
        <thead>
          <tr>
            <th>Exam roll</th>
            <th>Class roll</th>
            <th>Name</th>
            {columns.map(([title]) => (
              <th key={title} className="number">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.exam_roll}
              className={row.third_needed ? "third-needed" : undefined}
              onDoubleClick={editNearest}
            >
              <td>{row.exam_roll}</td>
              <td>{row.class_roll}</td>
              <td>{row.name}</td>
              {columns.map(([title, value, slot]) => {
                if (!editable(row, slot)) {
                  return (
                    <td key={title} className="number">
                      {value(row)}
                    </td>
                  );
                }
                const key = `${row.exam_roll} ${slot}`;
                return (
                  <MarkCell
                    key={title}
                    label={`${title} of ${row.exam_roll}`}
                    text={row.marks[slot]?.text ?? ""}
                    tabIndex={key === tabStop ? 0 : -1}
                    onFocus={() => setFocused(key)}
                    onSave={(text) => onSave(slot, row.exam_roll, text)}
                    onUpload={hasSheet(slot) ? undefined : () => onUpload(slot)}
                  >
                    {value(row)}
                  </MarkCell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
