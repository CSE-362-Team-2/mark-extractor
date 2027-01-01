import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client.js";
import { SemestersContext } from "./semesters.js";

// The teacher's semesters, for the home page, the sidebar and quick find.
export default function SemestersProvider({ children }) {
  const [semesters, setSemesters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Set by the review page, whose address does not contain the course.
  const [openCourse, setOpenCourse] = useState(null);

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
    () => ({
      semesters,
      loading,
      error,
      refresh: () => refresh(),
      openCourse,
      setOpenCourse,
    }),
    [semesters, loading, error, refresh, openCourse],
  );
  return <SemestersContext value={value}>{children}</SemestersContext>;
}
