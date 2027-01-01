import { useState } from "react";
import { api } from "../api/client.js";
import FormModal from "./FormModal.jsx";

const MARKS = {
  theory: "Tutorial 40 (CT and attendance) + final 60, marked by two or three examiners.",
  lab: "Tutorial 60 + final 40.",
  viva: "One mark out of 100.",
};

// Adds a course to the semester, or edits `course`.
export default function CourseDialog({ semesterId, course, hasFiles, onSaved, onClose }) {
  const [type, setType] = useState(course?.type ?? "theory");

  const save = async (form) => {
    // A disabled select is not part of the form data.
    const body = { ...Object.fromEntries(form), type };
    const data = course
      ? await api(`/api/courses/${course.id}`, { method: "PATCH", body })
      : await api(`/api/semesters/${semesterId}/courses`, { method: "POST", body });
    onSaved(data.course);
  };

  return (
    <FormModal
      icon="table"
      title={course ? "Edit course" : "Add a course"}
      submitLabel={course ? "Save changes" : "Add course"}
      onSubmit={save}
      onClose={onClose}
    >
      <div className="form-grid">
        <label>
          Course code
          <input name="code" required maxLength={20} placeholder="CSE-303" defaultValue={course?.code} />
        </label>
        <label>
          Credit
          <input
            name="credit"
            type="number"
            required
            min={0.25}
            max={20}
            step={0.25}
            defaultValue={course?.credit ?? 3}
          />
        </label>
        <label className="wide">
          Course name
          <input
            name="name"
            required
            maxLength={120}
            placeholder="Computer Graphics"
            defaultValue={course?.name}
          />
        </label>
        <label className="wide">
          Course type
          <select value={type} disabled={hasFiles} onChange={(event) => setType(event.target.value)}>
            <option value="theory">Theory</option>
            <option value="lab">Lab</option>
            <option value="viva">Viva</option>
          </select>
        </label>
      </div>
      <p className="dialog-note">
        {hasFiles ? "Delete the uploaded marksheets to change the course type." : MARKS[type]}
      </p>
    </FormModal>
  );
}
