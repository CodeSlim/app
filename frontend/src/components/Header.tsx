import { Calculator, Download, GripVertical, LogIn, Monitor, Moon, NotebookPen, Sun } from "lucide-react";
import { Link, NavLink } from "react-router-dom";
import { Show, UserButton } from "@clerk/react";
import { toast } from "sonner";
import type { ThemeMode } from "@/lib/theme";
import { useInstallPrompt } from "@/lib/pwa";
import { cn } from "@/lib/utils";
import { useAuthAvailable } from "@/components/auth/auth-available";

const MODES: { value: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { value: "auto", label: "Auto", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
];

const NAV = [
  { to: "/", label: "Calculator", Icon: Calculator, testId: "nav-calculator" },
  { to: "/ledger", label: "Ledger", Icon: NotebookPen, testId: "nav-ledger" },
];

const pill =
  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-[background-color,color] duration-150";

export default function Header({
  mode,
  resolved,
  onMode,
}: {
  mode: ThemeMode;
  resolved: "light" | "dark";
  onMode: (m: ThemeMode) => void;
}) {
  const { installed, canPrompt, install } = useInstallPrompt();
  const authAvailable = useAuthAvailable();
  return (
    <header data-testid="app-header-drag-region" className="app-drag sticky top-0 z-50 border-b bg-background/80 backdrop-blur-md select-none">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="flex items-center gap-3">
            <GripVertical aria-hidden data-testid="drag-grip" className="wco-only size-4 text-muted-foreground" />
            <div className="grid size-9 place-items-center rounded-md bg-primary font-heading text-sm font-bold text-primary-foreground">
              P/L
            </div>
            <div className="hidden md:block">
              <h1 data-testid="app-title" className="font-heading text-lg font-bold leading-none tracking-tight">
                Projection<span className="text-primary">Pro</span>
              </h1>
              <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Trade cockpit</p>
            </div>
          </div>
          <nav className="flex rounded-lg border bg-card p-0.5" aria-label="Main">
            {NAV.map(({ to, label, Icon, testId }) => (
              <NavLink
                key={to}
                to={to}
                end
                data-testid={testId}
                className={({ isActive }) =>
                  cn(pill, isActive ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground")
                }
              >
                <Icon className="size-3.5" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {!installed && (
            <button
              data-testid="install-app-button"
              onClick={async () => {
                const r = await install();
                if (r === "manual")
                  toast.info("Install Projection Pro", {
                    description:
                      "Chrome/Edge: click the install icon in the address bar (or menu ⋮ → Install app). Safari (Mac): File → Add to Dock.",
                    duration: 9000,
                  });
              }}
              className="flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs font-medium transition-[border-color,color,background-color] duration-150 hover:border-primary hover:text-primary"
              title="Install as a desktop app"
            >
              <Download className="size-3.5" />
              <span className="hidden lg:inline">{canPrompt ? "Install app" : "Get desktop app"}</span>
            </button>
          )}
          {mode === "auto" && (
            <span data-testid="theme-auto-status" className="hidden font-mono text-[11px] uppercase tracking-widest text-muted-foreground xl:inline">
              auto → {resolved}
            </span>
          )}
          <div role="radiogroup" aria-label="Theme" className="flex rounded-lg border bg-card p-0.5">
            {MODES.map(({ value, label, Icon }) => (
              <button
                key={value}
                role="radio"
                aria-checked={mode === value}
                aria-label={label}
                data-testid={`theme-toggle-${value}`}
                onClick={() => onMode(value)}
                title={value === "auto" ? "Auto: light 6am–6pm, dark at night" : label}
                className={cn(pill, mode === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
              >
                <Icon className="size-3.5" />
                <span className="hidden lg:inline">{label}</span>
              </button>
            ))}
          </div>
          {authAvailable && (
            <>
              <Show when="signed-out">
                <Link
                  to="/sign-in"
                  data-testid="header-sign-in-link"
                  className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity duration-150 hover:opacity-90"
                >
                  <LogIn className="size-3.5" /> <span className="hidden sm:inline">Sign in</span>
                </Link>
              </Show>
              <Show when="signed-in">
                <div data-testid="header-user-button" className="flex items-center">
                  <UserButton />
                </div>
              </Show>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
