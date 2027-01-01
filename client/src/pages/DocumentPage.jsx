import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api/client.js";
import ExtractionProgress from "../components/ExtractionProgress.jsx";
import Icon from "../components/Icon.jsx";
import PageHeading from "../components/PageHeading.jsx";
import ReviewWorkspace from "../components/review/ReviewWorkspace.jsx";
import { useConfirm, useToast } from "../context/feedback.js";
import { useSemesters } from "../context/semesters.js";
import { dateLabel, isActive, plural } from "../utils/format.js";
import { useDownload } from "../utils/useDownload.js";

const POLL_MS = 2000;
const SLOT_LABELS = {
  viva: "Viva",
  tutorial: "Tutorial",
  final: "Final",
  examiner1: "1st Examiner",
  examiner2: "2nd Examiner",
  examiner3: "3rd Examiner",
};

// The key starts every document with a clean state.
export default function DocumentPage() {
  const { id } = useParams();
  return <DocumentView key={id} id={id} />;
}

function DocumentView({ id }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { download } = useDownload();
  const { setOpenCourse } = useSemesters();
  const [document, setDocument] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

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
        setDocument(data.document);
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

  // Selects the course in the sidebar.
  const courseId = document?.course_id;
  useEffect(() => {
    if (!courseId) return undefined;
    setOpenCourse(courseId);
    return () => setOpenCourse(null);
  }, [courseId, setOpenCourse]);

  const cancel = async () => {
    try {
      const data = await api(`/api/documents/${id}/cancel`, { method: "POST" });
      setDocument(data.document);
    } catch (err) {
      toast(err.message, { error: true });
    }
  };

  const removeDocument = async () => {
    const accepted = await confirm({
      title: "Delete this marksheet?",
      message:
        "This deletes its uploaded copy and your corrections from Result Desk. Your original file is not changed.",
      label: "Delete marksheet",
      danger: true,
    });
    if (!accepted) return;
    try {
      await api(`/api/documents/${id}`, { method: "DELETE" });
    } catch (err) {
      toast(err.message, { error: true });
      return;
    }
    toast("Marksheet deleted.");
    // Tells the review workspace not to ask about unsaved column selections.
    navigate(`/courses/${document.course_id}`, { state: { deleted: true } });
  };

  if (!document) {
    return (
      <>
        <PageHeading eyebrow="REVIEW" title={error ? "Marksheet unavailable" : "Loading…"} />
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
  const { course, course_id } = document;
  const methods = [...new Set(document.pages.map((page) => page.method))].join(" + ");
  return (
    <>
      <Link className="back-link" to={`/courses/${course_id}`}>
        <Icon name="chevron-left" />
        {course.code}: {course.name}
      </Link>
      <PageHeading
        eyebrow={`${SLOT_LABELS[document.slot].toUpperCase()} · OUT OF ${document.max_mark}`}
        title={document.filename}
        description={
          ready
            ? `${plural(document.page_count, "page")} · ${methods} · Added ${dateLabel(document.created_at)}`
            : `Added ${dateLabel(document.created_at)}`
        }
      >
        {ready && (
          <div className="document-actions">
            <button
              className="button square"
              aria-label="Delete marksheet"
              title="Delete marksheet"
              onClick={removeDocument}
            >
              <Icon name="trash" />
            </button>
            <button
              className="button secondary"
              onClick={() => download(`/api/documents/${id}/source`, document.filename)}
            >
              <Icon name="file" />
              Original file
            </button>
            <Link className="button primary" to={`/courses/${course_id}`}>
              <Icon name="check" />
              Done
            </Link>
          </div>
        )}
      </PageHeading>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {ready ? (
        <ReviewWorkspace document={document} onChange={setDocument} />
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
