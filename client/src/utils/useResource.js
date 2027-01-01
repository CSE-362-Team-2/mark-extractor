import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";

const POLL_MS = 2000;

// Loads `path` and keeps it up to date while `isBusy(data)` is true.
// { data, error, reload() }. Use a key on the component when the path can change.
export function useResource(path, isBusy) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(
    (signal) =>
      api(path, { signal }).then(
        (next) => {
          if (signal?.aborted) return;
          setData(next);
          setError("");
        },
        (err) => {
          if (!signal?.aborted) setError(err.message);
        },
      ),
    [path],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const busy = Boolean(data && isBusy?.(data));
  useEffect(() => {
    if (!busy) return undefined;
    const controller = new AbortController();
    const timer = setInterval(() => load(controller.signal), POLL_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [busy, load]);

  return { data, error, reload: load };
}
