import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api/client.js";
import CourseDialog from "../components/CourseDialog.jsx";
import FormModal from "../components/FormModal.jsx";
import Icon from "../components/Icon.jsx";
import PageHeading from "../components/PageHeading.jsx";
import PageStatus from "../components/PageStatus.jsx";
import SemesterDialog from "../components/SemesterDialog.jsx";
import StudentListField from "../components/StudentListField.jsx";
import { useConfirm, useToast } from "../context/feedback.js";
import { useSemesters } from "../context/semesters.js";
import { COURSE_TYPES, isActive, plural, semesterTitle } from "../utils/format.js";
import { useResource } from "../utils/useResource.js";

// The colour and the text of a marksheet in the course list.
const sheetState = (document, optional) => {
  if (!document) return optional ? ["optional", "only if needed"] : ["empty", "not uploaded"];
  if (isActive(document)) return ["processing", "being read"];
  if (document.status !== "ready") return ["error", "could not be read"];
  return document.review_count
    ? ["review", `${plural(document.review_count, "row")} to check`]
    : ["ready", "ready"];
};

function CourseRow({ course }) {
  return (
    <Link className="course-row" to={`/courses/${course.id}`}>
      <span className="course-code">{course.code}</span>
      <span className="course-name">
        <strong>{course.name}</strong>
        <small>
          {COURSE_TYPES[course.type]} · {plural(course.credit, "credit")}
        </small>
      </span>
      <span className="sheet-states">
        {course.slots.map((slot) => {
          const document = course.documents.find((item) => item.slot === slot.id);
          const [kind, text] = sheetState(document, slot.optional);
          return (
            <span key={slot.id} className={`sheet-chip sheet-${kind}`}>
              <i aria-hidden="true" />
              {slot.label}
              <small>{text}</small>
            </span>
          );
        })}
      </span>
      <Icon name="chevron-right" />
    </Link>
  );
}

export default function SemesterPage() {
  const { id } = useParams();
  return <SemesterView key={id} id={id} />;
}

function SemesterView({ id }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { refresh } = useSemesters();
  const { data, error, reload } = useResource(`/api/semesters/${id}`, ({ courses }) =>
    courses.some(({ documents }) => documents.some(isActive)),
  );
  const [dialog, setDialog] = useState(null); // "semester", "course", "students" or null

  if (!data) return <PageStatus error={error} onRetry={() => reload()} />;
  const { semester, students, courses } = data;

  const saved = (message) => {
    setDialog(null);
    toast(message);
    reload();
    refresh();
  };

  const remove = async () => {
    const accepted = await confirm({
      title: "Delete this semester?",
      message: `This deletes its student list, ${plural(courses.length, "course")} and every uploaded marksheet. It cannot be undone.`,
      label: "Delete semester",
      danger: true,
    });
    if (!accepted) return;
    try {
      await api(`/api/semesters/${id}`, { method: "DELETE" });
    } catch (err) {
      toast(err.message, { error: true });
      return;
    }
    toast("Semester deleted.");
    refresh();
    navigate("/");
  };

  return (
    <>
      <PageHeading
        eyebrow={`BATCH ${semester.batch} · EXAMINATION ${semester.exam_year}`}
        title={semesterTitle(semester)}
        description={`${plural(students.length, "student")} · ${plural(courses.length, "course")}`}
      >
        <button className="button secondary" onClick={() => setDialog("semester")}>
          <Icon name="edit" />
          Edit
        </button>
        <Link className="button primary" to={`/semesters/${id}/results`}>
          <Icon name="table" />
          Results & CGPA
        </Link>
      </PageHeading>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <section aria-labelledby="courses-title">
        <div className="section-heading">
          <div>
            <h2 id="courses-title">Courses</h2>
            <p>Open a course to upload and check its marksheets.</p>
          </div>
          <button className="button secondary" onClick={() => setDialog("course")}>
            <Icon name="plus" />
            Add course
          </button>
        </div>
        {courses.length ? (
          <div className="course-list">
            {courses.map((course) => (
              <CourseRow key={course.id} course={course} />
            ))}
          </div>
        ) : (
          <div className="library-empty">
            No courses yet. Add the theory, lab and viva courses of this semester.
          </div>
        )}
      </section>

      <section className="page-section" aria-labelledby="students-title">
        <div className="section-heading">
          <div>
            <h2 id="students-title">Students</h2>
            <p>Marks are matched to this list by exam roll, or by class roll.</p>
          </div>
          <button className="button secondary" onClick={() => setDialog("students")}>
            <Icon name="upload" />
            Replace list
          </button>
        </div>
        <details className="student-list">
          <summary>
            <Icon name="users" />
            Show {plural(students.length, "student")}
          </summary>
          <div className="data-table">
            <table>
              <thead>
                <tr>
                  <th>Class roll</th>
                  <th>Exam roll</th>
                  <th>Name</th>
                </tr>
              </thead>
              <tbody>
                {students.map((student) => (
                  <tr key={student.exam_roll}>
                    <td>{student.class_roll || "—"}</td>
                    <td>{student.exam_roll}</td>
                    <td>{student.name || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <div className="danger-zone">
        <button className="text-button danger-text" onClick={remove}>
          <Icon name="trash" />
          Delete semester
        </button>
      </div>

      {dialog === "semester" && (
        <SemesterDialog
          semester={semester}
          onClose={() => setDialog(null)}
          onSaved={() => saved("Semester saved.")}
        />
      )}
      {dialog === "course" && (
        <CourseDialog
          semesterId={id}
          onClose={() => setDialog(null)}
          onSaved={(course) => saved(`${course.code} added.`)}
        />
      )}
      {dialog === "students" && (
        <FormModal
          icon="users"
          title="Replace the student list"
          description="The rolls of every uploaded marksheet are checked against the new list. Your corrections stay."
          submitLabel="Replace list"
          onClose={() => setDialog(null)}
          onSubmit={async (form) => {
            await api(`/api/semesters/${id}/students`, { method: "PUT", body: form });
            saved("Student list replaced.");
          }}
        >
          <StudentListField />
        </FormModal>
      )}
    </>
  );
}
