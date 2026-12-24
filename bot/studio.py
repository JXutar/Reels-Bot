"""Render job for Reel Studio (the website).

The website asks GitHub Actions to run `.github/workflows/studio-render.yml`, which runs:
    python -m bot studio-render <reel_id>
This fetches the reel (script, look, uploads and the owner's own AI keys) from the website, renders it with
the same engine as the Telegram bot, uploads the video to Cloudinary and reports the result back.

Privacy: this repo's Actions logs are public, so every key the website sends is masked (::add-mask::)
before anything else runs, and scrubbed out of any error message sent back.
"""
from __future__ import annotations

import copy
import os
import traceback
from pathlib import Path

import requests

from . import config, render, storage
from .config import OUT_DIR

# caption font keys (website) -> font family names in content/assets/fonts
FONT_FAMILIES = {
    "inter": "Inter ExtraBold", "montserrat": "Montserrat ExtraBold", "poppins": "Poppins", "bebas": "Bebas Neue",
    "anton": "Anton", "serif": "DM Serif Display", "marker": "Permanent Marker", "playful": "Luckiest Guy",
}
CAPTION_SIZES = {"S": (76, 68), "M": (92, 76), "L": (108, 84)}  # (subtitle size, headline size)
KEY_VARS = {"gemini": "GEMINI_API_KEY", "anthropic": "ANTHROPIC_API_KEY",
            "cf_account": "CLOUDFLARE_ACCOUNT_ID", "cf_token": "CLOUDFLARE_API_TOKEN"}
MAX_DOWNLOAD = 150 * 1024 * 1024

_secrets: list[str] = []


def _site() -> tuple[str, dict]:
    url = config.env("STUDIO_URL").rstrip("/")
    return url, {"x-engine-secret": config.env("STUDIO_ENGINE_SECRET"), "User-Agent": "reel-studio-engine"}


def _scrub(text: str) -> str:
    for s in _secrets:
        if s:
            text = text.replace(s, "***")
    return text


def _report(reel_id: str, payload: dict) -> None:
    url, headers = _site()
    if "error" in payload:
        payload["error"] = _scrub(payload["error"])
    r = requests.post(f"{url}/api/engine/reels/{reel_id}/result", json=payload, headers=headers, timeout=60)
    r.raise_for_status()


def apply_keys(keys: dict, is_admin: bool) -> None:
    """Use the reel owner's own keys. Only the admin may fall back to this repo's GitHub secrets."""
    for name, var in KEY_VARS.items():
        value = (keys.get(name) or "").strip()
        if value:
            print(f"::add-mask::{value}", flush=True)
            _secrets.append(value)
            os.environ[var] = value
        elif not is_admin:
            os.environ.pop(var, None)


