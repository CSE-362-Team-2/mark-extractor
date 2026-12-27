import { Link, useLocation } from "react-router";
import AuthCard from "../components/AuthCard.jsx";
import { useAuth } from "../context/auth.js";

export default function LoginPage() {
  const { login } = useAuth();
  const { state } = useLocation();

  return (
    <AuthCard
      title="Welcome back"
      description="Log in to review and export your marksheets."
      submitLabel="Log in"
      onSubmit={({ email, password }) => login(email, password)}
      footer={
        <>
          New here?{" "}
          <Link to="/register" state={state}>
            Create an account
          </Link>
        </>
      }
    >
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
    </AuthCard>
  );
}
