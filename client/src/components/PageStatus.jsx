import PageHeading from "./PageHeading.jsx";

// Shown instead of a page that is loading or could not be loaded.
export default function PageStatus({ error, onRetry }) {
  return (
    <>
      <PageHeading title={error ? "This page is unavailable" : "Loading…"} />
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button className="button secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </>
  );
}