def _download(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with requests.get(url, stream=True, timeout=180) as r:
        r.raise_for_status()
        size = 0
        with open(dest, "wb") as f:
            for chunk in r.iter_content(1 << 16):
                size += len(chunk)
                if size > MAX_DOWNLOAD:
                    raise RuntimeError("an uploaded file is too big (over 150 MB)")
                f.write(chunk)
    return dest


def _ext(url: str, fallback: str) -> str:
    tail = url.rsplit("/", 1)[-1].split("?")[0]
    return ("." + tail.rsplit(".", 1)[-1].lower()) if "." in tail else fallback


def _converted(url: str, transform: str) -> str:
    """Ask Cloudinary for a renderer-friendly copy (e.g. iPhone HEIC photos -> JPG)."""
    return url.replace("/upload/", f"/upload/{transform}/", 1) if "/upload/" in url else url


def _darker(hex_color: str, amount: float = 0.55) -> str:
    c = hex_color.lstrip("#")
    r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    return "#{:02X}{:02X}{:02X}".format(*(int(v * (1 - amount)) for v in (r, g, b)))


def apply_style(script: dict, profile: dict, style: dict, media_dir: Path) -> dict:
    """Turn the website's look settings into the renderer's profile settings (returns a new profile)."""
    profile = copy.deepcopy(profile)
    st = profile["style"]
    cap, brand, music = style.get("caption") or {}, style.get("brand") or {}, style.get("music") or {}

    # captions
    st["caption_font"] = FONT_FAMILIES.get(cap.get("font"), st.get("caption_font", "Inter ExtraBold"))
    sub_size, title_size = CAPTION_SIZES.get(cap.get("size") or "M", CAPTION_SIZES["M"])
    st["caption_size"], st["title_size"] = sub_size, title_size
    if cap.get("color"):
        st["text"] = cap["color"]
    if cap.get("highlight"):
        st["highlight"] = cap["highlight"]
    st["caption_position"] = cap.get("position") or "under"
    if "uppercase" in cap:
        st["caption_uppercase"] = bool(cap["uppercase"])

    # branding
    st["handle"] = (brand.get("handle") or "").strip()
    st["cards_on_theme"] = True
    if brand.get("bg"):
        st["bg_top"], st["bg_bottom"] = brand["bg"], _darker(brand["bg"])
    if brand.get("accent"):
        st["accent"] = brand["accent"]
    if (brand.get("art_style") or "").strip():
        profile.setdefault("visuals", {})["style"] = brand["art_style"].strip() + ", no text"
    logo = brand.get("logo")
    if logo and logo.get("url"):
        st["logo_path"] = str(_download(_converted(logo["url"], "f_png,w_400,c_limit"), media_dir / "logo.png"))
    end_card = (brand.get("end_card") or "").strip()
    if end_card:
        script["scenes"].append({"voice": "", "text": end_card, "hold": 3})

    # music
    track = music.get("track")
    if track and track.get("url"):
        st["music_path"] = str(_download(track["url"], media_dir / f"music{_ext(track['url'], '.mp3')}"))
        st["music_volume"] = round(max(0, min(100, int(music.get("volume", 30)))) / 100 * 0.35, 3)
    else:
        st.pop("music", None)  # the website decides: no track = no music
    return profile


def attach_media(script: dict, profile: dict, media_dir: Path) -> None:
    """Download each scene's own picture/clip and point the renderer at it."""
    for i, sc in enumerate(script["scenes"]):
        m = sc.get("media")
        if not m or not m.get("url"):
            continue
        kind = "video" if m.get("kind") == "video" else "image"
        if kind == "image":
            path = _download(_converted(m["url"], "f_jpg,q_90,w_2048,h_2048,c_limit"), media_dir / f"scene{i:02d}.jpg")
        else:
            path = _download(m["url"], media_dir / f"scene{i:02d}{_ext(m['url'], '.mp4')}")
        sc["media_path"], sc["media_kind"] = str(path), kind
        if profile.get("video_style") == "background" and kind == "image":
            sc["image"] = f"path:{path}"


def render_for_studio(reel_id: str) -> None:
    url, headers = _site()
    try:
        r = requests.get(f"{url}/api/engine/reels/{reel_id}", headers=headers, timeout=60)
        r.raise_for_status()
        script = r.json()
        apply_keys(script.pop("keys", None) or {}, bool(script.pop("is_admin", False)))
        style = script.pop("style", None) or {}
        script.setdefault("caption", "")
        profile = config.load_profile(script.get("profile") or "insurance")
        media_dir = OUT_DIR / "_studio" / reel_id
        profile = apply_style(script, profile, style, media_dir)
        attach_media(script, profile, media_dir)
        config.validate_script(script, f"studio reel {reel_id}")
        print(f"Rendering {len(script['scenes'])} scenes (profile {profile['name']})")
        video = render.render(script, profile, dummy_tts=bool(os.environ.get("DUMMY_TTS")))
        hosted = storage.upload(video, f"studio-{reel_id}")
        _report(reel_id, {"ok": True, **hosted})
        print("Done.")
    except BaseException as e:  # includes SystemExit from validation
        print(_scrub(traceback.format_exc()))
        msg = _scrub(str(e) or type(e).__name__)
        try:
            _report(reel_id, {"ok": False, "error": f"Render failed: {msg}"[:500]})
        finally:
            raise SystemExit(1)
