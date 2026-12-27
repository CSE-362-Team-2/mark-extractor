import { useEffect, useRef, useState } from "react";
import { apiBlob } from "../api/client.js";
import { useDocuments } from "../context/documents.js";
import { useToast } from "../context/feedback.js";
import Icon from "./Icon.jsx";

export default function DocumentMenu({ document: item, onRemove }) {
  const { openUpload } = useDocuments();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const container = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (event.key === "Escape" || (event.type === "click" && !container.current.contains(event.target)))
        setOpen(false);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  const downloadSource = async () => {
    try {
      const url = URL.createObjectURL(await apiBlob(`/api/documents/${item.id}/source`));
      const link = document.createElement("a");
      link.href = url;
      link.download = item.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      toast(err.message, { error: true });
    }
  };

  const choose = (action) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="menu-container" ref={container}>
      <button
        className="button square"
        aria-label="More document actions"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className="dropdown">
          <button onClick={choose(downloadSource)}>
            <Icon name="file" />
            Download original
          </button>
          <button onClick={choose(() => openUpload({ forceOcr: true }))}>
            <Icon name="scan" />
            Upload with image OCR
          </button>
          <hr />
          <button className="danger-text" onClick={choose(onRemove)}>
            <Icon name="trash" />
            Delete document
          </button>
        </div>
      )}
    </div>
  );
}
