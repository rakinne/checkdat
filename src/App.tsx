import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { getKravaToken } from "@/lib/krava";
import { KravaChat } from "@/components/KravaChat";
import { AuthScreen } from "@/components/AuthScreen";

type TokenState =
  | { status: "loading" }
  | { status: "anonymous" }
  | { status: "ready"; token: string }
  | { status: "error"; message: string };

function Centered({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        maxWidth: 420,
        margin: "12vh auto",
        fontFamily: "system-ui",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      {children}
    </div>
  );
}

export function App() {
  const [state, setState] = useState<TokenState>({ status: "loading" });

  // Exchange a Supabase session for a Krava token, surfacing failures instead
  // of swallowing them (a silent failure here looks identical to "not signed
  // in" — which is exactly the redirect bug we hit before).
  const exchange = useCallback(async (session: Session | null) => {
    if (!session) {
      setState({ status: "anonymous" });
      return;
    }
    setState({ status: "loading" });
    try {
      const token = await getKravaToken(session.access_token);
      setState({ status: "ready", token });
    } catch (err) {
      setState({
        status: "error",
        message: err instanceof Error ? err.message : "Failed to get Krava token",
      });
    }
  }, []);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data: { session } }) => exchange(session));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => void exchange(session));
    return () => subscription.unsubscribe();
  }, [exchange]);

  // Re-mint on token expiry (Codex [P2]). KravaChat calls this on a 401.
  const refreshKravaToken = useCallback(async (): Promise<string | null> => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setState({ status: "anonymous" });
      return null;
    }
    try {
      const token = await getKravaToken(session.access_token);
      setState({ status: "ready", token });
      return token;
    } catch (err) {
      setState({
        status: "error",
        message: err instanceof Error ? err.message : "Failed to refresh token",
      });
      return null;
    }
  }, []);

  if (state.status === "loading") {
    return <Centered>Connecting…</Centered>;
  }

  if (state.status === "error") {
    return (
      <Centered>
        <p style={{ color: "crimson" }}>Couldn't connect to Krava: {state.message}</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button
            onClick={() =>
              void supabase.auth
                .getSession()
                .then(({ data: { session } }) => exchange(session))
            }
          >
            Retry
          </button>
          <button onClick={() => void supabase.auth.signOut()}>Sign out</button>
        </div>
      </Centered>
    );
  }

  if (state.status === "anonymous") {
    return <AuthScreen />;
  }

  return <KravaChat kravaToken={state.token} onTokenRefresh={refreshKravaToken} />;
}
