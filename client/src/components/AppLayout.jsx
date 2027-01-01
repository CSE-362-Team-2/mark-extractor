import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Link, NavLink, Outlet, useLocation, useMatches } from "react-router";
import { useAuth } from "../context/auth.js";
import { useTheme } from "../context/theme.js";
import SemestersProvider from "../context/SemestersProvider.jsx";
import Brand from "./Brand.jsx";
import CommandPalette from "./CommandPalette.jsx";
import HelpDialog from "./HelpDialog.jsx";
import Icon from "./Icon.jsx";
import RecentSemesters from "./RecentSemesters.jsx";

const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

export default function AppLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [helpOpen, setHelpOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const crumb = useMatches().at(-1)?.handle?.crumb;
  const location = useLocation();

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        // Never open it on top of another dialog.
        const busy = document.querySelector("dialog[open]:not(.command-palette)");
        setPaletteOpen((value) => !value && !busy);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <SemestersProvider>
      <aside className="sidebar">
        <Brand />
        <div className="workspace-tag">YOUR WORKSPACE</div>
        <nav aria-label="Main">
          <NavLink className="nav-item" to="/" end>
            {({ isActive }) => (
              <>
                {isActive && <motion.span className="nav-active-glow" layoutId="nav-active" />}
                <Icon name="folder" />
                <span>Semesters</span>
              </>
            )}
          </NavLink>
          {user.role === "admin" && (
            <NavLink className="nav-item" to="/admin">
              {({ isActive }) => (
                <>
                  {isActive && <motion.span className="nav-active-glow" layoutId="nav-active" />}
                  <Icon name="users" />
                  <span>Users</span>
                </>
              )}
            </NavLink>
          )}
        </nav>
        <RecentSemesters />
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
            <button
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={theme} initial={{ opacity: 0, rotate: -50, scale: .6 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={{ opacity: 0, rotate: 50, scale: .6 }} transition={{ duration: .18 }}>
                  <Icon name={theme === "dark" ? "sun" : "moon"} />
                </motion.span>
              </AnimatePresence>
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <button className="palette-trigger" onClick={() => setPaletteOpen(true)} aria-label="Open command palette">
              <Icon name="search" /><span>Quick find</span><kbd>Ctrl K</kbd>
            </button>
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
          <motion.div
            key={location.pathname}
            className="route-scene"
            initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.34, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <Outlet />
          </motion.div>
        </div>
        <footer className="app-footer">
          <span>
            RESULT DESK <span className="footer-divider">/</span> A clearer way
            to work with marks.
          </span>
        </footer>
      </main>

      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </SemestersProvider>
  );
}
