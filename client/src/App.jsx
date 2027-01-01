import { createBrowserRouter, RouterProvider } from "react-router";
import { MotionConfig } from "motion/react";
import AuthProvider from "./context/AuthProvider.jsx";
import ThemeProvider from "./context/ThemeProvider.jsx";
import FeedbackProvider from "./context/FeedbackProvider.jsx";
import AppLayout from "./components/AppLayout.jsx";
import { AdminRoute, GuestRoute, ProtectedRoute } from "./components/guards.jsx";
import AdminPage from "./pages/AdminPage.jsx";
import CoursePage from "./pages/CoursePage.jsx";
import DocumentPage from "./pages/DocumentPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import ResultsPage from "./pages/ResultsPage.jsx";
import SemesterPage from "./pages/SemesterPage.jsx";
import SemestersPage from "./pages/SemestersPage.jsx";

// `handle.crumb` is the page name shown in the top bar.
const router = createBrowserRouter([
  {
    Component: GuestRoute,
    children: [
      { path: "/login", Component: LoginPage },
      { path: "/register", Component: RegisterPage },
    ],
  },
  {
    Component: ProtectedRoute,
    children: [
      {
        Component: AppLayout,
        children: [
          { path: "/", Component: SemestersPage, handle: { crumb: "Semesters" } },
          { path: "/semesters/:id", Component: SemesterPage, handle: { crumb: "Semester" } },
          {
            path: "/semesters/:id/results",
            Component: ResultsPage,
            handle: { crumb: "Results" },
          },
          { path: "/courses/:id", Component: CoursePage, handle: { crumb: "Course" } },
          {
            path: "/documents/:id",
            Component: DocumentPage,
            handle: { crumb: "Review" },
          },
          {
            Component: AdminRoute,
            children: [
              {
                path: "/admin",
                Component: AdminPage,
                handle: { crumb: "Users" },
              },
            ],
          },
          { path: "*", Component: NotFoundPage, handle: { crumb: "Not found" } },
        ],
      },
    ],
  },
]);

export default function App() {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.24 }}>
      <FeedbackProvider>
        <ThemeProvider>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </ThemeProvider>
      </FeedbackProvider>
    </MotionConfig>
  );
}
