# 11. Frontend

[Handbook](README.md) · Previous: [Finding rolls and marks](10-extractor-algorithm.md) · Next: [Testing, Docker and deployment](12-testing-and-devops.md)

## Theory in brief

React builds the page from **components**, functions that return JSX. When **state** changes, React calls the component again and updates only what differs in the page.

| Concept | Use here |
| :-- | :-- |
| `useState` | Data that changes what is shown |
| `useEffect` | Synchronising with something outside React: loading, timers, listeners. Its return value cleans up |
| `useRef` | A value that survives renders without causing one |
| Context | Data for many components: user, documents, messages, theme |
| `key` | A new key gives a component fresh state |

It is a **single-page application**. nginx sends `index.html` for every route, and React Router shows the right page without reloading.

## Structure

| Route | Page | Access |
| :-- | :-- | :-- |
| `/login`, `/register` | Forms | Guests |
| `/` | Introduction and upload for an empty library, otherwise totals and the documents | Logged in |
| `/documents/:id` | Progress, then review | Logged in |
| `/documents/:id/export` | Spreadsheet builder | Logged in |
| `/admin` | Users | Admins |

`FeedbackProvider` (messages, confirmation) contains `ThemeProvider` (light or dark), which contains `AuthProvider` (user), which contains the router. `DocumentsProvider` holds the library and uploads.

The guards in `components/guards.jsx` redirect people. They are convenience, not security: the API checks everything again.

## Themes

The colours are CSS variables such as `--bg` and `--ink`. A dark theme sets other values, and extra rules cover the places that need their own colour:

[`client/src/context/ThemeProvider.jsx`](../../client/src/context/ThemeProvider.jsx)

```jsx
const initialTheme = () => {
  const saved = localStorage.getItem(KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

// inside ThemeProvider
useEffect(() => {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  localStorage.setItem(KEY, theme);
}, [theme]);
```

The first visit follows the setting of the operating system. After that, the choice is kept in `localStorage`. React only sets `data-theme` on the `<html>` element. The selectors `html[data-theme="dark"] …` do the rest, so no component needs to know the colours.

The order of the imports in `main.jsx` matters: when two CSS rules are equally specific, the later one wins. That is why the files in `styles/theme/` come last.

## Animation

We use the **Motion** library for elements that appear, move or leave, and a `<canvas>` for the moving points.

| Part | File | How it works |
| :-- | :-- | :-- |
| Moving points | `fx/pointField.js` | Draws a shape on a hidden canvas, reads its pixels and moves points to them |
| Counters | `fx/NumberTicker.jsx` | Counts up to the number |
| Light on the border | `fx/BorderBeam.jsx` | Pure CSS: a gradient whose angle is animated |
| Leaving elements | `AnimatePresence` | Keeps an element in the page until its exit animation ends |

The points stop when the canvas is not visible or the tab is hidden. Everything respects the system setting **"reduce motion"**: `MotionConfig reducedMotion="user"`, `useReducedMotion` and a CSS media query.

[`client/src/components/fx/NumberTicker.jsx`](../../client/src/components/fx/NumberTicker.jsx)

```jsx
useEffect(() => {
  const write = (number) => {
    shown.current = number;
    // Stopping the animation reports once more, after the page has gone.
    if (ref.current) ref.current.textContent = Math.round(number).toLocaleString();
  };
  if (reduce) {
    write(value);
    return;
  }
  const controls = animate(shown.current, value, {
    duration: 0.9,
    ease: [0.16, 1, 0.3, 1],
    onUpdate: write,
  });
  return () => controls.stop();
}, [value, reduce]);
```

**A bug worth telling.** Without `if (ref.current)`, the first upload crashed the app. The counters started, the page changed to the new document, and React removed the element. Stopping the animation then reported one last value to an element that no longer existed. An error in an effect's clean-up replaces the whole page with an error screen. The lesson: after a component is gone, its refs are `null`, and clean-up code must expect that.

## Quick find

`Ctrl K` (or `⌘ K`) opens the command palette in `CommandPalette.jsx`. It searches the names of the documents that are already loaded, so it needs no request. The arrow keys and Enter work without a mouse. It is a native `<dialog>`, which keeps the keyboard focus inside and closes with Escape. It does not open on top of another dialog.

The library has a similar search with a status filter. Both filter in the browser, which is enough while the API returns all documents of a user.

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
