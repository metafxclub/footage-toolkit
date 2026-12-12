---
name: footage-toolkit
description: Find and prepare licensed B-roll, real locations, and stock motion clips for a video with a locked edit. Use when a user asks for footage candidates, source licenses, or selected inserts timed to narration.
---

# Footage Toolkit

Use the repository [README](../../../README.md) for the CLI, MCP setup, and source limits. Prefer an available Footage Toolkit MCP for searching and downloading selected clips. The CLI runs the same provider logic and accepts a saved search manifest.

- Work from the final cut, timestamped transcript, or an editor's shot list. Use timeline in/out from the final cut and source in/out from the insert as separate values.
- Search by place, subject, action, framing, and orientation. Use Pixabay `motion` for stock animation. A generic stock clip can illustrate an activity. Verify the identity, location, date, or event before using a clip as evidence. Inspect files when authenticity matters.
- Use the source page and clip license to check commercial use and attribution. Pinterest links are visual references. For Mixkit, Vidsplay, Videezy, and Magnific, review and download individual items through the site when applicable.
- Shortlist specific clips before downloading. Keep the returned `source.json` with each file. Hand off timeline in/out, source in/out, the local MP4, and credit. If the user wants a proposal, return the shortlist. If the user asks to apply it, use the editor's normal import and Insert workflow.
