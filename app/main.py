"""CutBrief FastAPI application."""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.ai_service import call_llm_json, resolve_api_key
from app.youtube_service import (
    extract_video_id,
    fetch_oembed,
    fetch_top_comments,
    fetch_transcript,
)

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="CutBrief API", version="1.0.0")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class InspectRequest(BaseModel):
    url: str = Field(..., min_length=5)
    comment_limit: int = Field(default=50, ge=5, le=100)


class CommentMinerRequest(BaseModel):
    video_title: str = ""
    channel_name: str = ""
    business_niche: str = "B2B / Service Business"
    transcript: str = ""
    comments: list[dict[str, Any]] = Field(default_factory=list)
    api_key: str | None = None
    provider: str | None = None


class HookLabRequest(BaseModel):
    title: str = Field(..., min_length=2)
    opening_script: str = Field(..., min_length=5)
    business_goal: str = "Get leads or subscribers"
    api_key: str | None = None
    provider: str | None = None


class BlueprintRequest(BaseModel):
    topic: str = Field(..., min_length=3)
    hook: str = ""
    script_or_notes: str = ""
    format_type: str = "Short-form (Reels / Shorts / TikTok, 45-60s)"
    api_key: str | None = None
    provider: str | None = None


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/")
def index() -> FileResponse:
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/api/config")
def public_config() -> dict[str, Any]:
    key, provider = resolve_api_key(None, None)
    return {
        "server_ai_ready": bool(key),
        "default_provider": provider,
        "syncut_booking_url": os.getenv("SYNCCUT_BOOKING_URL", "https://iftekharedits.pro.bd/"),
    }


@app.post("/api/youtube/inspect")
async def youtube_inspect(req: InspectRequest) -> dict[str, Any]:
    video_id = extract_video_id(req.url)
    if not video_id:
        raise HTTPException(status_code=400, detail="Enter a valid YouTube watch, Shorts, or youtu.be link.")

    oembed_task = fetch_oembed(video_id)
    transcript_task = asyncio.to_thread(fetch_transcript, video_id)
    comments_task = asyncio.to_thread(fetch_top_comments, video_id, req.comment_limit)

    meta, transcript, comments = await asyncio.gather(
        oembed_task, transcript_task, comments_task
    )
    return {
        "video_id": video_id,
        "title": meta["title"],
        "channel": meta["author_name"],
        "thumbnail_url": meta["thumbnail_url"],
        "transcript": transcript,
        "comment_count": len(comments),
        "comments": comments,
    }


@app.post("/api/ai/comment-miner")
async def ai_comment_miner(req: CommentMinerRequest) -> dict[str, Any]:
    if not req.comments and not req.transcript.strip():
        raise HTTPException(status_code=400, detail="Fetch a YouTube video or paste comments first.")

    comments_text = "\n".join(
        f"- ({c.get('votes', 0)} votes) {c.get('text', '')}" for c in req.comments[:50]
    )
    prompt = f"""Analyze this YouTube video for a business owner in the "{req.business_niche}" niche.

Video title: {req.video_title}
Channel: {req.channel_name}
Transcript snippet:
{req.transcript[:2500]}

Top viewer comments:
{comments_text[:4500]}

Return JSON with this exact structure:
{{
  "summary": "2 crisp sentences on what viewers care about most in this video.",
  "viewer_questions": [
    {{"question": "Exact recurring viewer question", "frequency": "High/Medium", "opportunity": "How a business can answer this to win trust"}}
  ],
  "pain_points": [
    {{"pain": "Specific frustration or objection", "quote_signal": "Short summary of viewer sentiment"}}
  ],
  "next_videos": [
    {{
      "title": "Clickable, specific title under 58 characters",
      "angle": "Why this topic converts viewers into buyers or subscribers",
      "opening_hook": "First 2 spoken sentences for the camera (under 35 words)",
      "format": "Short-form or Long-form"
    }}
  ]
}}
Provide 4 viewer_questions, 3 pain_points, and 5 next_videos."""

    try:
        return await call_llm_json(prompt, req.api_key, req.provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/ai/hook-lab")
async def ai_hook_lab(req: HookLabRequest) -> dict[str, Any]:
    prompt = f"""Audit this video title and opening script for viewer retention and click-through.
Business goal: {req.business_goal}
Title: {req.title}
Opening 30s script:
{req.opening_script[:2000]}

Return JSON with this exact structure:
{{
  "overall_score": 78,
  "scores": {{
    "curiosity_gap": 75,
    "clarity": 85,
    "speed_to_value": 70,
    "visual_trigger": 80
  }},
  "drop_risks": [
    {{"second_range": "0-5s", "issue": "Exact reason viewers swipe away", "fix": "Concrete edit or script change"}}
  ],
  "title_rewrites": [
    {{"title": "Alternative title under 55 chars", "reason": "Why it gets higher CTR"}}
  ],
  "hook_rewrites": [
    {{"style": "Contrarian / Proof / Direct Problem", "spoken_hook": "Exact first 2 sentences to say on camera", "first_visual": "What should appear on screen in second 0-3"}}
  ]
}}
Provide 3 drop_risks, 3 title_rewrites, and 3 hook_rewrites."""

    try:
        return await call_llm_json(prompt, req.api_key, req.provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/ai/blueprint")
async def ai_blueprint(req: BlueprintRequest) -> dict[str, Any]:
    prompt = f"""Create a 5-second beat-by-beat video editing blueprint for a video editor and business owner.
Topic: {req.topic}
Opening hook: {req.hook}
Format: {req.format_type}
Notes or rough script:
{req.script_or_notes[:2500]}

Return JSON with this exact structure:
{{
  "project_title": "Short clean project name",
  "target_duration": "45s",
  "pacing_rule": "1 clear rule for the editor (e.g. cut every 2.5 seconds, keep captions at 3 words per line)",
  "beats": [
    {{
      "timecode": "00:00 - 00:05",
      "goal": "Hook",
      "spoken_line": "Exact words spoken on camera",
      "on_screen_text": "Max 5 words bold text",
      "visual_broll": "Exact shot, screen recording, or B-roll to show",
      "sfx_and_cut": "Sound effect and transition (e.g. Whoosh + 10% punch-in)"
    }}
  ],
  "cta_end_screen": "Direct closing line telling viewers what to do next"
}}
Create 8 to 10 beats covering the full video."""

    try:
        return await call_llm_json(prompt, req.api_key, req.provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
