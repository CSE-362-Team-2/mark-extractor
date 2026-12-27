import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  clearToken,
  getToken,
  setToken,
  setUnauthorizedHandler,
} from "../api/client.js";
import { AuthContext } from "./auth.js";

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
  }, [logout]);

  // Restore the session after a page refresh.
  useEffect(() => {
    if (!getToken()) return;
    const controller = new AbortController();
    api("/api/auth/me", { signal: controller.signal })
      .then((data) => {
        setUser(data.user);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        // 401 already cleared the token. 404: the account no longer exists.
        if (err.status === 404) clearToken();
        else if (err.status !== 401) setError(err.message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  const value = useMemo(() => {
    const start = (data) => {
      setToken(data.token);
      setUser(data.user);
    };
    return {
      user,
      logout,
      login: async (email, password) =>
        start(
          await api("/api/auth/login", {
            method: "POST",
            body: { email, password },
          }),
        ),
      register: async (name, email, password) =>
        start(
          await api("/api/auth/register", {
            method: "POST",
            body: { name, email, password },
          }),
        ),
    };
  }, [user, logout]);

  if (loading) {
    return (
      <p className="app-status" role="status">
        Loading…
      </p>
    );
  }
  if (error) {
    return (
      <div className="app-status" role="alert">
        <p>{error}</p>
        <button
          className="button primary"
          onClick={() => {
            setError("");
            setLoading(true);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  return <AuthContext value={value}>{children}</AuthContext>;
}
