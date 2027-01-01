import { useEffect, useState } from "react";
import { api } from "../api/client.js";
import PageHeading from "../components/PageHeading.jsx";

export default function AdminPage() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api("/api/auth/users", { signal: controller.signal })
      .then((data) => setUsers(data.users))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <PageHeading
        eyebrow="ADMINISTRATION"
        title="Users"
        description="Everyone with an account, and how many marksheets they uploaded."
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!users && !error && <p role="status">Loading users…</p>}
      {users && (
        <div className="data-table">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Marksheets</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>{user.name}</td>
                  <td>{user.email}</td>
                  <td>{user.role}</td>
                  <td>{user.document_count}</td>
                  <td>{new Date(user.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
