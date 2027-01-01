const show = (value) => value ?? "—";
const mark = (slot) => (row) => show(row.marks[slot]?.text || (row.marks[slot] && "0"));

const COLUMNS = {
  viva: [["Total (100)", (row) => show(row.total)]],
  lab: [
    ["Tutorial (60)", mark("tutorial")],
    ["Final (40)", mark("final")],
    ["Total (100)", (row) => show(row.total)],
  ],
  theory: [
    ["Tutorial (40)", mark("tutorial")],
    ["1st (60)", mark("examiner1")],
    ["2nd (60)", mark("examiner2")],
    ["Diff.", (row) => show(row.difference)],
    ["3rd (60)", (row) => (row.third_needed ? row.marks.examiner3?.text || "Needed" : "")],
    ["Average (60)", (row) => show(row.average)],
    ["Total (100)", (row) => show(row.total)],
  ],
};

// The same columns as the generated sheet.
export default function CourseResults({ type, rows }) {
  const columns = COLUMNS[type];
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
            <tr key={row.exam_roll} className={row.third_needed ? "third-needed" : undefined}>
              <td>{row.exam_roll}</td>
              <td>{row.class_roll}</td>
              <td>{row.name}</td>
              {columns.map(([title, value]) => (
                <td key={title} className="number">
                  {value(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
