import { useRef, useState } from "react";
import { Media, uploadFile } from "../api";

const ACCEPT: Record<string, string> = {
  image: "image/*",
  video: "video/*",
  audio: "audio/*",
  visual: "image/*,video/*",
};

/** A button that picks a file and uploads it. kind "visual" = a picture or a clip. */
export function UploadButton({ kind, label, onUploaded, disabled, className = "btn btn-quiet btn-small" }: {
  kind: "image" | "video" | "audio" | "visual"; label: string; onUploaded: (m: Media) => void; disabled?: boolean; className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    const k: Media["kind"] = kind === "visual" ? (file.type.startsWith("video/") ? "video" : "image") : kind;
    setError(""); setProgress(0);
    try { onUploaded(await uploadFile(file, k, setProgress)); }
    catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    finally { setProgress(null); if (input.current) input.current.value = ""; }
  }

  return (
    <span className="upload">
      <input ref={input} type="file" accept={ACCEPT[kind]} hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" className={className} disabled={disabled || progress !== null} onClick={() => input.current?.click()}>
        {progress !== null ? `Uploading ${Math.round(progress * 100)}%` : label}
      </button>
      {error && <span className="upload-error" role="alert">{error}</span>}
    </span>
  );
}

/** Small preview of an uploaded picture or clip. */
export function MediaThumb({ media }: { media: Media }) {
  if (media.kind === "video") return <video className="thumb" src={media.url} muted playsInline preload="metadata" />;
  if (media.kind === "audio") return <audio className="thumb-audio" src={media.url} controls preload="none" />;
  return <img className="thumb" src={media.url.replace("/upload/", "/upload/w_240,h_240,c_fill/")} alt="" />;
}
