import { Link, useLocation } from "react-router";
import AuthCard from "../components/AuthCard.jsx";
import { useAuth } from "../context/auth.js";

export default function RegisterPage() {
  const { register } = useAuth();
  const { state } = useLocation();

  return (
    <AuthCard
      title="Create your account"
      description="Your documents are only visible to you."
      submitLabel="Create account"
      onSubmit={({ name, email, password }) => register(name, email, password)}
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" state={state}>
            Log in
          </Link>
        </>
      }
    >
      <label>
        Name
        <input
          name="name"
          autoComplete="name"
          minLength={3}
          maxLength={100}
          required
        />
      </label>
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          maxLength={255}
          required
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={6}
          maxLength={72}
          required
        />
      </label>
    </AuthCard>
  );
}
