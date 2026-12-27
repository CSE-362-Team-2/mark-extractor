import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api/client.js";
import DocumentMenu from "../components/DocumentMenu.jsx";
import ExtractionProgress from "../components/ExtractionProgress.jsx";
import Icon from "../components/Icon.jsx";
import PageHeading from "../components/PageHeading.jsx";
import ReviewWorkspace from "../components/review/ReviewWorkspace.jsx";
import { dateLabel, isActive, plural, useDocuments } from "../context/documents.js";
import { useToast } from "../context/feedback.js";

const POLL_MS = 2000;

// The key starts every document with a clean state.
export default function DocumentPage() {
  const { id } = useParams();
  return <DocumentView key={id} id={id} />;
}

function DocumentView({ id }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { update, remove, openUpload } = useDocuments();
  const [document, setDocument] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const show = (next) => {
    setDocument(next);
    update(next);
  };
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  });

  // Poll while the extraction is active; stop when it ends or on unmount.
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    let wasActive = false;
    const load = async () => {
      try {
        const data = await api(`/api/documents/${id}`, { signal: controller.signal });
        // The answer may arrive just as the page is closed.
        if (controller.signal.aborted) return;
        showRef.current(data.document);
        setError("");
        if (isActive(data.document)) {
          wasActive = true;
          timer = setTimeout(load, POLL_MS);
        } else if (wasActive && data.document.status === "ready") {
          toast(`Extracted ${plural(data.document.row_count, "row")}. Your review is ready.`);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err.message);
        // The extraction goes on without us, so keep asking.
        if (wasActive && err.status !== 404) timer = setTimeout(load, POLL_MS);
      }
    };
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, attempt, toast]);

  const cancel = async () => {
    try {
      const data = await api(`/api/documents/${id}/cancel`, { method: "POST" });
      show(data.document);
    } catch (err) {
      toast(err.message, { error: true });
    }
  };

  const removeDocument = async () => {
    // Tells the review workspace not to ask about unsaved column selections.
    if (await remove(document)) navigate("/", { state: { deleted: true } });
  };

  if (!document) {
    return (
      <>
        <PageHeading eyebrow="REVIEW" title={error ? "Document unavailable" : "Loading…"} />
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button className="button secondary" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
      </>
    );
  }

  const ready = document.status === "ready";
  const methods = [...new Set(document.pages.map((page) => page.method))].join(" + ");
  return (
    <>
      <PageHeading
        eyebrow={ready ? "YOUR MARKSHEET WORKSPACE" : "EXTRACTION"}
        title={document.filename}
        description={
          ready
            ? `${plural(document.page_count, "page")} · ${methods} · Added ${dateLabel(document.created_at)}`
            : `Added ${dateLabel(document.created_at)}`
        }
      >
        <button className="button secondary" onClick={() => openUpload()}>
          <Icon name="plus" />
          New document
        </button>
        {ready && (
          <div className="document-actions">
            <Link className="button primary" to={`/documents/${id}/export`}>
              <Icon name="download" />
              Export
            </Link>
            <DocumentMenu document={document} onRemove={removeDocument} />
          </div>
        )}
      </PageHeading>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {ready ? (
        <ReviewWorkspace document={document} onChange={show} />
      ) : (
        <ExtractionProgress
          document={document}
          onCancel={cancel}
          onRemove={removeDocument}
        />
      )}
    </>
  );
}
