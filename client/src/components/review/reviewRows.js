const LOW_CONFIDENCE = 0.7;

export const isLowConfidence = (row) =>
  row.method === "Local OCR" && row.confidence < LOW_CONFIDENCE;

// Once verified, a hard-to-read row needs no second look.
export const needsConfidenceCheck = (row) => isLowConfidence(row) && !row.reviewed;

export const sortRows = (rows, sort) =>
  sort === "confidence"
    ? rows.toSorted((a, b) => a.confidence - b.confidence || a.roll.localeCompare(b.roll))
    : rows;

export const matches = (row, { query, filter }) =>
  row.roll.includes(query.trim()) &&
  (filter !== "review" || row.issues.length > 0) &&
  (filter !== "confidence" || needsConfidenceCheck(row));

// The row an arrow key leads to. `sorted` has every row, so this also works
// when the current row was just verified and has left the filtered list.
export const rowAfterKey = (key, sorted, visible, currentId) => {
  if (key === "Home") return visible[0];
  if (key === "End") return visible.at(-1);
  const shown = new Set(visible);
  const current = sorted.findIndex((row) => row.id === currentId);
  return key === "ArrowDown"
    ? sorted.slice(current + 1).find((row) => shown.has(row))
    : sorted.slice(0, Math.max(current, 0)).findLast((row) => shown.has(row));
};
