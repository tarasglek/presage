#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <audio-file>" >&2
  exit 1
fi

audio_file="$1"
model="/home/taras/Downloads/whisper.cpp/models/ggml-base.en.bin"
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

wav_file="$workdir/input.wav"
out_prefix="$workdir/transcription"

ffmpeg="/usr/bin/ffmpeg"
whisper="/home/taras/.local/bin/whisper"

"$ffmpeg" -y -i "$audio_file" -ar 16000 -ac 1 "$wav_file" >/dev/null 2>&1
"$whisper" -m "$model" -f "$wav_file" -l en -otxt -of "$out_prefix" >/dev/null 2>&1

transcript_file="$out_prefix.txt"
if [[ ! -s "$transcript_file" ]]; then
  echo "transcription output missing" >&2
  exit 1
fi

cat "$transcript_file"
