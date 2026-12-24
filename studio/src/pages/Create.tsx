import { FormEvent, useState } from "react";
import { api, Me } from "../api";
import type { Go } from "../App";

const LENGTHS = [{ label: "Short (~30s)", value: 30 }, { label: "Normal (~40s)", value: 40 },
  { label: "Longer (~60s)", value: 60 }, { label: "Long (~75s)", value: 75 }];

const SCRIPT_EXAMPLE = `SCENE 1
Visual: A house on four sturdy stilts, 3D icon style
VO: The house stands on four legs.
Text: *4* legs
PAUSE 1

SCENE 2
VO: (none)
Text: For general education only.`;

export default function Create({ me, go }: { me: Me; go: Go }) {
  const [mode, setMode] = useState<"idea" | "script">("idea");
  const [profile, setProfile] = useState(me.default_profile);
  const [seconds, setSeconds] = useState(40);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const reel = await api.draft({ mode, profile, seconds: mode === "idea" ? seconds : undefined, text });
      go(`/reel/${encodeURIComponent(reel.id)}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong"); setBusy(false); }
  }

  return (
    <form className="create" onSubmit={submit}>
      <h1>New reel</h1>
      <div className="segmented" role="tablist" aria-label="How to start">
        <button type="button" role="tab" aria-selected={mode === "idea"} onClick={() => setMode("idea")}>Write it for me</button>
        <button type="button" role="tab" aria-selected={mode === "script"} onClick={() => setMode("script")}>I have a script</button>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="profile">Profile</label>
          <select id="profile" value={profile} onChange={(e) => setProfile(e.target.value)}>
            {me.profiles.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
          <p className="hint">{me.profiles.find((p) => p.name === profile)?.description}</p>
        </div>
        {mode === "idea" && (
          <div className="field">
            <label htmlFor="len">Length</label>
            <select id="len" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
              {LENGTHS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="field">
        <label htmlFor="text">{mode === "idea" ? "Your idea" : "Your script"}</label>
        <textarea id="text" value={text} onChange={(e) => setText(e.target.value)}
          rows={mode === "idea" ? 4 : 16} className={mode === "script" ? "mono" : ""}
          placeholder={mode === "idea" ? "e.g. Why medical cards have a co-payment, explained simply" : SCRIPT_EXAMPLE} />
        <p className="hint">
          {mode === "idea"
            ? me.writer ? `${me.writer} writes the script. You can edit every scene before making the video.` : <>Add your free Gemini key in <a href="#/settings">Settings</a> to use this.</>
            : "Every VO and Text line is kept exactly as written. Use SCENE, Visual:, VO:, Text: and PAUSE lines."}
        </p>
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn btn-ink" disabled={busy || (mode === "script" && !text.trim())}>
          {busy ? (mode === "idea" ? "Writing your script…" : "Reading your script…") : mode === "idea" ? "Write the script" : "Use this script"}
        </button>
        {busy && <span className="muted">This can take up to a minute.</span>}
      </div>
    </form>
  );
}
