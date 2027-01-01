import { createContext, useContext } from "react";

export const SemestersContext = createContext(null);

// { semesters, loading, error, refresh() }. Every semester has its courses.
export const useSemesters = () => useContext(SemestersContext);
