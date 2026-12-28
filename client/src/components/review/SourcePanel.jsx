import { useEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { DrawingLayer, PageOverlay } from "./PageOverlay.jsx";

// The viewport's padding and border, plus a pixel of slack.
const VIEWPORT_MARGIN = 34;

const FIELDS = [
  { field: "roll", label: "Roll column", hint: "roll" },
  { field: "mark", label: "Marks column", hint: "marks" },
];

// The viewport size follows the window, so the page can be fitted into it.
function useSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

const sheetWidth = (page, size, zoomed) => {
  const width = Math.max(100, size.width - VIEWPORT_MARGIN);
  const height = Math.max(100, size.height - VIEWPORT_MARGIN);
  return Math.floor(zoomed ? width : Math.min(width, (height * page.width) / page.height));
};

export default function SourcePanel({
  page,
  pageCount,
  image,
  layout,
  row,
  drawing,
  hasDraft,
  disabled,
  onPage,
  onPick,
  onDrawing,
  onDraw,
  onDiscard,
  onReextract,
}) {
  const viewport = useRef(null);
  const size = useSize(viewport);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    viewport.current.scrollTop = 0;
  }, [page.number]);

  const drawingHint = FIELDS.find(({ field }) => field === drawing)?.hint;
  return (
    <section className="panel source-panel">
      <div className="panel-header">
        <div className="panel-title">
          <span>
            <Icon name="file" />
          </span>
          <h2>Source document</h2>
        </div>
        <div className="page-navigation">
          <button
            className="icon-button"
            aria-label="Previous page"
            disabled={page.number <= 1}
            onClick={() => onPage(page.number - 1)}
          >
            <Icon name="chevron-left" />
          </button>
          <select
            aria-label="Source page"
            value={page.number}
            onChange={(event) => onPage(Number(event.target.value))}
          >
            {Array.from({ length: pageCount }, (_, index) => (
              <option key={index} value={index + 1}>
                Page {index + 1} of {pageCount}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            aria-label="Next page"
            disabled={page.number >= pageCount}
            onClick={() => onPage(page.number + 1)}
          >
            <Icon name="chevron-right" />
          </button>
        </div>
      </div>

      <div className="source-toolbar">
        <div className="column-tools">
          {FIELDS.map(({ field, label }) => (
            <button
              key={field}
              className={`tool-button ${field}-tool`}
              aria-pressed={drawing === field}
              disabled={disabled}
              onClick={() => onDrawing(drawing === field ? null : field)}
            >
              <span className="legend-square" />
              {label}
            </button>
          ))}
        </div>
        <button
          className="icon-button"
          title="Fit page / zoom to width"
          aria-label="Zoom to width"
          aria-pressed={zoomed}
          onClick={() => setZoomed(!zoomed)}
        >
          <Icon name="expand" />
        </button>
      </div>
      <div className={`selection-hint${drawing ? " selecting" : ""}`} role="status">
        <Icon name="pointer" />
        {drawing
          ? `Drag around the ${drawingHint} cells, first student to last. Exclude the header.`
          : "Click a result to find its original row."}
      </div>

      <div className="page-viewport" ref={viewport}>
        <div
          className={`page-sheet${drawing ? " selecting" : ""}`}
          style={{
            width: sheetWidth(page, size, zoomed),
            aspectRatio: `${page.width} / ${page.height}`,
          }}
        >
          {image.url && (
            <img
              src={image.url}
              alt={`Original marksheet, page ${page.number} of ${pageCount}`}
              draggable="false"
            />
          )}
          {image.error && (
            <p className="page-error" role="alert">
              {image.error}
            </p>
          )}
          <PageOverlay layout={layout} row={row} onPick={onPick} />
          {drawing && !disabled && (
            <DrawingLayer key={drawing} field={drawing} onDraw={onDraw} />
          )}
        </div>
      </div>

      {hasDraft && (
        <div className="selection-actions">
          <div>
            <Icon name="columns" />
            <strong>Column selection changed</strong>
            <button className="text-button" disabled={disabled} onClick={onDiscard}>
              Discard
            </button>
          </div>
          <div>
            <button
              className="button small secondary"
              disabled={disabled}
              onClick={() => onReextract("all")}
            >
              Apply to all pages
            </button>
            <button
              className="button small primary"
              disabled={disabled}
              onClick={() => onReextract("page")}
            >
              Re-extract page
            </button>
          </div>
        </div>
      )}
      <div className="source-footer">
        <span>
          <span className="status-dot" />
          {page.method}
        </span>
        <button
          className="text-button"
          disabled={disabled}
          onClick={() => onReextract("auto")}
        >
          <Icon name="reset" />
          Auto-detect columns
        </button>
      </div>
    </section>
  );
}
