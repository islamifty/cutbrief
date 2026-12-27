"""YouTube public metadata, transcript, and comment extraction."""

from __future__ import annotations

import re
from itertools import islice
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from youtube_comment_downloader import SORT_BY_POPULAR, YoutubeCommentDownloader
from youtube_transcript_api import YouTubeTranscriptApi


_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def extract_video_id(url_or_id: str) -> str | None:
    """Extract an 11-character YouTube video ID from a URL or raw ID."""
    raw = url_or_id.strip()
    if _VIDEO_ID_RE.match(raw):
        return raw

    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if host in {"youtu.be", "www.youtu.be"}:
        candidate = parsed.path.lstrip("/").split("/")[0]
        return candidate if _VIDEO_ID_RE.match(candidate) else None

    if "youtube.com" in host or "youtube-nocookie.com" in host:
        if parsed.path == "/watch":
            vid = parse_qs(parsed.query).get("v", [""])[0]
            return vid if _VIDEO_ID_RE.match(vid) else None
        for prefix in ("/shorts/", "/embed/", "/live/", "/v/"):
            if parsed.path.startswith(prefix):
                candidate = parsed.path[len(prefix) :].split("/")[0]
                return candidate if _VIDEO_ID_RE.match(candidate) else None

    return None


async def fetch_oembed(video_id: str) -> dict[str, Any]:
    """Fetch public video title, channel name, and thumbnail via YouTube oEmbed."""
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    oembed_url = f"https://www.youtube.com/oembed?url={watch_url}&format=json"
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(oembed_url)
        if resp.status_code != 200:
            return {
                "title": f"YouTube Video ({video_id})",
                "author_name": "Unknown channel",
                "thumbnail_url": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
            }
        data = resp.json()
        return {
            "title": data.get("title") or f"YouTube Video ({video_id})",
            "author_name": data.get("author_name") or "Unknown channel",
            "thumbnail_url": data.get("thumbnail_url")
            or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        }


def fetch_transcript(video_id: str, max_chars: int = 8000) -> str:
    """Fetch transcript text for a YouTube video if captions exist."""
    try:
        segments = YouTubeTranscriptApi.get_transcript(
            video_id, languages=["en", "en-US", "en-GB", "bn"]
        )
    except Exception:
        try:
            transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)
            first = next(iter(transcript_list), None)
            if first is None:
                return ""
            segments = first.fetch()
        except Exception:
            return ""

    lines: list[str] = []
    total = 0
    for seg in segments:
        text = str(seg.get("text", "")).replace("\n", " ").strip()
        if not text:
            continue
        start = int(seg.get("start", 0))
        entry = f"[{start // 60:02d}:{start % 60:02d}] {text}"
        if total + len(entry) > max_chars:
            break
        lines.append(entry)
        total += len(entry) + 1
    return "\n".join(lines)


def fetch_top_comments(video_id: str, limit: int = 60) -> list[dict[str, Any]]:
    """Fetch top popular comments for a YouTube video."""
    try:
        downloader = YoutubeCommentDownloader()
        gen = downloader.get_comments_from_url(
            f"https://www.youtube.com/watch?v={video_id}",
            sort_by=SORT_BY_POPULAR,
        )
        comments: list[dict[str, Any]] = []
        for item in islice(gen, limit):
            text = str(item.get("text", "")).strip()
            if not text:
                continue
            comments.append(
                {
                    "author": item.get("author") or "Viewer",
                    "text": text[:500],
                    "votes": item.get("votes") or "0",
                }
            )
        return comments
    except Exception:
        return []
