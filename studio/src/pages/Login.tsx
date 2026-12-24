import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";

type Mode = "login" | "join" | "setup";

export default function Login({ onDone }: { onDone: () => void }) {
  const linkCode = location.hash.match(/(?:code|invite)=([^&]+)/)?.[1] || "";
  const [mode, setMode] = useState<Mode>(() => (location.hash.startsWith("#/join") ? "join" : "login"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState(() => decodeURIComponent(linkCode));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.status().then((s) => { if (s.needs_setup) setMode("setup"); }).catch(() => {}); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      if (mode === "login") await api.login(username, password);
      else if (mode === "join") await api.signup({ code, username, password });
      else await api.setup({ code, username, password });
      if (mode !== "login") location.hash = "/settings";
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong"); }
    finally { setBusy(false); }
  }

  const switchTo = (m: Mode) => { setMode(m); setError(""); };
  const title = mode === "setup" ? "Set up Reel Studio" : mode === "join" ? "Join Reel Studio" : "Reel Studio";

  return (
    <div className="login">
      <form onSubmit={submit} className="login-card">
        <div className="login-phone" aria-hidden="true"><span /></div>
        <h1>{title}</h1>
        <p className="muted">
          {mode === "setup" ? "Create the admin account. You'll invite everyone else from inside."
            : mode === "join" ? "Pick a username and password to make your account."
            : "Write, preview and post your reels."}
        </p>

        {(mode === "setup" || (mode === "join" && !linkCode)) && (
          <>
            <label htmlFor="code">{mode === "setup" ? "Setup code" : "Join code"}</label>
            <input id="code" value={code} autoFocus={mode === "setup" || !linkCode} autoComplete="off" spellCheck={false}
              placeholder={mode === "setup" ? "The STUDIO_PASSWORD secret" : "e.g. K7QM-2XPA"}
              type={mode === "setup" ? "password" : "text"}
              onChange={(e) => setCode(mode === "join" ? e.target.value.toUpperCase() : e.target.value)} />
          </>
        )}
        <label htmlFor="user">Username</label>
        <input id="user" value={username} autoFocus={mode === "login" || (mode === "join" && !!linkCode)} autoComplete="username" autoCapitalize="none"
          spellCheck={false} onChange={(e) => setUsername(e.target.value)} />
        <label htmlFor="pw">Password</label>
        <input id="pw" type="password" value={password} autoComplete={mode === "login" ? "current-password" : "new-password"}
          onChange={(e) => setPassword(e.target.value)} />
        {mode !== "login" && <p className="hint">At least 8 characters.</p>}

        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-ink btn-block" disabled={busy || !username || !password || (mode !== "login" && !code)}>
          {busy ? "Please wait…" : mode === "login" ? "Log in" : mode === "join" ? "Create my account" : "Create admin account"}
        </button>

        {mode === "login" && (
          <p className="login-switch">Got a join code? <button type="button" className="link" onClick={() => switchTo("join")}>Join here</button></p>
        )}
        {mode === "join" && (
          <p className="login-switch">Already have an account? <button type="button" className="link" onClick={() => switchTo("login")}>Log in</button></p>
        )}
      </form>
    </div>
  );
}
