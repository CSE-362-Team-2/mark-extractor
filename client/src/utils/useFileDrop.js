import { useState } from "react";

// Lets a file be dropped on an element: spread `dropProps` on it.
export function useFileDrop(onFile, disabled) {
  const [over, setOver] = useState(false);
  const dropProps = {
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes("Files") || disabled) return;
      event.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (event) => {
      if (disabled || !event.dataTransfer.files.length) return;
      event.preventDefault();
      setOver(false);
      onFile(event.dataTransfer.files[0]);
    },
  };
  return { over, dropProps };
}
