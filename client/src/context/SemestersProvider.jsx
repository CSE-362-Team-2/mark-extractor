import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client.js";
import { SemestersContext } from "./semesters.js";

// The teacher's semesters, for the home page, the sidebar and quick find.
export default function SemestersProvider({ children }) {
  const [semesters, setSemesters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(
    (signal) =>
      api("/api/semesters", { signal }).then(
        (data) => {
          if (signal?.aborted) return;
          setSemesters(data.semesters);
          setError("");
          setLoading(false);
        },
        (err) => {
          if (signal?.aborted) return;
          setError(err.message);
          setLoading(false);
        },
      ),
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const value = useMemo(
    () => ({ semesters, loading, error, refresh: () => refresh() }),
    [semesters, loading, error, refresh],
  );
  return <SemestersContext value={value}>{children}</SemestersContext>;
}
