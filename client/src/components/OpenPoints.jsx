import { Link } from "react-router";
import Icon from "./Icon.jsx";

// What is left to do, and what is good to know. Renders nothing when empty.
export default function OpenPoints({ problems, notices = [] }) {
  if (!problems.length && !notices.length) return null;
  return (
    <div className="open-points">
      {problems.length > 0 && (
        <ul aria-label="Open points">
          {problems.map(({ message, document_id, course }) => (
            <li key={`${course?.id}${message}`}>
              <Icon name="flag" />
              <span>
                {course && <Link to={`/courses/${course.id}`}>{course.code}</Link>} {message}
                {document_id && (
                  <>
                    {" · "}
                    <Link to={`/documents/${document_id}`}>Open marksheet</Link>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {notices.length > 0 && (
        <ul className="notices" aria-label="Good to know">
          {notices.map((notice) => (
            <li key={notice}>
              <Icon name="help" />
              <span>{notice}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
