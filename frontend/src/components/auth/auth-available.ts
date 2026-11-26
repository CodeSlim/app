import { createContext, useContext } from "react";

// False while Clerk can't start (backend unreachable, e.g. static preview or offline first launch).
// Clerk components must only render when this is true — they crash outside <ClerkProvider>.
export const AuthAvailableContext = createContext(false);
export const useAuthAvailable = () => useContext(AuthAvailableContext);
