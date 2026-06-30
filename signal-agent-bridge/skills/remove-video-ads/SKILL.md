---
name: remove-video-ads
description: Use when the user asks to remove ads, sponsor reads, promos, or ad breaks from a video file, YouTube URL, or other spoken-word media and wants an edited video output.
---

# Remove Video Ads

## Core rule

Use `erm --adblock --video` so ad ranges become normal cuts and the existing high-quality splice/mux pipeline keeps A/V in sync. Always work in `/tmp`, then copy final files into `$ATTACHMENT_DIR` for Signal delivery.

## Inputs

- Local video: use the provided path.
- YouTube/link: download with `uvx yt-dlp`, not global `yt-dlp`.

```sh
TMP=/tmp/erm-video-adblock-$(date +%s)
mkdir -p "$TMP"
uvx yt-dlp --remote-components ejs:github --no-playlist \
  -f 'bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]/best[height<=720]' \
  --merge-output-format mp4 -o "$TMP/source.%(ext)s" URL
```

## Launcher

Use the stock committed checkout:

```sh
cd /home/taras/Documents/podcast-adblock/erm
ERM='uv run erm'
```

## Fast inspect pass

For 20–60 minute videos, start with `small`/`int8`; `large-v3` is slow on CPU.

```sh
$ERM "$TMP/source.mp4" --model small --compute-type int8 \
  --adblock --video --dry-run \
  --adblock-transcript "$TMP/adblock.vtt" \
  --json "$TMP/cuts.json"
```

Review `$TMP/cuts.json` before rendering. Expected JSON has `cuts` with `word: "ad"`, `keep_ranges`, and `time_saved_s`.

## Render

```sh
$ERM "$TMP/source.mp4" --model small --compute-type int8 \
  --adblock --video \
  --adblock-transcript "$TMP/adblock.vtt" \
  --json "$TMP/cuts.json" \
  -o "$TMP/adfree-full.mp4"
```

Use the default `pi` command unless the user explicitly asks for a different detector. The committed `erm` code runs `pi -p` non-interactively and parses the returned ad-block JSON.

## Signal-friendly output

Full-quality video may be huge. Make an iOS-friendly copy:

```sh
ffmpeg -y -i "$TMP/adfree-full.mp4" \
  -vf 'scale=-2:540' -c:v libx264 -preset veryfast -crf 29 \
  -c:a aac -b:a 96k -movflags +faststart \
  "$TMP/adfree-signal.mp4"

cp "$TMP/adfree-signal.mp4" "$ATTACHMENT_DIR/adfree.mp4"
cp "$TMP/cuts.json" "$ATTACHMENT_DIR/adfree-cuts.json"
```

Report duration, size, total removed, and the attachment paths.

## Common mistakes

- Do not run bare `yt-dlp`; use `uvx yt-dlp`.
- Do not write final files directly into `$ATTACHMENT_DIR`; copy from `/tmp`.
- Do not skip `--dry-run` on unfamiliar content.
- Do not use default `large-v3` for quick iteration on CPU.
- Do not omit `--video` if the user wants picture preserved.
