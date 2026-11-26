import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider, useAuth } from "@clerk/react";
import { dark } from "@clerk/ui/themes";
import { setTokenGetter } from "@/lib/api";
import { AuthAvailableContext } from "@/components/auth/auth-available";
import { queryClient } from "@/lib/queryClient";

const brand = {
  fontFamily: "'Geist Variable', sans-serif",
  borderRadius: "0.5rem",
};

interface ClerkConfig {
  enabled: boolean;
  publishable_key: string;
  proxy_url: string;
}

const CACHE_KEY = "clerk-config";

// Follows the app's light/dark class on <html> so Clerk's screens and user menu stay readable.
function useHtmlDark() {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const el = document.documentElement;
    const obs = new MutationObserver(() => setIsDark(el.classList.contains("dark")));
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return isDark;
}

// Hands Clerk's getToken to the fetch layer, and wipes cached ledger data on account switch / sign-out.
function AuthTokenBridge() {
  const { getToken, userId, isLoaded } = useAuth();
  useEffect(() => {
    setTokenGetter(() => getToken());
    return () => setTokenGetter(null);
  }, [getToken]);
  useEffect(() => {
    if (isLoaded) queryClient.removeQueries({ queryKey: ["ledger"] });
  }, [userId, isLoaded]);
  return null;
}

function readCached(): ClerkConfig | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as ClerkConfig) : null;
  } catch {
    return null;
  }
}

// Starts Clerk from the backend's runtime config, so deploy's live keys need no rebuild.
// Must render inside <BrowserRouter> so Clerk navigates without reloading.
// The last good config is cached so the installed desktop app still opens (calculator) when offline.
export default function ClerkAuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const isDark = useHtmlDark();
  const [config, setConfig] = useState<ClerkConfig | null>(null);
  const [failedOnce, setFailedOnce] = useState(false);

  // Retries while the backend restarts: the app's Clerk components crash if they ever render without <ClerkProvider>.
  useEffect(() => {
    let cancelled = false;
    const load = async (attempt = 0) => {
      try {
        const cfg = (await (await fetch(`/api/clerk/config`)).json()) as ClerkConfig;
        if (cfg.enabled) {
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(cfg));
          } catch {
            /* ignore */
          }
          if (!cancelled) setConfig(cfg);
          return;
        }
      } catch {
        const cached = readCached();
        if (cached && !cancelled) return setConfig(cached);
      }
      if (cancelled) return;
      setFailedOnce(true);
      if (attempt >= 20) return;
      setTimeout(() => load(attempt + 1), 1500);
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Backend unreachable: keep the calculator usable, without any Clerk component, while retries continue.
  if (!config) return failedOnce ? <AuthAvailableContext.Provider value={false}>{children}</AuthAvailableContext.Provider> : null;
  const appearance = isDark
    ? { theme: dark, variables: { ...brand, colorPrimary: "#38BDF8", colorPrimaryForeground: "#0B0F17", colorBackground: "#111827" }, captcha: { theme: "dark" as const } }
    : { variables: { ...brand, colorPrimary: "#0284C7", colorPrimaryForeground: "#FFFFFF" } };
  return (
    <ClerkProvider
      publishableKey={config.publishable_key}
      proxyUrl={config.proxy_url || undefined}
      appearance={appearance}
      routerPush={(to: string) => navigate(to)}
      routerReplace={(to: string) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/ledger"
      signUpFallbackRedirectUrl="/ledger"
      afterSignOutUrl="/"
    >
      <AuthTokenBridge />
      <AuthAvailableContext.Provider value={true}>{children}</AuthAvailableContext.Provider>
    </ClerkProvider>
  );
}
