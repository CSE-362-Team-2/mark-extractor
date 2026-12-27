import { useState } from "react";
import { Link, NavLink, Outlet, useMatches } from "react-router";
import { useAuth } from "../context/auth.js";
import DocumentsProvider from "../context/DocumentsProvider.jsx";
import Brand from "./Brand.jsx";
import HelpDialog from "./HelpDialog.jsx";
import Icon from "./Icon.jsx";
import RecentDocuments from "./RecentDocuments.jsx";

const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

export default function AppLayout() {
  const { user, logout } = useAuth();
  const [helpOpen, setHelpOpen] = useState(false);
  const crumb = useMatches().at(-1)?.handle?.crumb;

  return (
    <DocumentsProvider>
      <aside className="sidebar">
        <Brand />
        <div className="workspace-tag">YOUR WORKSPACE</div>
        <nav aria-label="Main">
          <NavLink className="nav-item" to="/" end>
            <Icon name="folder" />
            Documents
          </NavLink>
          {user.role === "admin" && (
            <NavLink className="nav-item" to="/admin">
              <Icon name="users" />
              Users
            </NavLink>
          )}
        </nav>
        <RecentDocuments />
        <div className="sidebar-bottom">
          <button className="help-link" onClick={() => setHelpOpen(true)}>
            <Icon name="help" />
            How it works
          </button>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div className="breadcrumbs">
            <Link to="/">
              <Icon name="grid" />
              Workspace
            </Link>
            <span className="crumb-divider">/</span>
            <span className="crumb-name">{crumb}</span>
          </div>
          <div className="topbar-right">
            {user.role === "admin" && (
              <Link className="text-button mobile-only" to="/admin">
                Users
              </Link>
            )}
            <span className="user-name">{user.name}</span>
            <span className="avatar" aria-hidden="true">
              {initials(user.name)}
            </span>
            <button className="text-button" onClick={logout}>
              Log out
            </button>
          </div>
        </header>
        <div className="content">
          <Outlet />
        </div>
        <footer className="app-footer">
          <span>
            RESULT DESK <span className="footer-divider">/</span> A clearer way
            to work with marks.
          </span>
        </footer>
      </main>

      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
    </DocumentsProvider>
  );
}
