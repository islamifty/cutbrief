# CutBrief

Turn any YouTube video, competitor channel, or rough script into audience-backed video ideas, tested hooks, and a 5-second editing blueprint.

## Modules

1. **Audience and comment miner**: Fetches public YouTube video metadata, transcript, and top comments to extract recurring viewer questions, objections, and five next video topics.
2. **Hook and thumbnail lab**: Previews titles and thumbnails on mobile and desktop feeds (light and dark mode) and audits the first 30 seconds for retention drop risks.
3. **5-second editing blueprint**: Generates a timecoded beat sheet with spoken lines, on-screen text, B-roll instructions, and sound/cut cues, ready to copy as Markdown or export as CSV.

## Run locally

```bash
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Set `OPENAI_API_KEY` or `GEMINI_API_KEY` in the environment, or enter a key directly in the browser under API key settings.
