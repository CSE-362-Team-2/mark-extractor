import { Link, useParams } from "react-router";
import Icon from "../components/Icon.jsx";
import OpenPoints from "../components/OpenPoints.jsx";
import PageHeading from "../components/PageHeading.jsx";
import PageStatus from "../components/PageStatus.jsx";
import { semesterTitle } from "../utils/format.js";
import { useDownload } from "../utils/useDownload.js";
import { useResource } from "../utils/useResource.js";

export default function ResultsPage() {
  const { id } = useParams();
  return <ResultsView key={id} id={id} />;
}

function ResultsView({ id }) {
  const { data, error, reload } = useResource(`/api/semesters/${id}/results`);
  const { download, downloading } = useDownload();
  if (!data) return <PageStatus error={error} onRetry={() => reload()} />;

  const { semester, courses, rows, final } = data;
  const problems = [
    ...data.problems,
    ...courses.flatMap((course) => course.problems.map((problem) => ({ ...problem, course }))),
  ];
  const notices = courses.flatMap(({ code, notices: items }) =>
    items.map((notice) => `${code} ${notice}`),
  );
  const { year_of_study, semester_number, exam_year, batch } = semester;

  return (
    <>
      <Link className="back-link" to={`/semesters/${id}`}>
        <Icon name="chevron-left" />
        {semesterTitle(semester)}, batch {batch}
      </Link>
      <PageHeading
        eyebrow="RESULTS"
        title="CGPA"
        description={
          final
            ? "Every marksheet is uploaded and checked. The workbook is ready."
            : "Provisional until the open points below are resolved."
        }
      >
        <button
          className="button primary"
          disabled={!final || downloading}
          onClick={() =>
            download(
              `/api/semesters/${id}/export`,
              `results-${year_of_study}-${semester_number}-${exam_year}-batch-${batch}.xlsx`,
            )
          }
        >
          <Icon name="download" />
          {downloading ? "Preparing…" : "Download result workbook"}
        </button>
      </PageHeading>

      <OpenPoints problems={problems} notices={notices} />

      <div className="data-table result-table">
        <table>
          <thead>
            <tr>
              <th>Exam roll</th>
              <th>Class roll</th>
              <th>Name</th>
              {courses.map((course) => (
                <th key={course.id} className="number">
                  <Link to={`/courses/${course.id}`}>{course.code}</Link>
                  <small>{course.credit} cr.</small>
                </th>
              ))}
              <th className="number">CGPA</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.exam_roll}>
                <td>{row.exam_roll}</td>
                <td>{row.class_roll}</td>
                <td>{row.name}</td>
                {row.totals.map((total, index) => (
                  <td key={courses[index].id} className="number">
                    {total ?? "—"}
                  </td>
                ))}
                <td className="number cgpa">{row.cgpa?.toFixed(2) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
