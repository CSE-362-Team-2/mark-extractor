import { useEffect, useRef } from "react";
import Icon from "../Icon.jsx";
import { isLowConfidence } from "./reviewRows.js";

// Pixels around the row, so its borders stay visible.
const PADDING = 3;

// `image` is the decoded page, missing while it loads.
function RowCrop({ image, box }) {
  const canvas = useRef(null);
  const [left, top, right, bottom] = box;

  useEffect(() => {
    if (!image) return;
    const { naturalWidth, naturalHeight } = image;
    const x = Math.max(0, left * naturalWidth - PADDING);
    const y = Math.max(0, top * naturalHeight - PADDING);
    const width = Math.min(naturalWidth, right * naturalWidth + PADDING) - x;
    const height = Math.min(naturalHeight, bottom * naturalHeight + PADDING) - y;
    if (width < 1 || height < 1) return;
    // Full resolution: the stylesheet scales it down to fit.
    canvas.current.width = width;
    canvas.current.height = height;
    canvas.current
      .getContext("2d")
      .drawImage(image, x, y, width, height, 0, 0, width, height);
  }, [image, left, top, right, bottom]);

  return (
    <div className="row-crop">
      {image && (
        <canvas ref={canvas} role="img" aria-label="Crop of the original student row" />
      )}
    </div>
  );
}

const provenance = (row) => {
  if (row.method === "Manual") return "Manually added row · No original cell recorded";
  const reading = `${row.raw_roll || "(blank)"} → ${row.raw_mark || "(blank)"}`;
  const text = `Page ${row.page} · ${row.method} · Original: ${reading}`;
  if (row.method !== "Local OCR") return text;
  const low = isLowConfidence(row) ? " (low)" : "";
  return `${text} · OCR confidence ${row.confidence.toFixed(2)}${low}`;
};

const stateOf = (row) => {
  if (row.issues.length) return "Check the highlighted issues";
  return row.reviewed ? "Verified by you" : "No validation issues";
};

export default function RowDetail({ row, image, disabled, onEdit, onDelete, onVerify }) {
  return (
    <div className="row-detail">
      <div className="row-detail-header">
        <div>
          <span className="eyebrow">ORIGINAL ROW</span>
          <h3>Roll {row.roll || "—"}</h3>
        </div>
        <button className="text-button" disabled={disabled} onClick={() => onEdit(row)}>
          <Icon name="edit" />
          Edit values
        </button>
        <button
          className="text-button danger-text"
          disabled={disabled}
          onClick={() => onDelete(row)}
        >
          <Icon name="trash" />
          Delete row
        </button>
      </div>
      {row.method !== "Manual" && <RowCrop image={image} box={row.box} />}
      <p className="row-provenance">{provenance(row)}</p>
      {row.issues.length > 0 && <p className="row-issues">{row.issues.join(" · ")}</p>}
      <div className="row-detail-actions">
        <span>
          <Icon name={row.issues.length ? "flag" : "check-circle"} />
          {stateOf(row)}
        </span>
        <button
          className="button small secondary"
          disabled={disabled || row.reviewed}
          onClick={() => onVerify(row)}
        >
          <Icon name="check" />
          {row.reviewed ? "Verified" : "Mark verified"}
        </button>
      </div>
    </div>
  );
}
