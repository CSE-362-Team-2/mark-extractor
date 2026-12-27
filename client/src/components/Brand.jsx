import { Link } from "react-router";
import Icon from "./Icon.jsx";

export default function Brand() {
  return (
    <Link className="brand" to="/" aria-label="Result Desk home">
      <span className="brand-mark">
        <Icon name="brand" />
      </span>
      <span>
        result<span className="brand-light">desk</span>
        <span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
