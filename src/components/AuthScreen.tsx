import { useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";

// Minimal Supabase sign-in via magic link (no password to manage). The template
// renders this whenever there is no Krava token (i.e. no session).
export function AuthScreen() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) {
      setError(error.message);
      setStatus("error");
    } else {
      setStatus("sent");
    }
  }

  return (
    <div style={{ maxWidth: 360, margin: "10vh auto", fontFamily: "system-ui" }}>
      <h1>checkdat</h1>
      {status === "sent" ? (
        <p>Check your email for a magic link to sign in.</p>
      ) : (
        <form onSubmit={signIn}>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            style={{ width: "100%", padding: 8, marginBottom: 8 }}
          />
          <button
            type="submit"
            disabled={status === "sending"}
            style={{ width: "100%", padding: 8 }}
          >
            {status === "sending" ? "Sending…" : "Send magic link"}
          </button>
          {error && <p style={{ color: "crimson" }}>{error}</p>}
        </form>
      )}
    </div>
  );
}
