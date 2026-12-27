import { useRef } from "react";
import Icon from "./Icon.jsx";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.bmp,.webp";

export default function FileButton({ icon, className = "", onFile }) {
  const input = useRef(null);
  return (
    <>
      <button
        type="button"
        className={`button primary ${className}`}
        onClick={() => input.current.click()}
      >
        <Icon name={icon} />
        Choose a file
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        aria-label="Marksheet file"
        hidden
        onChange={(event) => {
          const file = event.target.files[0];
          // Allows the same file to be chosen again.
          event.target.value = "";
          onFile(file);
        }}
      />
    </>
  );
}
