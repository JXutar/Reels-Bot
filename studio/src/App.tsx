import { useCallback, useEffect, useState } from "react";
import { api, Me } from "./api";
import Login from "./pages/Login";
import Library from "./pages/Library";
import Create from "./pages/Create";
import ReelPage from "./pages/ReelPage";
import Settings from "./pages/Settings";
import Admin from "./pages/Admin";

export type Go = (path: string) => void;

function useRoute(): [string, URLSearchParams, Go] {
  const read = () => location.hash.slice(1) || "/";
  const [full, setFull] = useState(read);
  useEffect(() => {
    const on = () => setFull(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const [path, q = ""] = full.split("?");
  return [path, new URLSearchParams(q), useCallback((p: string) => { location.hash = p; }, [])];
}

export default function App() {
  const [path, query, go] = useRoute();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "in" | "out">("loading");

  const load = useCallback(() => {
    api.me().then((m) => { setMe(m); setState("in"); }).catch(() => setState("out"));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { if (state === "in" && path === "/join") go("/"); }, [state, path, go]);

  if (state === "loading") return <div className="boot" aria-busy="true" />;
  if (state === "out" || !me) return <Login onDone={load} />;

  const reel = path.match(/^\/reel\/(.+)$/);
  const needsSetup = !me.setup.instagram || !me.setup.writer;
  return (
    <div className="shell">
      <header className="topbar">
        <a href="#/" className="wordmark" aria-label="Reel Studio home">
          <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="20" y="10" width="24" height="44" rx="5" fill="none" stroke="currentColor" strokeWidth="5"/><path d="M28 25v14l11-7z" fill="currentColor"/></svg>
          <span className="wordmark-text">Reel Studio</span>
        </a>
        <nav aria-label="Main">
          {path !== "/new" && <a className="btn btn-gold" href="#/new">New reel</a>}
          {me.user.is_admin && <a className={`navlink ${path === "/admin" ? "is-on" : ""}`} href="#/admin">People</a>}
          <a className={`navlink ${path === "/settings" ? "is-on" : ""}`} href="#/settings" title={`Signed in as ${me.user.username}`}>
            Settings{needsSetup && <span className="nav-dot" aria-label="(setup not finished)" />}
          </a>
          <button className="navlink" onClick={() => api.logout().then(() => setState("out"))}>Log out</button>
        </nav>
      </header>
      <main>
        {needsSetup && path !== "/settings" && (
          <a className="setup-banner" href="#/settings">
            <strong>Finish setting up</strong>
            <span>{[!me.setup.instagram && "connect your Instagram", !me.setup.writer && "add your free Gemini key"].filter(Boolean).join(" and ")}
              {" "}so you can write and post reels.</span>
          </a>
        )}
        {path === "/new" ? <Create me={me} go={go} />
          : path === "/settings" ? <Settings me={me} query={query} onChanged={load} />
          : path === "/admin" && me.user.is_admin ? <Admin me={me} />
          : reel ? <ReelPage id={decodeURIComponent(reel[1])} me={me} go={go} />
          : <Library go={go} />}
      </main>
    </div>
  );
}
