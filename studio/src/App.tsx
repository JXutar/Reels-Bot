import { useCallback, useEffect, useState } from "react";
import { api, ApiError, Me } from "./api";
import Login from "./pages/Login";
import Library from "./pages/Library";
import Create from "./pages/Create";
import ReelPage from "./pages/ReelPage";

export type Go = (path: string) => void;

function useRoute(): [string, Go] {
  const [path, setPath] = useState(() => location.hash.slice(1) || "/");
  useEffect(() => {
    const on = () => setPath(location.hash.slice(1) || "/");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return [path, useCallback((p: string) => { location.hash = p; }, [])];
}

export default function App() {
  const [path, go] = useRoute();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "in" | "out">("loading");

  const load = useCallback(() => {
    api.me().then((m) => { setMe(m); setState("in"); })
      .catch((e) => setState(e instanceof ApiError && e.status === 401 ? "out" : "out"));
  }, []);
  useEffect(load, [load]);

  if (state === "loading") return <div className="boot" aria-busy="true" />;
  if (state === "out" || !me) return <Login onDone={load} />;

  const reel = path.match(/^\/reel\/(.+)$/);
  return (
    <div className="shell">
      <header className="topbar">
        <a href="#/" className="wordmark" aria-label="Reel Studio home">
          <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="20" y="10" width="24" height="44" rx="5" fill="none" stroke="currentColor" strokeWidth="5"/><path d="M28 25v14l11-7z" fill="currentColor"/></svg>
          Reel Studio
        </a>
        <nav>
          {path !== "/new" && <a className="btn btn-gold" href="#/new">New reel</a>}
          <button className="btn btn-quiet" onClick={() => api.logout().then(() => setState("out"))}>Log out</button>
        </nav>
      </header>
      <main>
        {path === "/new" ? <Create me={me} go={go} />
          : reel ? <ReelPage id={decodeURIComponent(reel[1])} go={go} />
          : <Library go={go} />}
      </main>
    </div>
  );
}
