# 11. Frontend

[Handbook](README.md) · Previous: [Finding rolls and marks](10-extractor-algorithm.md) · Next: [Testing, Docker and deployment](12-testing-and-devops.md)

## Theory in brief

React builds the page from **components**, functions that return JSX. When **state** changes, React calls the component again and updates only what differs in the page.

| Concept | Use here |
| :-- | :-- |
| `useState` | Data that changes what is shown |
| `useEffect` | Synchronising with something outside React: loading, timers, listeners. Its return value cleans up |
| `useRef` | A value that survives renders without causing one |
| Context | Data for many components: user, semesters, messages, theme |
| `key` | A new key gives a component fresh state |

It is a **single-page application**. nginx sends `index.html` for every route, and React Router shows the right page without reloading.

## Structure

| Route | Page | Access |
| :-- | :-- | :-- |
| `/login`, `/register` | Forms | Guests |
| `/` | The semesters, or an introduction when there are none | Logged in |
| `/semesters/:id` | Courses with the state of every marksheet, uploads, student list | Logged in |
| `/semesters/:id/results` | Totals, CGPA, open points, download | Logged in |
| `/courses/:id` | One card per marksheet, open points, result sheet with editable marks | Logged in |
| `/documents/:id` | Progress, then review | Logged in |
| `/admin` | Users | Admins |

`FeedbackProvider` (messages, confirmation) contains `ThemeProvider` (light or dark), which contains `AuthProvider` (user), which contains the router. `SemestersProvider` holds the list of semesters and courses for the home page, the sidebar and quick find.

**Who owns which data?** The list of semesters is needed in three places, so it is in a context. A course with its marks is needed on one page only, so that page loads it itself. Putting everything into a context would redraw the whole app for every change.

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
| Light on the border | `fx/BorderBeam.jsx` | Pure CSS: a gradient whose angle is animated |
| Leaving elements | `AnimatePresence` | Keeps an element in the page until its exit animation ends |

The points stop when the canvas is not visible or the tab is hidden. Everything respects the system setting **"reduce motion"**: `MotionConfig reducedMotion="user"`, `useReducedMotion` and a CSS media query.

**A bug worth telling.** An earlier version had counters that counted up to their number. The first upload crashed the app: the counters started, the page changed, and React removed the element. Stopping the animation then reported one last value to an element that no longer existed. An error in an effect's clean-up replaces the whole page with an error screen. The lesson: after a component is gone, its refs are `null`, and clean-up code must expect that.

## Quick find

`Ctrl K` (or `⌘ K`) opens the command palette in `CommandPalette.jsx`. It searches the semesters and courses that are already loaded, so it needs no request. Every word must occur somewhere, so "graphics 53" finds the course in batch 53. The arrow keys and Enter work without a mouse. It is a native `<dialog>`, which keeps the keyboard focus inside and closes with Escape. It does not open on top of another dialog.

## The file tree

`SemesterTree.jsx` shows the semesters as folders with their courses, like the file explorer of an editor. It uses the list from `SemestersProvider`, so it needs no request either.

- The tree is drawn as a **flat list** of the visible rows. Closing a folder leaves out its courses, and "one row down" is simply the next item of the list.
- Opening a page opens its folder. The review page has no course in its address, so it reports the course through the context.
- It follows the ARIA pattern for trees: only one row can be reached with Tab. The arrow keys move, open and close.

## Editing in place

Marks are edited where they are shown, without a pop-up that would cover the other rows or the original.

**In the review**, `RowEditor.jsx` takes the place of the table row. Double-click, `F2` or the pencil opens it. Roll and mark become inputs, and the crop of the original row stays visible below. `Enter` saves, verifies and goes on to the next row. `Escape` cancels. "Add row" uses the same component for an empty row at the top.

- **Leaving the row saves a change**, but never confirms unchanged values.
- Leaving fires `blur`, and so does switching to another window. In the second case `document.activeElement` is still the input, so nothing is saved.
- A **new** row stays open when it loses the focus, because one often looks at the page before it is complete.
- If saving fails, the row stays open with the typed values.

**In the result sheet** of a course, `MarkCell.jsx` is one mark. Double-click, `Enter` or `F2` opens an input in the cell. `Enter` saves and goes one student down, `Escape` cancels, and clicking elsewhere saves too. A double-click on a name or a calculated cell edits the nearest mark of that student.

- **Saves wait for each other.** Two quick edits of the same marksheet would otherwise send the same version, and the second would get a 409 although nobody else changed anything. Each save starts when the one before it has finished, and uses the version that it returned.
- **Pressing Enter without a change saves nothing.** A saved mark counts as checked. Opening a cell must not confirm a handwritten row that nobody compared with the original.
- Without a marksheet there is nothing to edit, so the double-click opens the upload.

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

[`client/src/utils/useResource.js`](../../client/src/utils/useResource.js)

```js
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
```

This is a **custom hook**: a function that uses other hooks, so that several pages share the same behaviour. The semester, course and results pages all use it.

- `isBusy` decides whether to keep asking. On the course page it is "a marksheet is still being read". As soon as that is false, the timer stops.
- The clean-up function stops the timer and aborts requests when the page is left. An old answer can therefore never replace a newer page (a **race condition**).
- The review page has its own version, because it also announces when the reading has finished.

## Drawing on the page

Boxes are fractions from 0 to 1. An SVG with `viewBox="0 0 1000 1000"` and `preserveAspectRatio="none"` lies exactly over the image, so the outlines fit at any size or zoom. Mouse positions are divided by the size of the image to get fractions again. The extractor, server and browser all use the same units.

## Forms in dialogs

Creating a semester, adding a course and uploading a file work the same way, so they share `FormModal`:

[`client/src/components/FormModal.jsx`](../../client/src/components/FormModal.jsx)

```jsx
const submit = async (event) => {
  event.preventDefault();
  setBusy(true);
  setError("");
  try {
    await onSubmit(new FormData(event.currentTarget));
  } catch (err) {
    setError(err.message);
    setBusy(false);
  }
};
```

- The fields are **uncontrolled**: the browser keeps their values, and `FormData` reads them when the form is sent. We need no state for each field, and a file input cannot be controlled by React anyway.
- If the server refuses, the message appears in the dialog and nothing that was typed is lost.
- The checks of the browser (`required`, `min`, `accept`) are only for convenience. The server checks everything again.

`Modal` is a native `<dialog>`. One detail is easy to miss: a file input fires a `cancel` event when its file chooser is closed, and this event bubbles up to the dialog. Without a check, cancelling the chooser would close the whole form.

A file can also be dropped on a marksheet, on the course page and on the semester page (`useFileDrop`). It then opens the same dialog, so the warning before replacing a file is never skipped.

## State that is not stored

The state of a marksheet card ("Ready", "3 rows to check", "Needed for 2 students") is calculated from the data while drawing. A second copy in `useState` could become wrong. The same is true for the locked download button: it depends only on the list of problems from the server.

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
    if (message) toast(message);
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

Row edits are saved at once. Only selected columns that were not applied yet can be lost, so `useBlocker` asks before leaving the page.
