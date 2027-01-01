import { api } from "../api/client.js";
import FormModal from "./FormModal.jsx";
import StudentListField from "./StudentListField.jsx";

// Creates a semester with its student list, or edits the details of `semester`.
export default function SemesterDialog({ semester, onSaved, onClose }) {
  const save = async (form) => {
    const data = semester
      ? await api(`/api/semesters/${semester.id}`, {
          method: "PATCH",
          body: Object.fromEntries(form),
        })
      : await api("/api/semesters", { method: "POST", body: form });
    onSaved(data.semester);
  };

  return (
    <FormModal
      icon="folder"
      title={semester ? "Edit semester" : "New semester"}
      description={
        semester
          ? "These details appear in the title of every result sheet."
          : "Start with the semester and its students. You can add the courses next."
      }
      submitLabel={semester ? "Save changes" : "Create semester"}
      onSubmit={save}
      onClose={onClose}
    >
      <div className="form-grid">
        <label>
          Batch
          <input name="batch" required maxLength={20} placeholder="53" defaultValue={semester?.batch} />
        </label>
        <label>
          Exam year
          <input
            name="exam_year"
            type="number"
            required
            min={2000}
            max={2100}
            defaultValue={semester?.exam_year ?? new Date().getFullYear()}
          />
        </label>
        <label>
          Year
          <select name="year_of_study" defaultValue={semester?.year_of_study ?? 1}>
            <option value="1">1st year</option>
            <option value="2">2nd year</option>
            <option value="3">3rd year</option>
            <option value="4">4th year</option>
          </select>
        </label>
        <label>
          Semester
          <select name="semester_number" defaultValue={semester?.semester_number ?? 1}>
            <option value="1">1st semester</option>
            <option value="2">2nd semester</option>
          </select>
        </label>
      </div>
      {!semester && <StudentListField />}
    </FormModal>
  );
}
