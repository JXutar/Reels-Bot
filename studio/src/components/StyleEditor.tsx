import { FONT_CSS, FONT_WEIGHT, ReelStyle } from "../api";
import { MediaThumb, UploadButton } from "./Upload";

const SIZES: { v: ReelStyle["caption"]["size"]; label: string }[] = [{ v: "S", label: "Small" }, { v: "M", label: "Medium" }, { v: "L", label: "Large" }];
const POSITIONS: { v: ReelStyle["caption"]["position"]; label: string }[] = [
  { v: "under", label: "Under the picture" }, { v: "over", label: "On the picture" }, { v: "bottom", label: "Near the bottom" }];

function Color({ id, label, value, onChange, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="color-field">
      <label htmlFor={id}>{label}</label>
      <span className="color-pick">
        <input id={id} type="color" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.toUpperCase())} />
        <code>{value}</code>
      </span>
    </div>
  );
}

/** What the reel will look like, roughly: colours, fonts, positions. */
export function StylePreview({ style }: { style: ReelStyle }) {
  const c = style.caption, b = style.brand;
  const font = { fontFamily: FONT_CSS[c.font], fontWeight: FONT_WEIGHT[c.font] || 400 };
  const capTop = c.position === "over" ? "63%" : c.position === "bottom" ? "88%" : "79%";
  const words = ["ONE", "SMALL", "STEP"].map((w) => (c.uppercase ? w : w.charAt(0) + w.slice(1).toLowerCase()));
  return (
    <div className="mini-reel" style={{ background: `radial-gradient(90% 50% at 100% 0%, ${b.accent}40, transparent 70%), linear-gradient(${b.bg}, #000000 140%)` }}
      aria-label="Preview of the look">
      {b.logo && <img className="mini-logo" src={b.logo.url.replace("/upload/", "/upload/w_80,h_80,c_fit/")} alt="" />}
      <div className="mini-title" style={font}>{c.uppercase ? "THE " : "The "}<span style={{ color: b.accent }}>{c.uppercase ? "BIG" : "big"}</span>{c.uppercase ? " IDEA" : " idea"}</div>
      <div className="mini-frame" />
      <div className="mini-cap" style={{ ...font, top: capTop, color: c.color, fontSize: c.size === "S" ? 13 : c.size === "L" ? 19 : 16 }}>
        {words[0]} <span style={{ color: c.highlight }}>{words[1]}</span> {words[2]}
      </div>
      {b.handle && <div className="mini-handle" style={{ top: c.position === "bottom" ? "95%" : "85%" }}>{b.handle}</div>}
    </div>
  );
}

export default function StyleEditor({ style, onChange, fonts, disabled, uploads }: {
  style: ReelStyle; onChange: (s: ReelStyle) => void; fonts: Record<string, string>; disabled?: boolean; uploads: boolean;
}) {
  const cap = (p: Partial<ReelStyle["caption"]>) => onChange({ ...style, caption: { ...style.caption, ...p } });
  const brand = (p: Partial<ReelStyle["brand"]>) => onChange({ ...style, brand: { ...style.brand, ...p } });
  const music = (p: Partial<ReelStyle["music"]>) => onChange({ ...style, music: { ...style.music, ...p } });

  return (
    <div className="style-editor">
      <StylePreview style={style} />

      <div className="style-groups">
        <fieldset disabled={disabled}>
          <legend>Captions</legend>
          <label>Font</label>
          <div className="font-grid" role="radiogroup" aria-label="Caption font">
            {Object.entries(fonts).map(([k, name]) => (
              <button type="button" key={k} role="radio" aria-checked={style.caption.font === k}
                className="font-chip" style={{ fontFamily: FONT_CSS[k], fontWeight: FONT_WEIGHT[k] || 400 }}
                onClick={() => cap({ font: k })}>{name}</button>
            ))}
          </div>
          <div className="field-row three">
            <div>
              <label htmlFor="cap-size">Size</label>
              <select id="cap-size" value={style.caption.size} onChange={(e) => cap({ size: e.target.value as any })}>
                {SIZES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="cap-pos">Position</label>
              <select id="cap-pos" value={style.caption.position} onChange={(e) => cap({ position: e.target.value as any })}>
                {POSITIONS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="cap-case">Letters</label>
              <select id="cap-case" value={style.caption.uppercase ? "up" : "normal"} onChange={(e) => cap({ uppercase: e.target.value === "up" })}>
                <option value="up">ALL CAPS</option><option value="normal">Normal</option>
              </select>
            </div>
          </div>
          <div className="field-row">
            <Color id="cap-color" label="Text colour" value={style.caption.color} onChange={(v) => cap({ color: v })} />
            <Color id="cap-hl" label="Word being spoken" value={style.caption.highlight} onChange={(v) => cap({ highlight: v })} />
          </div>
        </fieldset>

        <fieldset disabled={disabled}>
          <legend>Music</legend>
          {style.music.track ? (
            <div className="media-row">
              <MediaThumb media={style.music.track} />
              <span className="media-name">{style.music.track.name || "Your track"}</span>
              <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => music({ track: null })}>Remove</button>
            </div>
          ) : (
            <p className="hint">No music. Upload a track you're allowed to use (MP3, M4A or WAV, up to 40 MB).</p>
          )}
          {uploads && !disabled && (
            <UploadButton kind="audio" label={style.music.track ? "Replace track" : "Upload a track"} onUploaded={(m) => music({ track: m })} />
          )}
          {style.music.track && (
            <>
              <label htmlFor="vol">Music volume: {style.music.volume}%</label>
              <input id="vol" type="range" min={0} max={100} step={5} value={style.music.volume}
                onChange={(e) => music({ volume: Number(e.target.value) })} />
              <p className="hint">It plays quietly under the voice and fades out at the end.</p>
            </>
          )}
        </fieldset>

        <fieldset disabled={disabled}>
          <legend>Branding</legend>
          <label htmlFor="handle">Your handle at the bottom</label>
          <input id="handle" value={style.brand.handle} placeholder="@yourname (leave empty for none)"
            onChange={(e) => brand({ handle: e.target.value })} />

          <label>Logo in the corner</label>
          <div className="media-row">
            {style.brand.logo ? <MediaThumb media={style.brand.logo} /> : <span className="hint">None</span>}
            {uploads && !disabled && (
              <UploadButton kind="image" label={style.brand.logo ? "Replace" : "Upload a logo"} onUploaded={(m) => brand({ logo: m })} />
            )}
            {style.brand.logo && <button type="button" className="btn btn-danger-quiet btn-small" onClick={() => brand({ logo: null })}>Remove</button>}
          </div>

          <label htmlFor="endcard">End card</label>
          <input id="endcard" value={style.brand.end_card} placeholder="Text shown at the end, e.g. General education only"
            onChange={(e) => brand({ end_card: e.target.value })} />

          <div className="field-row">
            <Color id="bg" label="Background colour" value={style.brand.bg} onChange={(v) => brand({ bg: v })} />
            <Color id="accent" label="Headline *star* colour" value={style.brand.accent} onChange={(v) => brand({ accent: v })} />
          </div>

          <label htmlFor="art">Picture style</label>
          <input id="art" value={style.brand.art_style} placeholder="e.g. soft watercolour, pastel colours (empty = the profile's style)"
            onChange={(e) => brand({ art_style: e.target.value })} />
          <p className="hint">Added to every AI picture so they match.</p>
        </fieldset>
      </div>
    </div>
  );
}
