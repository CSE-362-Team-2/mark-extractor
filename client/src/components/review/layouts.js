const EMPTY_LAYOUT = {
  roll: [0.05, 0.2],
  mark: [0.8, 0.95],
  top: 0,
  bottom: 1,
  label: "Custom marks column",
  max_mark: null,
  automatic: false,
};

// `region` is what the user dragged on the page: { left, top, right, bottom }.
export const withRegion = (layout, field, { left, top, right, bottom }) => ({
  ...(layout ?? EMPTY_LAYOUT),
  [field]: [left, right],
  top,
  bottom,
  automatic: false,
  ...(field === "mark" && { label: "Custom marks column", max_mark: null }),
});

export const withCandidate = (layout, candidate) => ({
  ...(layout ?? EMPTY_LAYOUT),
  mark: [candidate.left, candidate.right],
  top: candidate.top,
  bottom: candidate.bottom,
  label: candidate.label,
  max_mark: candidate.max_mark,
  automatic: false,
});

export const candidateOf = (page, layout) =>
  layout &&
  page.mark_candidates.find(
    ({ left, right }) =>
      Math.abs(left - layout.mark[0]) < 0.003 && Math.abs(right - layout.mark[1]) < 0.003,
  );
