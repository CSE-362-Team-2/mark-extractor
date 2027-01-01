import { useState } from "react";
import { api } from "../api/client.js";
import { useDownload } from "../utils/useDownload.js";
import FormModal from "./FormModal.jsx";
import Icon from "./Icon.jsx";

const MAX_BYTES = 50 * 1024 * 1024;

// Uploads the marksheet of one slot. `file` is set when it was dropped on the page.
export default function UploadDialog({ course, slot, existing, file, onUploaded, onClose }) {
  const [name, setName] = useState(file?.name ?? "");
  const { download, downloading } = useDownload();
  const isPdf = /\.pdf$/i.test(name);

  const upload = async (form) => {
    if (file) form.set("file", file);
    if (form.get("file").size > MAX_BYTES) {
      throw new Error("Choose a file smaller than 50 MB.");
    }
    if (existing) form.set("replace", "true");
    const data = await api(`/api/courses/${course.id}/documents/${slot.id}`, {
      method: "POST",
      body: form,
    });
    onUploaded(data.document);
  };

  return (
    <FormModal
      icon="upload"
      title={`${existing ? "Replace" : "Upload"} the ${slot.label} marksheet`}
      description={`${course.code} · marks out of ${slot.max_mark}. The sheet needs a column with the exam roll or class roll, and one with the total.`}
      submitLabel={existing ? "Replace marksheet" : "Upload marksheet"}
      onSubmit={upload}
      onClose={onClose}
    >
      {existing && (
        <p className="form-warning">
          This deletes {existing.filename} and every correction you made to it.
        </p>
      )}
      <div className="file-field">
        {file ? (
          <p>
            <strong>{file.name}</strong>
          </p>
        ) : (
          <label>
            Marksheet
            <input
              type="file"
              name="file"
              required
              accept=".xlsx,.csv,.pdf,.png,.jpg,.jpeg,.tif,.tiff,.bmp,.webp"
              onChange={(event) => setName(event.target.files[0]?.name ?? "")}
            />
          </label>
        )}
        <small>Excel, CSV, PDF, scan or photo · up to 50 MB and 50 pages</small>
      </div>
      {!file && (
        <button
          type="button"
          className="text-button template-link"
          disabled={downloading}
          onClick={() =>
            download(
              `/api/courses/${course.id}/template/${slot.id}`,
              `${course.code}-${slot.id}-template.xlsx`,
            )
          }
        >
          <Icon name="download" />
          Download the template
        </button>
      )}
      {isPdf && (
        <>
          <label className="checkbox-option">
            <input type="checkbox" name="force_ocr" value="true" />
            <span>
              Read the page images even if the PDF contains text
              <small>For scanned sheets whose hidden text is wrong.</small>
            </span>
          </label>
          <label className="password-field">
            PDF password (only if protected)
            <input type="password" name="password" autoComplete="off" />
          </label>
        </>
      )}
    </FormModal>
  );
}
