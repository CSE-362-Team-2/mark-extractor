import { useDownload } from "../utils/useDownload.js";
import Icon from "./Icon.jsx";

export default function StudentListField() {
  const { download, downloading } = useDownload();
  return (
    <div className="file-field">
      <label>
        Student list
        <input type="file" name="file" accept=".xlsx,.csv" required />
      </label>
      <small>
        Excel or CSV with the columns Class Roll, Exam Roll and Name.{" "}
        <button
          type="button"
          className="text-button"
          disabled={downloading}
          onClick={() => download("/api/semesters/template", "students-template.xlsx")}
        >
          <Icon name="download" />
          Download template
        </button>
      </small>
    </div>
  );
}
