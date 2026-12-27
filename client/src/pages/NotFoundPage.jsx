import { Link } from "react-router";
import PageHeading from "../components/PageHeading.jsx";

export default function NotFoundPage() {
  return (
    <PageHeading
      eyebrow="404"
      title="This page does not exist."
      description="The link may be old or mistyped."
    >
      <Link className="button primary" to="/">
        Back to documents
      </Link>
    </PageHeading>
  );
}
