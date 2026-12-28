import { useEffect, useRef, useState } from "react";
import { Link, useBlocker } from "react-router";
import { api } from "../../api/client.js";
import { useConfirm, useToast } from "../../context/feedback.js";
import Icon from "../Icon.jsx";
import { withCandidate, withRegion } from "./layouts.js";
import ResultsTable from "./ResultsTable.jsx";
import { matches, rowAfterKey, sortRows } from "./reviewRows.js";
import RowDetail from "./RowDetail.jsx";
import RowEditor from "./RowEditor.jsx";
import SourcePanel from "./SourcePanel.jsx";
import StatsBar from "./StatsBar.jsx";
import { usePageImage } from "./usePageImage.js";
import { useReviewShortcuts } from "./useReviewShortcuts.js";
import ValidationSettings from "./ValidationSettings.jsx";

const saveState = (saving, hasDrafts) => {
  if (saving) return "Saving changes…";
  return hasDrafts ? "Apply your column selections to update results" : "All changes saved";
};

// Props: document (DocumentDetail, ready) and onChange(document) after each change.
export default function ReviewWorkspace({ document, onChange }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { pages, records } = document;

  const [pageNumber, setPageNumber] = useState(1);
  const [pickedId, setPickedId] = useState(null);
  const [view, setView] = useState({ query: "", filter: "all", sort: "source" });
  // Column selections that are not applied yet: { [page number]: layout }
  const [drafts, setDrafts] = useState({});
  const [drawing, setDrawing] = useState(null); // "roll", "mark" or null
  const [editor, setEditor] = useState(null); // { row } (null for a new row) or null
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const search = useRef(null);
  const table = useRef(null);

  const page = pages.find(({ number }) => number === pageNumber) ?? pages[0];
  const draft = drafts[page.number];
  const layout = draft ?? page.layout;
  const hasDrafts = Object.keys(drafts).length > 0;
  const selected =
    records.find(({ id }) => id === pickedId) ??
    records.find((row) => row.page === page.number);
  const sorted = sortRows(records, view.sort);
  const visible = sorted.filter((row) => matches(row, view));
  const image = usePageImage(document.id, page.number);

  // Leaving would lose the column selections. Deleting the document is fine.
  const blocker = useBlocker(
    ({ nextLocation }) => hasDrafts && !nextLocation.state?.deleted,
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    confirm({
      title: "Discard column selections?",
      message:
        "Your row edits are already saved. These column selections have not been applied yet.",
      label: "Discard selections",
    }).then((accepted) => (accepted ? blocker.proceed() : blocker.reset()));
  }, [blocker, confirm]);

  const select = (row) => {
    setPickedId(row.id);
    if (row.page === page.number) return;
    setPageNumber(row.page);
    setDrawing(null);
  };

  const showPage = (number) => {
    setPageNumber(number);
    setPickedId(null);
    setDrawing(null);
  };

  // Resolves to the updated document, or null while another change is saved.
  const send = async (path, method, body, message) => {
    if (busy.current) return null;
    busy.current = true;
    setSaving(true);
    const url = `/api/documents/${document.id}`;
    try {
      const data = await api(`${url}/${path}`, {
        method,
        body: { ...body, version: document.version },
      });
      onChange(data.document);
      toast(message);
      return data.document;
    } catch (err) {
      if (err.status !== 409) throw err;
      const latest = await api(url).catch(() => null);
      if (!latest) throw err;
      onChange(latest.document);
      throw new Error(
        "This document changed in another tab, so your change was not saved. The latest version is loaded now: check it and try again.",
        { cause: err },
      );
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  // For changes without a dialog that could show the error.
  const sendOrToast = async (...change) => {
    try {
      return await send(...change);
    } catch (err) {
      toast(err.message, { error: true });
      return null;
    }
  };

  const verify = (row) => {
    if (!row || row.reviewed) return;
    sendOrToast(
      `rows/${encodeURIComponent(row.id)}`,
      "PATCH",
      { roll: row.roll, mark: row.mark, reviewed: true },
      "Reading verified. Any remaining validation issues still need correction.",
    );
  };

  const saveRow = async (values) => {
    const { row } = editor;
    const updated = row
      ? await send(
          `rows/${encodeURIComponent(row.id)}`,
          "PATCH",
          values,
          "Values saved and reading verified.",
        )
      : await send(
          "rows",
          "POST",
          { ...values, page: page.number },
          "Student row added.",
        );
    if (!updated) return;
    setEditor(null);
    select(row ?? updated.records.at(-1));
  };

  const deleteRow = async () => {
    const accepted = await confirm({
      title: "Delete this row?",
      message:
        "It will be removed from the extracted results. Your original document will stay intact.",
      label: "Delete row",
      danger: true,
    });
    if (!accepted) return;
    const path = `rows/${encodeURIComponent(editor.row.id)}`;
    if (await send(path, "DELETE", {}, "Row removed.")) setEditor(null);
  };

  const setDraft = (next) => {
    setDrafts((current) => ({ ...current, [page.number]: next }));
    setDrawing(null);
  };

  const discardDraft = () => {
    setDrafts((current) => {
      const others = { ...current };
      delete others[page.number];
      return others;
    });
    setDrawing(null);
  };

  const reextract = async (scope) => {
    const everything = scope !== "page";
    const where = everything ? "all pages" : "this page";
    const accepted = await confirm({
      title: `Re-extract ${where}?`,
      message: `This replaces row edits and verification on ${where}. ${
        scope === "auto"
          ? "Columns will be detected automatically."
          : "The selected columns will be used."
      }`,
      label: "Re-extract",
    });
    if (!accepted) return;
    const updated = await sendOrToast(
      "reextract",
      "POST",
      { page: page.number, scope, layout: scope === "auto" ? null : layout },
      "Results updated from the source.",
    );
    if (!updated) return;
    if (everything) setDrafts({});
    else discardDraft();
    setDrawing(null);
  };

  useReviewShortcuts({
    onCancel: () => setDrawing(null),
    onSearch: () => search.current.focus(),
    onVerify: () => verify(selected),
    onMove: (key) => {
      const row = rowAfterKey(key, sorted, visible, selected?.id);
      if (!row) return;
      select(row);
      table.current.querySelector(`[data-row="${CSS.escape(row.id)}"]`)?.focus();
    },
  });

  return (
    <>
      <StatsBar
        document={document}
        page={page}
        layout={layout}
        disabled={saving}
        onReview={() => setView((current) => ({ ...current, filter: "review" }))}
        onCandidate={(candidate) => {
          setDraft(withCandidate(layout, candidate));
          toast(
            `Marks column set to ${candidate.label}. Re-extract this page or apply it to all pages.`,
          );
        }}
      />
      {document.warnings.length > 0 && (
        <div className="warning-banner" role="status">
          {document.warnings.map((warning) => (
            <span key={warning}>{warning}</span>
          ))}
        </div>
      )}
      <div className="export-layout-banner">
        <div>
          <span>
            <Icon name="columns" />
          </span>
          <div>
            <strong>Build your spreadsheet</strong>
            <p>
              {document.export_columns
                ? `${document.export_columns.length} export columns: ${document.export_columns.map(({ name }) => name).join(" → ")}`
                : "Choose source columns, rename headings, and arrange your Excel preview."}
            </p>
          </div>
        </div>
        <Link className="button secondary" to={`/documents/${document.id}/export`}>
          <Icon name="table" />
          Choose columns & preview
        </Link>
      </div>

      <div className="workspace-grid">
        <SourcePanel
          page={page}
          pageCount={pages.length}
          image={image}
          layout={layout}
          row={
            selected?.page === page.number && selected.method !== "Manual"
              ? selected
              : null
          }
          drawing={drawing}
          hasDraft={Boolean(draft)}
          disabled={saving}
          onPage={showPage}
          onPick={({ x, y }) => {
            const row = records.find(
              ({ page: number, method, box: [left, top, right, bottom] }) =>
                number === page.number &&
                method !== "Manual" &&
                left <= x &&
                x <= right &&
                top <= y &&
                y <= bottom,
            );
            if (row) select(row);
          }}
          onDrawing={setDrawing}
          onDraw={(region) => setDraft(withRegion(layout, drawing, region))}
          onDiscard={discardDraft}
          onReextract={reextract}
        />
        <section className="panel results-panel">
          <div className="panel-header">
            <div className="panel-title">
              <span>
                <Icon name="table" />
              </span>
              <h2>Extracted results</h2>
            </div>
            <button
              className="text-button"
              disabled={saving}
              onClick={() => setEditor({ row: null })}
            >
              <Icon name="plus" />
              Add row
            </button>
          </div>
          <ResultsTable
            records={records}
            rows={visible}
            selectedId={selected?.id}
            view={view}
            disabled={saving}
            searchRef={search}
            tableRef={table}
            onView={(changes) => setView((current) => ({ ...current, ...changes }))}
            onSelect={select}
            onVerify={verify}
            onEdit={(row) => {
              if (!saving) setEditor({ row });
            }}
          />
          {selected && (
            <RowDetail
              row={selected}
              image={selected.page === page.number ? image.element : undefined}
              disabled={saving}
              onEdit={(row) => setEditor({ row })}
              onVerify={verify}
            />
          )}
          <ValidationSettings
            document={document}
            saving={saving}
            onSave={(body) =>
              sendOrToast("settings", "PATCH", body, "Validation settings saved.")
            }
          />
        </section>
      </div>

      <div className="workspace-footer">
        <span className={saving || hasDrafts ? "saving" : undefined}>
          <Icon name={saving ? "reset" : "check-circle"} />
          {saveState(saving, hasDrafts)}
        </span>
        <span>
          <Icon name="shield" />
          Original files are kept intact
        </span>
      </div>

      {editor && (
        <RowEditor
          row={editor.row}
          latest={editor.row && records.find(({ id }) => id === editor.row.id)}
          page={page.number}
          saving={saving}
          onSave={saveRow}
          onDelete={deleteRow}
          onClose={() => setEditor(null)}
        />
      )}
    </>
  );
}
