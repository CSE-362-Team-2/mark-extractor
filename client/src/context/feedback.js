import { createContext, useContext } from "react";

export const FeedbackContext = createContext(null);

// toast(message, { error: true })
export const useToast = () => useContext(FeedbackContext).toast;

// if (await confirm({ title, message, label, danger })) { ... }
export const useConfirm = () => useContext(FeedbackContext).confirm;
