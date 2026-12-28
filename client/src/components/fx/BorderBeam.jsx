// A light that travels around the border of its parent, which needs
// `position: relative`. Adapted from Magic UI (MIT), see client/THIRD_PARTY_NOTICES.md.
export default function BorderBeam({ duration = 9, delay = 0 }) {
  return (
    <span className="border-beam" aria-hidden="true">
      <span style={{ animationDuration: `${duration}s`, animationDelay: `-${delay}s` }} />
    </span>
  );
}
