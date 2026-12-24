import { useCallback, useEffect, useMemo, useState } from "react";
import { api, day, Me, Reel, Scene, Script, STATUS_TEXT, when } from "../api";
import type { Go } from "../App";
import StyleEditor from "../components/StyleEditor";
import { MediaThumb, UploadButton } from "../components/Upload";

const EDITABLE = ["draft", "ready", "failed", "rejected"];
const BUSY = ["rendering", "queued", "posting"];

function localInputValue(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function ReelPage({ id, me, go }: { id: string; me: Me; go: Go }) {
  const [tab, setTab] = useState<"scenes" | "style">("scenes");
  const [reel, setReel] = useState<Reel | null>(null);
  const [script, setScript] = useState<Script | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [scheduleAt, setScheduleAt] = useState(() => {
    const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return localInputValue(d);
  });
  const [showSchedule, setShowSchedule] = useState(false);

  const apply = useCallback((r: Reel) => { setReel(r); setScript(r.script); setDirty(false); }, []);

  useEffect(() => { api.reel(id).then(apply).catch((e) => setError(e.message)); }, [id, apply]);

  // keep checking while something is happening in the background
  useEffect(() => {
    if (!reel || !BUSY.includes(reel.status)) return;
    const t = setInterval(() => api.reel(id).then((r) => { if (r.status !== reel.status) apply(r); }).catch(() => {}), 8000);
    return () => clearInterval(t);
  }, [reel, id, apply]);

  const editable = !!reel && EDITABLE.includes(reel.status);

  async function run<T>(label: string, fn: () => Promise<T>, done?: string) {
    setBusy(label); setError(""); setNotice("");
    try { const r = await fn(); if (r && typeof r === "object" && "status" in (r as object)) apply(r as unknown as Reel); if (done) setNotice(done); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(""); }
  }

  const edit = (fn: (s: Script) => Script) => { setScript((s) => (s ? fn(s) : s)); setDirty(true); };
  const editScene = (i: number, patch: Partial<Scene>) =>
    edit((s) => ({ ...s, scenes: s.scenes.map((sc, j) => (j === i ? { ...sc, ...patch } : sc)) }));
  const moveScene = (i: number, d: -1 | 1) => edit((s) => {
    const scenes = [...s.scenes]; const j = i + d;
    if (j < 0 || j >= scenes.length) return s;
    [scenes[i], scenes[j]] = [scenes[j], scenes[i]];
    return { ...s, scenes };
  });
  const removeScene = (i: number) => edit((s) => ({ ...s, scenes: s.scenes.filter((_, j) => j !== i) }));
  const addScene = () => edit((s) => ({ ...s, scenes: [...s.scenes, { voice: "", text: "", visual: "" }] }));

  const seconds = useMemo(() => {
    if (!script) return 0;
    const words = script.scenes.reduce((n, s) => n + (s.voice ? s.voice.split(/\s+/).length : 0), 0);
    const silent = script.scenes.reduce((n, s) => n + (s.voice ? 0 : s.hold || 3) + (s.pause_after || 0), 0);
    return Math.round(words / 2.9 + script.scenes.length * 0.45 + silent);
  }, [script]);

  if (error && !reel) return <p className="error pad">{error}</p>;
  if (!reel || !script) return <p className="muted pad">Loading…</p>;

  const save = () => run("save", () => api.save(reel.id, script), "Saved.");
  const makeVideo = () => run("render", async () => {
    if (dirty) await api.save(reel.id, script);
    return api.act(reel.id, "render");
  });

  return (
    <div className="reel">
      <div className="reel-head">
        <a href="#/" className="back">All reels</a>
        <h1>{reel.title}</h1>
        <p className={`status s-${reel.status}`}>
          <span className={`dot s-${reel.status}`} aria-hidden="true" />
          {STATUS_TEXT[reel.status]}
          {reel.status === "scheduled" && reel.scheduled_at ? ` for ${when(reel.scheduled_at)}` : ""}
          <span className="muted">{` (${reel.profile}, ${script.scenes.length} scenes, about ${seconds}s)`}</span>
        </p>
      </div>

      <div className="reel-grid">
        {/* ---------- left: preview + actions ---------- */}
        <aside className="stage">
          <div className="phone">
            {reel.video_url ? (
              <video src={reel.video_url} controls playsInline preload="metadata" />
            ) : (
              <div className={`phone-empty ${reel.status === "rendering" ? "is-working" : ""}`}>
                {reel.status === "rendering"
                  ? <><span className="spinner" /><p>Making your video</p><small>Usually 3 to 8 minutes. You can leave this page.</small></>
                  : <><p>No video yet</p><small>Check the scenes, then make the video.</small></>}
              </div>
            )}
          </div>

          <div className="panel">
            {reel.error && reel.status === "failed" && <p className="error">{reel.error}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {notice && <p className="notice" role="status">{notice}</p>}

            {(reel.status === "draft" || reel.status === "rejected" || (reel.status === "failed" && !reel.video_url)) && (
              <div className="stack">
                <button className="btn btn-ink btn-block" disabled={!!busy || !script.scenes.length} onClick={makeVideo}>
                  {busy === "render" ? "Starting…" : "Make the video"}
                </button>
                {["draft", "rejected", "failed"].includes(reel.status) && (
                  <button className="btn btn-quiet btn-block" disabled={!!busy}
                    onClick={() => confirm("Delete this reel?") && run("delete", async () => { await api.remove(reel.id); go("/"); })}>
                    Delete
                  </button>
                )}
              </div>
            )}

            {(reel.status === "ready" || (reel.status === "failed" && reel.video_url) || reel.status === "scheduled") && (
              <div className="stack">
                <button className="btn btn-gold btn-block" disabled={!!busy}
                  onClick={() => run("post", () => api.act(reel.id, "post-now"), "Posting within a minute.")}>
                  {reel.status === "scheduled" ? "Post now instead" : "Post now"}
                </button>
                {!showSchedule ? (
                  <button className="btn btn-ink-outline btn-block" disabled={!!busy} onClick={() => setShowSchedule(true)}>
                    {reel.status === "scheduled" ? "Change time" : "Schedule"}
                  </button>
                ) : (
                  <div className="schedule">
                    <label htmlFor="at">Post on</label>
                    <input id="at" type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
                    <div className="row-btns">
                      <button className="btn btn-ink" disabled={!!busy}
                        onClick={() => run("schedule", () => api.schedule(reel.id, new Date(scheduleAt).toISOString()), "Scheduled.")
                          .then(() => setShowSchedule(false))}>
                        Schedule
                      </button>
                      <button className="btn btn-quiet" onClick={() => setShowSchedule(false)}>Cancel</button>
                    </div>
                  </div>
                )}
                {reel.status === "scheduled" && (
                  <button className="btn btn-quiet btn-block" disabled={!!busy} onClick={() => run("unschedule", () => api.act(reel.id, "unschedule"), "Unscheduled. It won't post until you choose.")}>
                    Unschedule
                  </button>
                )}
                {reel.status !== "scheduled" && (
                  <button className="btn btn-danger-quiet btn-block" disabled={!!busy}
                    onClick={() => confirm("Reject this reel? It won't be posted.") && run("reject", () => api.act(reel.id, "reject"))}>
                    Reject
                  </button>
                )}
              </div>
            )}

            {reel.status === "queued" && (
              <div className="stack">
                <p>Posting within the next minute.</p>
                <button className="btn btn-quiet btn-block" onClick={() => run("unschedule", () => api.act(reel.id, "unschedule"))}>Cancel</button>
              </div>
            )}
            {reel.status === "posting" && <p><span className="spinner small" /> Instagram is processing the video. This takes a minute or two.</p>}
            {reel.status === "posted" && (
              <>
                <p className="notice">Posted as a trial reel. In Instagram, check how it does and tap "Share to everyone" when you're happy.</p>
                <button className="btn btn-quiet btn-block" disabled={!!busy}
                  onClick={() => confirm("Remove this reel from Reel Studio? It stays on Instagram.") && run("delete", async () => { await api.remove(reel.id); go("/"); })}>
                  Remove from Reel Studio
                </button>
              </>
            )}
            {reel.download_url && (
              <div className="download">
                <a className="btn btn-ink-outline btn-block" href={reel.download_url} download>Download video</a>
                {reel.video_expires && <p className="hint">Kept until {day(reel.video_expires)}, then deleted to save space.</p>}
              </div>
            )}
          </div>

          <div className="panel">
            <label htmlFor="caption">Caption</label>
            <textarea id="caption" rows={5} value={script.caption} disabled={!editable}
              onChange={(e) => edit((s) => ({ ...s, caption: e.target.value }))} />
            <label htmlFor="tags">Hashtags</label>
            <input id="tags" value={script.hashtags.join(" ")} disabled={!editable}
              onChange={(e) => edit((s) => ({ ...s, hashtags: e.target.value.split(/[\s,]+/).filter(Boolean) }))} />
            <details>
              <summary>What gets posted</summary>
              <pre className="caption-preview">{reel.full_caption}</pre>
            </details>
          </div>
        </aside>

        {/* ---------- right: storyboard ---------- */}
        <section className="board" aria-label="Scenes">
          <div className="board-head">
            <div className="segmented small" role="tablist" aria-label="Edit">
              <button type="button" role="tab" aria-selected={tab === "scenes"} onClick={() => setTab("scenes")}>Scenes</button>
              <button type="button" role="tab" aria-selected={tab === "style"} onClick={() => setTab("style")}>Style</button>
            </div>
            {editable && (
              <div className="row-btns">
                {dirty && <span className="muted">Unsaved changes</span>}
                <button className="btn btn-quiet" disabled={!dirty || !!busy} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</button>
              </div>
            )}
          </div>
          {editable && reel.video_url && dirty && (
            <p className="hint">Changing scenes or the style means making the video again. Caption-only changes keep this video.</p>
          )}
          {tab === "style" && (
            <StyleEditor style={script.style} fonts={me.fonts} uploads={me.uploads} disabled={!editable}
              onChange={(st) => edit((s) => ({ ...s, style: st }))} />
          )}
          {tab === "scenes" && <>
          {!editable && <p className="hint">Scenes are locked while the reel is {STATUS_TEXT[reel.status].toLowerCase()}.</p>}

          <label htmlFor="title" className="sr">Title</label>
          <input id="title" className="title-input" value={script.title} disabled={!editable}
            onChange={(e) => edit((s) => ({ ...s, title: e.target.value }))} />

          <ol className="scenes">
            {script.scenes.map((sc, i) => (
              <li key={i} className={`scene ${sc.voice ? "" : "is-silent"}`}>
                <div className="scene-num" aria-hidden="true">{i + 1}</div>
                <div className="scene-body">
                  <label>Headline on screen</label>
                  <input value={sc.text} disabled={!editable} placeholder="Short headline. *Stars* make words gold."
                    onChange={(e) => editScene(i, { text: e.target.value })} />
                  <label>Spoken line</label>
                  <textarea rows={2} value={sc.voice} disabled={!editable} placeholder="Leave empty for a silent text card"
                    onChange={(e) => editScene(i, { voice: e.target.value })} />
                  {sc.media ? (
                    <div className="scene-media">
                      <MediaThumb media={sc.media} />
                      <span className="media-name">Your {sc.media.kind === "video" ? "clip" : "picture"}
                        {sc.media.kind === "video" && <small>Muted and looped to fit the scene</small>}</span>
                      {editable && (
                        <button type="button" className="btn btn-danger-quiet btn-small"
                          onClick={() => editScene(i, { media: undefined })}>Use AI picture instead</button>
                      )}
                    </div>
                  ) : (
                    <details open={!sc.visual ? false : undefined}>
                      <summary>Picture{sc.visual ? `: ${sc.visual.slice(0, 60)}${sc.visual.length > 60 ? "…" : ""}` : ""}</summary>
                      <textarea rows={2} value={sc.visual || ""} disabled={!editable}
                        placeholder="Describe the picture: things, people, setting. No words or numbers."
                        onChange={(e) => editScene(i, { visual: e.target.value })} />
                    </details>
                  )}
                  <div className="scene-foot">
                    <label className="inline">Pause after
                      <input type="number" min={0} max={10} step={0.5} value={sc.pause_after || 0} disabled={!editable}
                        onChange={(e) => editScene(i, { pause_after: Number(e.target.value) || 0 })} /> s
                    </label>
                    {editable && me.uploads && (
                      <UploadButton kind="visual" label={sc.media ? "Replace picture or clip" : "Use my own picture or clip"}
                        onUploaded={(m) => editScene(i, { media: m })} />
                    )}
                    {editable && (
                      <span className="scene-tools">
                        <button type="button" className="icon-btn" aria-label={`Move scene ${i + 1} up`} disabled={i === 0} onClick={() => moveScene(i, -1)}>↑</button>
                        <button type="button" className="icon-btn" aria-label={`Move scene ${i + 1} down`} disabled={i === script.scenes.length - 1} onClick={() => moveScene(i, 1)}>↓</button>
                        <button type="button" className="icon-btn danger" aria-label={`Remove scene ${i + 1}`} onClick={() => removeScene(i)}>✕</button>
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {editable && <button className="btn btn-quiet add-scene" onClick={addScene}>Add a scene</button>}
          </>}
          {editable && (
            <div className="board-foot">
              <button className="btn btn-quiet" disabled={!dirty || !!busy} onClick={save}>Save</button>
              <button className="btn btn-ink" disabled={!!busy || !script.scenes.length} onClick={makeVideo}>
                {reel.video_url ? "Make the video again" : "Make the video"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
