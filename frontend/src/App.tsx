import { Routes, Route } from "react-router-dom";
import Home from "@/pages/Home";
import Ledger from "@/pages/Ledger";
import AuthPage from "@/pages/AuthPage";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ClerkAuthProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/ledger" element={<Ledger />} />
        <Route path="/sign-in/*" element={<AuthPage mode="sign-in" />} />
        <Route path="/sign-up/*" element={<AuthPage mode="sign-up" />} />
      </Routes>
    </ClerkAuthProvider>
  );
}
