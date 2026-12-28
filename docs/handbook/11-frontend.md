# 11. Frontend

[Handbook](README.md) · Previous: [Finding rolls and marks](10-extractor-algorithm.md) · Next: [Testing, Docker and deployment](12-testing-and-devops.md)

## Theory in brief

React builds the page from **components**, functions that return JSX. When **state** changes, React calls the component again and updates only what differs in the page.

| Concept | Use here |
| :-- | :-- |
| `useState` | Data that changes what is shown |
| `useEffect` | Synchronising with something outside React: loading, timers, listeners. Its return value cleans up |
| `useRef` | A value that survives renders without causing one |
| Context | Data for many components: user, documents, messages |
| `key` | A new key gives a component fresh state |

It is a **single-page application**. nginx sends `index.html` for every route, and React Router shows the right page without reloading.

## Structure

| Route | Page | Access |
| :-- | :-- | :-- |
| `/login`, `/register` | Forms | Guests |
| `/` | Upload and library | Logged in |
| `/documents/:id` | Progress, then review | Logged in |
| `/documents/:id/export` | Spreadsheet builder | Logged in |
| `/admin` | Users | Admins |

`FeedbackProvider` (messages, confirmation) contains `AuthProvider` (user), which contains the router. `DocumentsProvider` holds the library and uploads.

The guards in `components/guards.jsx` redirect people. They are convenience, not security: the API checks everything again.

## Talking to the API

All requests go through `api/client.js`:

[`client/src/api/client.js`](../../client/src/api/client.js)

```js
async function request(path, { method = "GET", body, signal } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  // FormData sets its own Content-Type, including the multipart boundary.
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined || isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    // Ignore a late 401 that belongs to a session that has already ended.
    if (response.status === 401 && token && token === getToken()) onUnauthorized();
    throw new ApiError(
      data?.errMsg || "The request could not be completed.",
      response.status,
      data?.errCode,
    );
  }
  return response;
}
```

- The token is added in one place.
- On 401 the user is logged out. The check `token === getToken()` ignores a late answer that belongs to an earlier session.
- `FormData` must not get our own `Content-Type`, because the browser adds the boundary.

**Showing protected images.** `<img src>` cannot send an `Authorization` header. So `usePageImage` downloads the image with `fetch`, creates a temporary address with `URL.createObjectURL`, and releases it with `revokeObjectURL`. Otherwise the memory would never be freed. Downloads work the same way.

## Polling

[`client/src/pages/DocumentPage.jsx`](../../client/src/pages/DocumentPage.jsx)

```jsx
useEffect(() => {
  const controller = new AbortController();
  let timer;
  let wasActive = false;
  const load = async () => {
    try {
      const data = await api(`/api/documents/${id}`, { signal: controller.signal });
      // The answer may arrive just as the page is closed.
      if (controller.signal.aborted) return;
      showRef.current(data.document);
      setError("");
      if (isActive(data.document)) {
        wasActive = true;
        timer = setTimeout(load, POLL_MS);
      } else if (wasActive && data.document.status === "ready") {
        toast(`Extracted ${plural(data.document.row_count, "row")}. Your review is ready.`);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err.message);
      // The extraction goes on without us, so keep asking.
      if (wasActive && err.status !== 404) timer = setTimeout(load, POLL_MS);
    }
  };
  load();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}, [id, attempt, toast]);
```

The next request is scheduled only after the previous answer, so slow answers cannot pile up. The clean-up function stops the timer and aborts the request when the page is left.

## Drawing on the page

Boxes are fractions from 0 to 1. An SVG with `viewBox="0 0 1000 1000"` and `preserveAspectRatio="none"` lies exactly over the image, so the outlines fit at any size or zoom. Mouse positions are divided by the size of the image to get fractions again. The extractor, server and browser all use the same units.

## Live preview without flicker

[`client/src/pages/ExportPage.jsx`](../../client/src/pages/ExportPage.jsx)

```jsx
useEffect(() => {
  if (!pending) return;
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(async () => {
    try {
      const result = await api(path + "/columns/preview", {
        method: "POST",
        body: planFor(draft),
        signal,
      });
      if (!signal.aborted) setPreview({ draft, rows: result.rows });
    } catch (err) {
      if (!signal.aborted) setError(errorText(err));
    }
  }, 200);
  return () => {
    clearTimeout(timer);
    controller.abort();
  };
}, [draft, pending, path]);
```

- **Debouncing:** the request waits 200 ms. Each new keystroke cancels the timer, so typing "Score" sends one request, not five.
- **Race condition:** answers can arrive in a different order than they were sent. The clean-up aborts the old request, so an old answer can never replace a newer one.

The Export button saves first, then downloads using the version that the save returned.

## Conflicts

[`client/src/components/review/ReviewWorkspace.jsx`](../../client/src/components/review/ReviewWorkspace.jsx)

```jsx
const send = async (path, method, body, message) => {
  if (busy.current) return null;
  busy.current = true;
  setSaving(true);
  const url = `/api/documents/${document.id}`;
  try {
    const data = await api(`${url}/${path}`, {
      method,
      body: { ...body, version: document.version },
    });
    onChange(data.document);
    toast(message);
    return data.document;
  } catch (err) {
    if (err.status !== 409) throw err;
    const latest = await api(url).catch(() => null);
    if (!latest) throw err;
    onChange(latest.document);
    throw new Error(
      "This document changed in another tab, so your change was not saved. The latest version is loaded now: check it and try again.",
      { cause: err },
    );
  } finally {
    busy.current = false;
    setSaving(false);
  }
};
```

A `useRef` flag blocks a second save while one is running. State would be too slow for this, because it only changes with the next render.

Leaving the page with unsaved work shows a warning: `useBlocker` handles links inside the app, and `beforeunload` handles closing the tab.
