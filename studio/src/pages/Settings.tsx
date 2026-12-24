import { FormEvent, useEffect, useState } from "react";
import { api, Me, ReelStyle, Settings as S } from "../api";
import StyleEditor from "../components/StyleEditor";

function Section({ id, title, done, children }: { id: string; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <section className="settings-card" id={id} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{title}{done !== undefined && <span className={`pill ${done ? "pill-ok" : "pill-todo"}`}>{done ? "Done" : "To do"}</span>}</h2>
      {children}
    </section>
  );
}

export default function Settings({ me, query, onChanged }: { me: Me; query: URLSearchParams; onChanged: () => void }) {
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState("");
  const load = () => api.settings().then(setS).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  if (error && !s) return <p className="error">{error}</p>;
  if (!s) return <p className="muted pad">Loading…</p>;
  const refresh = () => { load(); onChanged(); };

  return (
    <div className="settings">
      <h1>Settings</h1>
      <p className="muted">Everything here is private to your account. Keys are stored encrypted and never shown again in full.</p>
      <Instagram s={s} me={me} query={query} onChanged={refresh} />
      <Keys s={s} me={me} onChanged={refresh} />
      <DefaultLook initial={s.style} me={me} />
      <Password />
    </div>
  );
}

// ---------------------------------------------------------------- Instagram
function Instagram({ s, me, query, onChanged }: { s: S; me: Me; query: URLSearchParams; onChanged: () => void }) {
  const [token, setToken] = useState("");
  const [igId, setIgId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(query.get("ig") === "connected" ? "Instagram connected." : "");
  const [err, setErr] = useState(query.get("ig_error") || "");

  async function connect() {
    setBusy(true); setErr("");
    try { location.href = (await api.igStart()).url; } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  async function paste(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try { const r = await api.igToken(token, igId || undefined); setMsg(`Connected as @${r.username}.`); setToken(""); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function disconnect() {
    if (!confirm("Disconnect Instagram? Scheduled reels won't post until you connect again.")) return;
    await api.igDisconnect(); setMsg(""); onChanged();
  }

  const ig = s.instagram;
  return (
    <Section id="instagram" title="1. Instagram" done={!!ig}>
      {msg && <p className="notice" role="status">{msg}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {ig ? (
        <div className="connected">
          <p>Posting to <strong>{ig.username ? `@${ig.username}` : `account ${ig.user_id}`}</strong>
            {ig.via === "worker-secrets" && <span className="muted"> (from the website's IG secrets)</span>}</p>
          {ig.via === "connected" && <button className="btn btn-quiet btn-small" onClick={disconnect}>Disconnect</button>}
        </div>
      ) : (
        <p>Your Instagram must be a <strong>Professional</strong> account (Creator or Business). Reels are posted as trial reels.</p>
      )}
      {me.ig_connect && (
        <button className="btn btn-ink" disabled={busy} onClick={connect}>{ig ? "Connect a different account" : "Connect Instagram"}</button>
      )}
      {me.ig_connect && !ig && (
        <p className="hint">First time? Ask the admin to add your Instagram username as a tester, then accept the invite in
          Instagram: Settings, Website permissions (or Apps and websites), Tester invites.</p>
      )}
      <details className="more" open={!me.ig_connect && !ig}>
        <summary>{me.ig_connect ? "Or paste an access token" : "Paste an access token"}</summary>
        <form onSubmit={paste}>
          <label htmlFor="igtok">Access token</label>
          <input id="igtok" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false}
            placeholder="From the Meta dashboard: Instagram, API setup, Generate token" />
          {token.startsWith("EAA") && (
            <>
              <label htmlFor="igid">Instagram account ID</label>
              <input id="igid" value={igId} onChange={(e) => setIgId(e.target.value)} inputMode="numeric" />
            </>
          )}
          <button className="btn btn-quiet" disabled={busy || token.length < 20}>Save token</button>
        </form>
      </details>
    </Section>
  );
}

// ---------------------------------------------------------------- AI keys
function Keys({ s, me, onChanged }: { s: S; me: Me; onChanged: () => void }) {
  const [gemini, setGemini] = useState("");
  const [cfAcc, setCfAcc] = useState(s.keys.cf_account);
  const [cfTok, setCfTok] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try {
      await api.saveKeys({ gemini, cf_account: cfAcc, cf_token: cfTok });
      setGemini(""); setCfTok(""); onChanged();
      const c = await api.check();
      setMsg(`Saved. Script writing: ${c.writer}. Pictures: ${c.pictures}.`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function clear(k: string) { await api.saveKeys({ clear: [k] }); onChanged(); }

  return (
    <Section id="keys" title="2. Your free AI keys" done={me.setup.writer}>
      <form onSubmit={save}>
        <h3>Gemini (writes the scripts)</h3>
        <ol className="how">
          <li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a> and sign in with Google.</li>
          <li>Press <strong>Create API key</strong> and copy it.</li>
        </ol>
        <label htmlFor="gem">Gemini API key {s.keys.gemini && <span className="saved">saved {s.keys.gemini}</span>}</label>
        <input id="gem" value={gemini} onChange={(e) => setGemini(e.target.value)} autoComplete="off" spellCheck={false}
          placeholder={s.keys.gemini ? "Paste a new key to replace it" : "AIza…"} />
        {s.fallback?.gemini && !s.keys.gemini && <p className="hint">Empty is fine for you: the website's own GEMINI_API_KEY is used.</p>}
        {s.keys.gemini && <button type="button" className="link small" onClick={() => clear("gemini")}>Remove saved key</button>}

        <h3>Cloudflare (draws the AI pictures)</h3>
        <ol className="how">
          <li>Make a free account at <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noreferrer">dash.cloudflare.com</a> (no card needed).</li>
          <li>Copy your <strong>Account ID</strong>: it's the long code in the browser address right after <code>dash.cloudflare.com/</code>.</li>
          <li>Click your profile icon (top right), <strong>Profile, API Tokens, Create Token</strong>, use the <strong>Workers AI</strong> template, then Continue, Create Token, and copy it.</li>
        </ol>
        <div className="field-row">
          <div>
            <label htmlFor="cfacc">Account ID</label>
            <input id="cfacc" value={cfAcc} onChange={(e) => setCfAcc(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <div>
            <label htmlFor="cftok">API token {s.keys.cf_token && <span className="saved">saved {s.keys.cf_token}</span>}</label>
            <input id="cftok" value={cfTok} onChange={(e) => setCfTok(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder={s.keys.cf_token ? "Paste a new token to replace it" : ""} />
          </div>
        </div>
        <p className="hint">Without this, scenes use free stock photos or the pictures and clips you upload.</p>
        {s.keys.cf_token && <button type="button" className="link small" onClick={() => clear("cf_token")}>Remove saved token</button>}

        {msg && <p className="notice" role="status">{msg}</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="actions">
          <button className="btn btn-ink" disabled={busy}>{busy ? "Saving and testing…" : "Save and test"}</button>
        </div>
      </form>
    </Section>
  );
}

// ---------------------------------------------------------------- default look
function DefaultLook({ initial, me }: { initial: ReelStyle; me: Me }) {
  const [style, setStyle] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function save() {
    setBusy(true); setMsg("");
    try { const r = await api.saveStyle(style); setStyle(r.style); setDirty(false); setMsg("Saved. New reels will start with this look."); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <Section id="look" title="3. Your default look">
      <p className="muted">New reels start with this. You can still change the look of each reel on its Style tab.</p>
      <StyleEditor style={style} fonts={me.fonts} uploads={me.uploads} onChange={(s) => { setStyle(s); setDirty(true); setMsg(""); }} />
      {msg && <p className="notice" role="status">{msg}</p>}
      <div className="actions">
        <button className="btn btn-ink" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save default look"}</button>
        {dirty && <span className="muted">Unsaved changes</span>}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- password
function Password() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setMsg(""); setErr("");
    try { await api.changePassword(current, next); setMsg("Password changed. Other devices are logged out."); setCurrent(""); setNext(""); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  return (
    <Section id="password" title="Password">
      <form onSubmit={submit} className="field-row">
        <div><label htmlFor="cur">Current password</label>
          <input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></div>
        <div><label htmlFor="new">New password</label>
          <input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></div>
        <div className="actions"><button className="btn btn-quiet" disabled={!current || next.length < 8}>Change password</button></div>
      </form>
      {msg && <p className="notice" role="status">{msg}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </Section>
  );
}
