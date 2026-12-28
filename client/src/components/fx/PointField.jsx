import { useEffect, useRef } from "react";
import { createPointField } from "./pointField.js";

// Decorative background of light points; give its parent `position: relative`.
// shape: "sheet" | "grid" | "tick" | "text" | "scatter" | "transfer"
// "transfer" shows a marksheet whose rows fly into a spreadsheet as `progress`
// goes from 0 to 1. `area` keeps the shape clear of text, as fractions.
export default function PointField({
  shape = "sheet",
  progress = 0,
  scan = false,
  alert = false,
  text = "",
  palette = "default",
  area,
  count,
}) {
  const canvas = useRef(null);
  const field = useRef(null);
  const start = useRef({ area, count });

  useEffect(() => {
    const { area: startArea, count: startCount } = start.current;
    const created = createPointField(canvas.current, { count: startCount });
    created.set({ area: startArea });
    field.current = created;
    return () => created.destroy();
  }, []);

  useEffect(() => {
    field.current.set({ shape, progress, scan, alert, text, palette });
  }, [shape, progress, scan, alert, text, palette]);

  return <canvas ref={canvas} className="point-field" aria-hidden="true" />;
}
