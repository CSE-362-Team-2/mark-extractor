import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { api } from "../../api/client.js";
import { useConfirm, useToast } from "../../context/feedback.js";
import Icon from "../Icon.jsx";
import { withCandidate, withRegion } from "./layouts.js";
import ResultsTable from "./ResultsTable.jsx";
import { matches, rowAfterKey, sortRows } from "./reviewRows.js";
import RowDetail from "./RowDetail.jsx";
import SourcePanel from "./SourcePanel.jsx";
import StatsBar from "./StatsBar.jsx";
import { usePageImage } from "./usePageImage.js";
import { useReviewShortcuts } from "./useReviewShortcuts.js";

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
  const [editor, setEditor] = useState(null); // { row (null for a new one), start } or null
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
  // Without a message when the row itself shows the result.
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
      if (message) toast(message);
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

  // For changes that leave no typed values behind when they fail.
  const sendOrToast = async (...change) => {
    try {
      return await send(...change);
    } catch (err) {
      toast(err.message, { error: true });
      return null;
    }
  };

  // Goes on to the next row, so a sheet can be checked with one key.
  const verify = async (row) => {
    if (!row || row.reviewed) return;
    const next = rowAfterKey("ArrowDown", sorted, visible, row.id);
    const saved = await sendOrToast(
      `rows/${encodeURIComponent(row.id)}`,
      "PATCH",
      { roll: row.roll, mark: row.mark, reviewed: true },
      "Row verified.",
    );
    const open = saved?.records.find(({ id }) => id === row.id)?.issues.length;
    if (saved && !open && next) select(next);
  };

  const focusRow = (row) =>
    table.current.querySelector(`[data-row="${CSS.escape(row.id)}"]`)?.focus();
  // After the next render, when the editor has become a normal row again.
  const focusRowLater = (row) => requestAnimationFrame(() => focusRow(row));

  const edit = (row, start = "mark") => {
    // A filter may hide the selected row.
    if (!visible.includes(row)) setView((current) => ({ ...current, query: "", filter: "all" }));
    select(row);
    setEditor({ row, start });
  };

  const closeEditor = (row) => {
    setEditor(null);
    // Leaving the editor for another place must not take the focus back.
    if (row && table.current.contains(window.document.activeElement)) focusRowLater(row);
  };

  // Resolves to false when another change is being saved. `goOn` continues with
  // the next row, like verify().
  const saveRow = async (row, values, goOn) => {
    const next = row && rowAfterKey("ArrowDown", sorted, visible, row.id);
    const updated = row
      ? await send(
          `rows/${encodeURIComponent(row.id)}`,
          "PATCH",
          { ...values, reviewed: true },
        )
      : await send(
          "rows",
          "POST",
          { ...values, reviewed: true, page: page.number },
          "Student row added.",
        );
    if (!updated) return false;
    // Another row may be open by now.
    setEditor((current) => (current === editor ? null : current));
    if (!goOn) return true;
    const saved = row
      ? updated.records.find(({ id }) => id === row.id)
      : updated.records.at(-1);
    const target = next && !saved.issues.length ? next : saved;
    select(target);
    focusRowLater(target);
    return true;
  };

  const deleteRow = async (row) => {
    const accepted = await confirm({
      title: `Delete roll ${row.roll || "—"}?`,
      message:
        "It will be removed from the extracted results. Your original document will stay intact.",
      label: "Delete row",
      danger: true,
    });
    if (!accepted) return;
    await sendOrToast(`rows/${encodeURIComponent(row.id)}`, "DELETE", {}, "Row removed.");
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
    onEdit: () => selected && edit(selected),
    onCancel: () => setDrawing(null),
    onSearch: () => search.current.focus(),
    onVerify: () => verify(selected),
    onMove: (key) => {
      const row = rowAfterKey(key, sorted, visible, selected?.id);
      if (!row) return;
      select(row);
      focusRow(row);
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
              onClick={() => setEditor({ row: null, start: "roll" })}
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
            editor={editor}
            page={page.number}
            disabled={saving}
            searchRef={search}
            tableRef={table}
            onView={(changes) => setView((current) => ({ ...current, ...changes }))}
            onSelect={select}
            onVerify={verify}
            onEdit={edit}
            onSave={saveRow}
            onClose={closeEditor}
          />
          {selected && (
            <RowDetail
              row={selected}
              image={selected.page === page.number ? image.element : undefined}
              disabled={saving}
              onEdit={(row) => edit(row)}
              onDelete={deleteRow}
              onVerify={verify}
            />
          )}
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
    </>
  );
}
