import { useEffect, useState } from "react";
import { AdminData, api, day, Me } from "../api";

export default function Admin({ me }: { me: Me }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState("");
  const [temp, setTemp] = useState<{ user: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const load = () => api.admin().then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function join(change: { open?: boolean; new_code?: boolean }) {
    const j = await api.setJoin(change);
    setData((d) => (d ? { ...d, join: j } : d));
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  }

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted pad">Loading…</p>;
  const link = `${location.origin}/#/join?code=${data.join.code}`;

  return (
    <div className="admin">
      <h1>People</h1>
      <p className="muted">Everyone gets their own private reels, Instagram and keys. Only you can see this page.</p>

      <section className="settings-card">
        <h2>Join link <span className={`pill ${data.join.open ? "pill-ok" : "pill-todo"}`}>{data.join.open ? "On" : "Off"}</span></h2>
        <p className="muted">Send this one link to everyone you want to join. It works for as many people as you like.</p>
        <div className={`fresh-code ${data.join.open ? "" : "is-off"}`}>
          <code className="join-url">{link}</code>
          <div className="row-btns">
            <button className="btn btn-gold btn-small" onClick={() => copy(link)} disabled={!data.join.open}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <button className="btn btn-quiet btn-small" onClick={() => join({ open: !data.join.open })}>
              {data.join.open ? "Turn joining off" : "Turn joining on"}
            </button>
            <button className="btn btn-quiet btn-small"
              onClick={() => confirm("Make a new link? The old link stops working. People who already joined aren't affected.") && join({ new_code: true })}>
              Make a new link
            </button>
          </div>
        </div>
        <p className="hint">{data.join.open
          ? "If the link gets shared too widely, make a new one or turn joining off."
          : "Joining is off: the link doesn't work until you turn it back on."}</p>
        {me.ig_connect && (
          <p className="hint">For someone's Connect Instagram button to work, also add their Instagram username in the Meta dashboard:
            App roles, Roles, Add people, Instagram Tester. They accept it inside Instagram.</p>
        )}
      </section>

      <section className="settings-card">
        <h2>Accounts <span className="count">{data.users.length}</span></h2>
        {temp && (
          <p className="notice">New password for <strong>{temp.user}</strong>: <code>{temp.password}</code>. Send it to them; they can change it in Settings.</p>
        )}
        <table className="people">
          <thead><tr><th>Username</th><th>Instagram</th><th>Reels</th><th>Joined</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id}>
                <td>{u.username}{u.is_admin && <span className="pill">admin</span>}</td>
                <td>{u.instagram ? (u.instagram.startsWith("(") ? <span className="muted">{u.instagram}</span> : `@${u.instagram}`) : <span className="muted">not connected</span>}</td>
                <td>{u.reels} <span className="muted">({u.posted} posted)</span></td>
                <td>{day(u.created_at)}</td>
                <td className="row-btns inline">
                  <button className="btn btn-quiet btn-small"
                    onClick={() => confirm(`Give ${u.username} a new password? They'll be logged out.`) &&
                      api.resetUser(u.id).then((r) => setTemp({ user: u.username, password: r.password }))}>
                    Reset password
                  </button>
                  {!u.is_admin && (
                    <button className="btn btn-danger-quiet btn-small"
                      onClick={() => confirm(`Remove ${u.username}? Their reels and videos are deleted too. This can't be undone.`) &&
                        api.removeUser(u.id).then(load)}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
