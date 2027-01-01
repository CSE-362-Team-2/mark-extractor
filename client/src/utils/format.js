export const isActive = (document) =>
  ["queued", "processing", "cancelling"].includes(document.status);

export const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export const dateLabel = (value) => {
  const date = new Date(value);
  const day = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return `${day} at ${time}`;
};

const ORDINALS = ["", "1st", "2nd", "3rd", "4th"];
export const semesterTitle = ({ year_of_study, semester_number }) =>
  `${ORDINALS[year_of_study]} Year ${ORDINALS[semester_number]} Semester`;

export const COURSE_TYPES = { theory: "Theory", lab: "Lab", viva: "Viva" };
