import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api/client.js";
import CourseDialog from "../components/CourseDialog.jsx";
import CourseResults from "../components/CourseResults.jsx";
import Icon from "../components/Icon.jsx";
import OpenPoints from "../components/OpenPoints.jsx";
import PageHeading from "../components/PageHeading.jsx";
import PageStatus from "../components/PageStatus.jsx";
import SlotCard from "../components/SlotCard.jsx";
import UploadDialog from "../components/UploadDialog.jsx";
import { useConfirm, useToast } from "../context/feedback.js";
import { useSemesters } from "../context/semesters.js";
import { COURSE_TYPES, isActive, plural, semesterTitle } from "../utils/format.js";
import { useDownload } from "../utils/useDownload.js";
import { useResource } from "../utils/useResource.js";

export default function CoursePage() {
  const { id } = useParams();
  return <CourseView key={id} id={id} />;
}

function CourseView({ id }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { refresh } = useSemesters();
  const { download, downloading } = useDownload();
  const { data, error, reload } = useResource(`/api/courses/${id}`, ({ documents }) =>
    documents.some(isActive),
  );
  const [upload, setUpload] = useState(null); // { slot, file } or null
  const [editing, setEditing] = useState(false);
  const saves = useRef(Promise.resolve()); // one after the other
  const versions = useRef({}); // newer than `data` while the page reloads

  if (!data) return <PageStatus error={error} onRetry={() => reload()} />;
  const { course, semester, slots, documents, result } = data;
  const documentOf = (slot) => documents.find((document) => document.slot === slot.id);
  const waiting = result.rows.filter((row) => row.third_needed && row.average === null).length;
  const complete = !result.problems.length;

  const saveMark = (slot, examRoll, mark) => {
    const { id: sheet, version } = documentOf({ id: slot });
    const save = async () => {
      try {
        const saved = await api(`/api/documents/${sheet}/marks/${encodeURIComponent(examRoll)}`, {
          method: "PUT",
          body: { mark, version: Math.max(version, versions.current[sheet] ?? 0) },
        });
        versions.current[sheet] = saved.document.version;
      } catch (err) {
        if (err.status !== 409) throw err;
        await reload();
        throw new Error(
          "This marksheet changed in the meantime, so your mark was not saved. The latest marks are loaded now.",
          { cause: err },
        );
      }
      await reload();
    };
    const result = saves.current.then(save);
    saves.current = result.catch(() => {});
    return result;
  };

  const removeSheet = async (slot, document) => {
    const accepted = await confirm({
      title: `Delete the ${slot.label} marksheet?`,
      message: `This deletes ${document.filename} and your corrections from Result Desk. Your original file is not changed.`,
      label: "Delete marksheet",
      danger: true,
    });
    if (!accepted) return;
    try {
      await api(`/api/documents/${document.id}`, { method: "DELETE" });
      toast("Marksheet deleted.");
    } catch (err) {
      toast(err.message, { error: true });
    }
    reload();
  };

  const removeCourse = async () => {
    const accepted = await confirm({
      title: `Delete ${course.code}?`,
      message: "This deletes the course and its uploaded marksheets. It cannot be undone.",
      label: "Delete course",
      danger: true,
    });
    if (!accepted) return;
    try {
      await api(`/api/courses/${id}`, { method: "DELETE" });
    } catch (err) {
      toast(err.message, { error: true });
      return;
    }
    toast(`${course.code} deleted.`);
    refresh();
    navigate(`/semesters/${semester.id}`);
  };

  return (
    <>
      <Link className="back-link" to={`/semesters/${semester.id}`}>
        <Icon name="chevron-left" />
        {semesterTitle(semester)}, batch {semester.batch}
      </Link>
      <PageHeading
        eyebrow={`${COURSE_TYPES[course.type].toUpperCase()} · ${plural(course.credit, "credit").toUpperCase()}`}
        title={`${course.code}: ${course.name}`}
      >
        <button className="button secondary" onClick={() => setEditing(true)}>
          <Icon name="edit" />
          Edit
        </button>
        <button
          className="button primary"
          disabled={!complete || downloading}
          title={complete ? undefined : "Resolve the open points first"}
          onClick={() => download(`/api/courses/${id}/export`, `${course.code}-results.xlsx`)}
        >
          <Icon name="download" />
          Download sheet
        </button>
      </PageHeading>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <div className="slot-grid">
        {slots.map((slot) => {
          const document = documentOf(slot);
          const needed = slot.optional && waiting > 0 && !document;
          return (
            <SlotCard
              key={slot.id}
              slot={slot}
              document={document}
              needed={needed && `Needed for ${plural(waiting, "student")}`}
              onUpload={(file) => setUpload({ slot, file })}
              onTemplate={() =>
                download(
                  `/api/courses/${id}/template/${slot.id}`,
                  `${course.code}-${slot.id}-template.xlsx`,
                )
              }
              onDelete={() => removeSheet(slot, document)}
            />
          );
        })}
      </div>

      <OpenPoints problems={result.problems} notices={result.notices} />

      <section className="page-section" aria-labelledby="result-title">
        <div className="section-heading">
          <div>
            <h2 id="result-title">Result sheet</h2>
            <p>
              {complete ? "Complete." : "Provisional until the open points are resolved."}
              {course.type === "theory" &&
                " A 3rd examiner is needed when the first two differ by more than 12."}{" "}
              Double-click a mark to edit it.
            </p>
          </div>
        </div>
        <CourseResults
          type={course.type}
          rows={result.rows}
          documents={documents}
          onSave={saveMark}
          onUpload={(id) => setUpload({ slot: slots.find((slot) => slot.id === id) })}
        />
      </section>

      <div className="danger-zone">
        <button className="text-button danger-text" onClick={removeCourse}>
          <Icon name="trash" />
          Delete course
        </button>
      </div>

      {upload && (
        <UploadDialog
          course={course}
          slot={upload.slot}
          file={upload.file}
          existing={documentOf(upload.slot)}
          onClose={() => setUpload(null)}
          onUploaded={() => {
            setUpload(null);
            toast("Marksheet uploaded. It is being read now.");
            reload();
          }}
        />
      )}
      {editing && (
        <CourseDialog
          course={course}
          hasFiles={documents.length > 0}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            toast("Course saved.");
            reload();
            refresh();
          }}
        />
      )}
    </>
  );
}
