import { createContext, useContext } from "react";

export const AuthContext = createContext(null);

// { user, login(email, password), register(name, email, password), logout() }
export const useAuth = () => useContext(AuthContext);
