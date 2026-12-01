import { useEffect, useState } from "react";
import { api, ReelSummary, STATUS_TEXT, when } from "../api";
import type { Go } from "../App";

const GROUPS: { title: string; statuses: string[]; empty?: string }[] = [
  { title: "Needs you", statuses: ["ready", "draft", "failed"] },
  { title: "In progress", statuses: ["rendering", "queued", "posting"] },
  { title: "Scheduled", statuses: ["scheduled"] },
  { title: "Posted", statuses: ["posted"] },
  { title: "Rejected", statuses: ["rejected"] },
];

export default function Library({ go }: { go: Go }) {
  const [reels, setReels] = useState<ReelSummary[] | null>(null);
  const [error, setError] = useState("");
  const [check, setCheck] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    let stop = false;
    const load = () => api.reels().then((r) => { if (!stop) setReels(r); }).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 15000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!reels) return <p className="muted pad">Loading your reels…</p>;

  if (!reels.length) {
    return (
      <section className="empty">
        <h1>No reels yet</h1>
        <p>Start with an idea, or paste a script you've already written.</p>
        <button className="btn btn-gold" onClick={() => go("/new")}>Make your first reel</button>
      </section>
    );
  }

  return (
    <div className="library">
      {GROUPS.map((g) => {
        const list = reels.filter((r) => g.statuses.includes(r.status))
          .sort((a, b) => g.title === "Scheduled" ? (a.scheduled_at || "").localeCompare(b.scheduled_at || "") : b.updated_at.localeCompare(a.updated_at));
        if (!list.length) return null;
        return (
          <section key={g.title} className="group">
            <h2>{g.title} <span className="count">{list.length}</span></h2>
            <ul>
              {list.map((r) => (
                <li key={r.id}>
                  <a href={`#/reel/${encodeURIComponent(r.id)}`} className="row">
                    <span className={`dot s-${r.status}`} aria-hidden="true" />
                    <span className="row-main">
                      <span className="row-title">{r.title}</span>
                      <span className="row-meta">
                        {STATUS_TEXT[r.status]}
                        {r.status === "scheduled" && r.scheduled_at ? `, ${when(r.scheduled_at)}` : ""}
                        {r.status === "failed" && r.error ? `: ${r.error.slice(0, 80)}` : ""}
                      </span>
                    </span>
                    <span className="row-side">{r.profile}<br />{r.scenes} scenes</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <footer className="lib-foot">
        <button className="btn btn-quiet" onClick={() => api.check().then(setCheck).catch((e) => setCheck({ error: e.message }))}>
          Check connections
        </button>
        {check && <dl className="check">{Object.entries(check).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </footer>
    </div>
  );
}
