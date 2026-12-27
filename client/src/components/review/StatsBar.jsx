import Icon from "../Icon.jsx";
import { candidateOf } from "./layouts.js";

function Stat({ label, icon, className = "", children }) {
  return (
    <div className={`stat ${className}`}>
      <span className="stat-label">
        {label}
        <Icon name={icon} />
      </span>
      <div>{children}</div>
    </div>
  );
}

const badgeOf = (layout) => {
  if (!layout) return "NO COLUMN";
  return layout.automatic ? "AUTO-DETECTED" : "CUSTOM";
};

export default function StatsBar({
  document,
  page,
  layout,
  disabled,
  onReview,
  onCandidate,
}) {
  const candidates = page.mark_candidates;
  const selected = candidateOf(page, layout);
  const customLabel = candidates.length
    ? `Custom: ${layout?.label || "selection"}`
    : layout?.label || "No columns detected";

  return (
    <div className="stats">
      <Stat label="EXTRACTED ROWS" icon="users">
        <strong>{document.row_count}</strong>
        <span className="stat-note">student records</span>
      </Stat>
      <Stat label="NEED A LOOK" icon="flag">
        <strong>{document.review_count}</strong>
        <button className="stat-link" onClick={onReview}>
          Review rows <Icon name="arrow-right" />
        </button>
      </Stat>
      <Stat label="VERIFIED" icon="check-circle">
        <strong>{document.verified_count}</strong>
        <span className="stat-note">checked by you</span>
      </Stat>
      <Stat label="MARKS COLUMN" icon="columns" className="column-stat">
        <select
          className="column-select"
          aria-label="Marks column"
          value={selected?.id ?? ""}
          disabled={disabled || !candidates.length}
          onChange={(event) =>
            onCandidate(candidates.find(({ id }) => id === event.target.value))
          }
        >
          {!selected && (
            <option value="" disabled>
              {layout || !candidates.length ? customLabel : "Choose a column"}
            </option>
          )}
          {candidates.map(({ id, label, max_mark }) => (
            <option key={id} value={id}>
              {label}
              {max_mark !== null && ` · max ${max_mark}`}
            </option>
          ))}
        </select>
        <span className="column-badge">{badgeOf(layout)}</span>
      </Stat>
    </div>
  );
}
