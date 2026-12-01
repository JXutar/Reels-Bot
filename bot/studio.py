"""Render job for Reel Studio (the website).

The website asks GitHub Actions to run `.github/workflows/studio-render.yml`, which runs:
    python -m bot studio-render <reel_id>
This fetches the reel's script from the website, renders it with the same engine as the Telegram bot,
uploads the video to Cloudinary and reports the result back to the website.
"""
from __future__ import annotations

import os
import traceback

import requests

from . import config, render, storage


def _site() -> tuple[str, dict]:
    url = config.env("STUDIO_URL").rstrip("/")
    return url, {"x-engine-secret": config.env("STUDIO_ENGINE_SECRET"), "User-Agent": "reel-studio-engine"}


def _report(reel_id: str, payload: dict) -> None:
    url, headers = _site()
    r = requests.post(f"{url}/api/engine/reels/{reel_id}/result", json=payload, headers=headers, timeout=60)
    r.raise_for_status()


def render_for_studio(reel_id: str) -> None:
    url, headers = _site()
    try:
        r = requests.get(f"{url}/api/engine/reels/{reel_id}", headers=headers, timeout=60)
        r.raise_for_status()
        script = r.json()
        script.setdefault("caption", "")
        profile = config.load_profile(script.get("profile") or "insurance")
        config.validate_script(script, f"studio reel {reel_id}")
        print(f"Rendering '{script['title']}' ({len(script['scenes'])} scenes, profile {profile['name']})")
        video = render.render(script, profile, dummy_tts=bool(os.environ.get("DUMMY_TTS")))
        hosted = storage.upload(video, f"studio-{reel_id}")
        _report(reel_id, {"ok": True, **hosted})
        print(f"Done: {hosted['video_url']}")
    except BaseException as e:  # includes SystemExit from validation
        traceback.print_exc()
        msg = str(e) or type(e).__name__
        try:
            _report(reel_id, {"ok": False, "error": f"Render failed: {msg}"[:500]})
        finally:
            raise SystemExit(1)
