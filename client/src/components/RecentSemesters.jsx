import { useState } from "react";
import { NavLink, useNavigate } from "react-router";
import { useSemesters } from "../context/semesters.js";
import { plural, semesterTitle } from "../utils/format.js";
import Icon from "./Icon.jsx";
import SemesterDialog from "./SemesterDialog.jsx";

export default function RecentSemesters() {
  const { semesters, refresh } = useSemesters();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="recent-heading">
        <span>SEMESTERS</span>
        <button className="icon-button" aria-label="Add a semester" onClick={() => setAdding(true)}>
          <Icon name="plus" />
        </button>
      </div>
      <div className="recent-list">
        {!semesters.length && (
          <div className="sidebar-empty">Your semesters will appear here.</div>
        )}
        {semesters.slice(0, 15).map((semester) => (
          <NavLink
            key={semester.id}
            to={`/semesters/${semester.id}`}
            className={({ isActive }) => `recent-item${isActive ? " current" : ""}`}
          >
            <span className="recent-file-icon">
              <Icon name="folder" />
            </span>
            <span className="recent-text">
              <strong>{semesterTitle(semester)}</strong>
              <small>
                Batch {semester.batch} · {plural(semester.courses.length, "course")}
              </small>
            </span>
          </NavLink>
        ))}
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
