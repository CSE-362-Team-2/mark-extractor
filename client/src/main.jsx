import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./styles/base.css";
import "./styles/fx.css";
import "./styles/upload.css";
import "./styles/review.css";
import "./styles/export.css";
// Contrast overrides load last so they win over the page styles above.
import "./styles/theme/light-contrast.css";
import "./styles/theme/review-dark.css";
import "./styles/theme/export-dark.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
