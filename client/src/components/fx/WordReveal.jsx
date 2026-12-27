import { motion } from "motion/react";

const EASE = [0.16, 1, 0.3, 1];

// Words rise out of a soft blur one after another.
export default function WordReveal({ text, delay = 0 }) {
  return (
    <>
      <span className="visually-hidden">{text}</span>
      <span aria-hidden="true">
        {text.split(" ").map((word, index) => (
          <motion.span
            key={`${index}-${word}`}
            className="reveal-word"
            initial={{ opacity: 0, y: 14, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.6, delay: delay + index * 0.07, ease: EASE }}
          >
            {word}
          </motion.span>
        ))}
      </span>
    </>
  );
}
