import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../context/auth.js";

export function ProtectedRoute() {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

export function AdminRoute() {
  const { user } = useAuth();
  return user.role === "admin" ? <Outlet /> : <Navigate to="/" replace />;
}

// Login and register: a signed-in user goes on to the page they wanted.
export function GuestRoute() {
  const { user } = useAuth();
  const location = useLocation();
  if (user) return <Navigate to={location.state?.from ?? "/"} replace />;
  return <Outlet />;
}
