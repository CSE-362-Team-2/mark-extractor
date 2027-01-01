import { useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useSemesters } from "../context/semesters.js";
import { semesterTitle } from "../utils/format.js";
import Icon from "./Icon.jsx";
import SemesterDialog from "./SemesterDialog.jsx";

// The rows that are visible now, from top to bottom.
const visibleRows = (semesters, open) =>
  semesters.flatMap((semester) => {
    const row = {
      id: semester.id,
      to: `/semesters/${semester.id}`,
      title: semesterTitle(semester),
      detail: semester.batch,
      hint: `${semesterTitle(semester)}, batch ${semester.batch}, examination ${semester.exam_year}`,
      open: semester.courses.length ? Boolean(open[semester.id]) : undefined,
    };
    if (!row.open) return [row];
    const courses = semester.courses.map(({ id, code, name }) => ({
      id,
      to: `/courses/${id}`,
      title: code,
      detail: name,
      hint: `${code}: ${name}`,
      parent: semester.id,
    }));
    return [row, ...courses];
  });

// Semesters as folders with their courses, like the file explorer of an editor.
export default function SemesterTree() {
  const { semesters, refresh, openCourse } = useSemesters();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const tree = useRef(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState({}); // semester id -> true or false
  const [focused, setFocused] = useState(null);
  const [revealed, setRevealed] = useState(null);

  const current = pathname.match(/^\/(?:semesters|courses)\/([^/]+)/)?.[1] ?? openCourse;
  const folder = semesters.find(
    ({ id, courses }) => id === current || courses.some((course) => course.id === current),
  )?.id;
  // Opens the folder once when its page is opened. It can still be closed.
  const reveal = folder && `${folder} ${current}`;
  if (reveal && reveal !== revealed) {
    setRevealed(reveal);
    setOpen({ ...open, [folder]: true });
  }

  const rows = visibleRows(semesters, open);
  const has = (id) => rows.some((row) => row.id === id);
  // Only one row can be reached with Tab; the arrow keys do the rest.
  const tabStop = [focused, current, folder].find(has) ?? rows[0]?.id;

  const toggle = (id, value) => setOpen((old) => ({ ...old, [id]: value }));
  const focus = (row) =>
    row && tree.current.querySelector(`[data-id="${CSS.escape(row.id)}"]`)?.focus();

  const onKeyDown = (event) => {
    const index = rows.findIndex(({ id }) => id === event.target.dataset.id);
    const row = rows[index];
    if (!row || event.ctrlKey || event.metaKey || event.altKey) return;
    const actions = {
      ArrowDown: () => focus(rows[index + 1]),
      ArrowUp: () => focus(rows[index - 1]),
      Home: () => focus(rows[0]),
      End: () => focus(rows.at(-1)),
      ArrowRight: () => {
        if (row.open === false) toggle(row.id, true);
        else if (row.open) focus(rows[index + 1]);
      },
      ArrowLeft: () => {
        if (row.open) toggle(row.id, false);
        else focus(rows.find(({ id }) => id === row.parent));
      },
    };
    if (!actions[event.key]) return;
    event.preventDefault();
    event.stopPropagation(); // the review page also uses the arrow keys
    actions[event.key]();
  };

  return (
    <>
      <div className="recent-heading">
        <span>SEMESTERS</span>
        <button className="icon-button" aria-label="Add a semester" onClick={() => setAdding(true)}>
          <Icon name="plus" />
        </button>
      </div>
      <div className="tree-scroll">
        {!semesters.length && (
          <div className="sidebar-empty">Your semesters will appear here.</div>
        )}
        {semesters.length > 0 && (
          <div
            ref={tree}
            role="tree"
            aria-label="Semesters and courses"
            className="tree"
            onKeyDown={onKeyDown}
          >
            {rows.map((row) => (
              <Link
                key={row.id}
                data-id={row.id}
                to={row.to}
                role="treeitem"
                aria-level={row.parent ? 2 : 1}
                aria-expanded={row.open}
                aria-selected={row.id === current}
                aria-current={row.id === current ? "page" : undefined}
                tabIndex={row.id === tabStop ? 0 : -1}
                title={row.hint}
                className={`tree-row${row.parent ? " tree-course" : ""}`}
                onFocus={() => setFocused(row.id)}
                onClick={() => {
                  if (row.open === undefined) return;
                  // A second click on the open page closes the folder.
                  toggle(row.id, pathname === row.to ? !row.open : true);
                }}
              >
                {!row.parent && (
                  <span
                    className={`tree-chevron${row.open ? " open" : ""}`}
                    onClick={(event) => {
                      if (row.open === undefined) return;
                      event.preventDefault();
                      event.stopPropagation();
                      toggle(row.id, !row.open);
                    }}
                  >
                    {row.open !== undefined && <Icon name="chevron-right" />}
                  </span>
                )}
                <Icon name={row.parent ? "table" : "folder"} />
                <strong>{row.title}</strong>
                <small>{row.detail}</small>
              </Link>
            ))}
          </div>
        )}
      </div>
      {adding && (
        <SemesterDialog
          onClose={() => setAdding(false)}
          onSaved={(semester) => {
            setAdding(false);
            refresh();
            navigate(`/semesters/${semester.id}`);
          }}
        />
      )}
    </>
  );
}
