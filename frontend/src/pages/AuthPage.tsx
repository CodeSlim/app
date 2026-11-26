import { SignIn, SignUp } from "@clerk/react";
import Header from "@/components/Header";
import { useThemeMode } from "@/lib/theme";
import { useAuthAvailable } from "@/components/auth/auth-available";

export default function AuthPage({ mode }: { mode: "sign-in" | "sign-up" }) {
  const { mode: themeMode, setMode, resolved } = useThemeMode();
  const authAvailable = useAuthAvailable();
  return (
    <div className="min-h-screen">
      <Header mode={themeMode} resolved={resolved} onMode={setMode} />
      <main className="mx-auto grid max-w-7xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-2 lg:px-8">
        <div className="hidden flex-col justify-center lg:flex">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-primary">Trade Ledger</p>
          <h2 className="mt-2 font-heading text-4xl font-bold tracking-tight">Every trade, logged and measured.</h2>
          <p className="mt-3 max-w-md text-muted-foreground">
            Sign in to keep a private ledger of your trades — P&amp;L by week and month, win rate, wash sale flags, and
            CSV/Excel exports. The calculator stays free to use without an account.
          </p>
        </div>
        <div data-testid={`${mode}-page`} className="flex items-center justify-center">
          {!authAvailable ? (
            <p data-testid="auth-offline" className="text-muted-foreground">Sign-in needs a connection. Please try again shortly.</p>
          ) : mode === "sign-in" ? (
            <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp />
          ) : (
            <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
          )}
        </div>
      </main>
    </div>
  );
}
