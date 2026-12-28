import { useEffect, useRef } from "react";
import FileButton from "./FileButton.jsx";
import Icon from "./Icon.jsx";

// Opened through useDocuments().openUpload().
export default function UploadDialog({
  forceOcr,
  password,
  uploading,
  error,
  onChange,
  onFile,
  onClose,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="upload-title"
      onCancel={(event) => {
        // The hidden file input also fires a cancel event, which bubbles here.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!uploading) onClose();
      }}
    >
      <div className="dialog-icon">
        <Icon name="upload" />
      </div>
      {uploading ? (
        <div role="status">
          <h2 id="upload-title">Bringing in your marksheet</h2>
          <p className="dialog-description">Uploading {uploading}…</p>
          <div className="indeterminate">
            <span />
          </div>
        </div>
      ) : (
        <>
          <button
            className="icon-button dialog-close"
            aria-label="Close upload dialog"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
          <h2 id="upload-title">Bring in a marksheet</h2>
          <p className="dialog-description">
            Choose a PDF or image. Its rolls and marks will be extracted for you to review.
          </p>
          <label className="checkbox-option">
            <input
              type="checkbox"
              checked={forceOcr}
              onChange={(event) => onChange({ forceOcr: event.target.checked })}
            />
            <span>
              Use image OCR even if the PDF contains text
              <small>Useful for PDFs with an incorrect hidden text layer.</small>
            </span>
          </label>
          <label className="password-field">
            PDF password (only if protected)
            <input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(event) => onChange({ password: event.target.value })}
            />
          </label>
          <p className="dialog-note">
            Up to 50 MB · 50 pages · PDF, PNG, JPG, TIFF, BMP, WebP
          </p>
          {error && <p className="form-error upload-error" role="alert">{error}</p>}
          <FileButton icon="folder" className="full-width" onFile={onFile} />
        </>
      )}
    </dialog>
  );
}
