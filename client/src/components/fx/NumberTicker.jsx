import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

// Counts from the previous number to the new one.
// The idea is from Magic UI (MIT), see client/THIRD_PARTY_NOTICES.md.
export default function NumberTicker({ value, from = 0 }) {
  const ref = useRef(null);
  const shown = useRef(from);
  const reduce = useReducedMotion();

  useEffect(() => {
    const write = (number) => {
      shown.current = number;
      // Stopping the animation reports once more, after the page has gone.
      if (ref.current) ref.current.textContent = Math.round(number).toLocaleString();
    };
    if (reduce) {
      write(value);
      return;
    }
    const controls = animate(shown.current, value, {
      duration: 0.9,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: write,
    });
    return () => controls.stop();
  }, [value, reduce]);

  return (
    <span className="ticker">
      <span className="visually-hidden">{value.toLocaleString()}</span>
      <span ref={ref} aria-hidden="true" />
    </span>
  );
}
