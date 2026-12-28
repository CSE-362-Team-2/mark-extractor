import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api/client.js";
import Icon from "../components/Icon.jsx";
import UploadDialog from "../components/UploadDialog.jsx";
import { DocumentsContext, isActive } from "./documents.js";
import { useConfirm, useToast } from "./feedback.js";

const POLL_MS = 2000;
const MAX_BYTES = 50 * 1024 * 1024;
const EXTENSIONS = /\.(pdf|png|jpe?g|tiff?|bmp|webp)$/i;

// The user's document list, and uploading from any page.
export default function DocumentsProvider({ children }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // null when closed, otherwise { forceOcr, password, uploading: filename or "" }
  const [upload, setUpload] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const [dragging, setDragging] = useState(false);

  const load = useCallback(async (signal) => {
    try {
      const data = await api("/api/documents", { signal });
      setDocuments(data.documents);
      setError("");
    } catch (err) {
      if (signal?.aborted) return;
      setError(err.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api("/api/documents", { signal: controller.signal })
      .then((data) => {
        setDocuments(data.documents);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err.message);
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const active = documents.some(isActive);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = setInterval(() => load(controller.signal), POLL_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [active, load]);

  const importFile = async (file) => {
    if (!file || upload?.uploading) return;
    if (file.size > MAX_BYTES) {
      const message = "Choose a file smaller than 50 MB.";
      if (upload) setUploadError(message);
      else toast(message, { error: true });
      return;
    }
    if (!EXTENSIONS.test(file.name)) {
      const message = "Choose a PDF, PNG, JPEG, TIFF, BMP, or WebP file.";
      if (upload) setUploadError(message);
      else toast(message, { error: true });
      return;
    }
    const form = new FormData();
    form.set("file", file);
    form.set("force_ocr", String(upload?.forceOcr ?? false));
    if (upload?.password) form.set("password", upload.password);
    // A dropped file starts an upload without the dialog, so fill in its options.
    setUpload((current) => ({ forceOcr: false, password: "", ...current, uploading: file.name }));
    setUploadError("");
    try {
      const { document } = await api("/api/documents", { method: "POST", body: form });
      setDocuments((items) => [document, ...items]);
      navigate(`/documents/${document.id}`);
    } catch (err) {
      setUpload((current) => ({ ...current, uploading: "" }));
      setUploadError(err.message);
      return;
    }
    setUpload(null);
    setUploadError("");
  };

  // Files can be dropped anywhere, so the listeners stay on the window.
  const importRef = useRef(importFile);
  useEffect(() => {
    importRef.current = importFile;
  });
  useEffect(() => {
    const over = (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event) => {
      if (!event.relatedTarget) setDragging(false);
    };
    const drop = (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      importRef.current(event.dataTransfer.files[0]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const value = useMemo(
    () => ({
      documents,
      loading,
      error,
      refresh: () => load(),
      update: (document) =>
        setDocuments((items) =>
          items.map((item) => (item.id === document.id ? document : item)),
        ),
      remove: async (document) => {
        const accepted = await confirm({
          title: "Delete this document?",
          message:
            "This removes its uploaded copy and saved review from Result Desk. Your original file will not be changed.",
          label: "Delete document",
          danger: true,
        });
        if (!accepted) return false;
        try {
          await api(`/api/documents/${document.id}`, { method: "DELETE" });
        } catch (err) {
          toast(err.message, { error: true });
          return false;
        }
        setDocuments((items) => items.filter((item) => item.id !== document.id));
        toast("Document removed from this workspace.");
        return true;
      },
      importFile: (file) => importRef.current(file),
      openUpload: ({ forceOcr = false } = {}) => {
        setUploadError("");
        setUpload({ forceOcr, password: "", uploading: "" });
      },
    }),
    [documents, loading, error, load, confirm, toast],
  );

  return (
    <DocumentsContext value={value}>
      {children}
      {upload && (
        <UploadDialog
          {...upload}
          error={uploadError}
          onChange={(changes) => {
            setUploadError("");
            setUpload((current) => ({ ...current, ...changes }));
          }}
          onFile={importFile}
          onClose={() => {
            setUpload(null);
            setUploadError("");
          }}
        />
      )}
      <div className={dragging ? "is-dragging" : undefined}>
        <div className="global-drop">
          <span>
            <Icon name="upload" />
          </span>
          <h2>Drop to add your marksheet</h2>
          <p>We’ll read its rolls and marks for you.</p>
        </div>
      </div>
    </DocumentsContext>
  );
}
