import { FormEvent, useState } from "react";
import { api } from "../api";

export default function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try { await api.login(password); onDone(); }
    catch (err) { setError(err instanceof Error ? err.message : "Couldn't log in"); }
    finally { setBusy(false); }
  }

  return (
    <div className="login">
      <form onSubmit={submit} className="login-card">
        <div className="login-phone" aria-hidden="true"><span /></div>
        <h1>Reel Studio</h1>
        <p className="muted">Write, preview and post your reels.</p>
        <label htmlFor="pw">Password</label>
        <input id="pw" type="password" autoComplete="current-password" value={password} autoFocus
          onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-ink btn-block" disabled={busy || !password}>{busy ? "Checking…" : "Log in"}</button>
      </form>
    </div>
  );
}
