import { createContext, useContext } from "react";

export const SemestersContext = createContext(null);

// { semesters, loading, error, refresh(), openCourse, setOpenCourse(id) }.
// Every semester has its courses.
export const useSemesters = () => useContext(SemestersContext);
