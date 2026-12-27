// onPointerMove handler: `.spotlight` in fx.css lights up around the cursor.
export const followPointer = (event) => {
  const { currentTarget: element, clientX, clientY } = event;
  const rect = element.getBoundingClientRect();
  element.style.setProperty("--x", `${clientX - rect.left}px`);
  element.style.setProperty("--y", `${clientY - rect.top}px`);
};
