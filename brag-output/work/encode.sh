#!/usr/bin/env bash
# Encode the 600 rendered frames (780x1744, 30 fps) into web-friendly loops + poster.
set -e
cd "$(dirname "$0")"
OUT=..
ffmpeg -y -loglevel error -framerate 30 -i frames/f%04d.png -vf "scale=600:-2:flags=lanczos" \
  -c:v libx264 -pix_fmt yuv420p -crf 21 -preset slow -tune animation -movflags +faststart -an "$OUT/brag.mp4"
ffmpeg -y -loglevel error -framerate 30 -i frames/f%04d.png -vf "scale=600:-2:flags=lanczos" \
  -c:v libvpx-vp9 -pix_fmt yuv420p -b:v 0 -crf 33 -row-mt 1 -deadline good -cpu-used 2 -an "$OUT/brag.webm"
ffmpeg -y -loglevel error -i frames/f0000.png -vf "scale=600:-2:flags=lanczos" -q:v 3 "$OUT/brag.jpg"
ls -la "$OUT"/brag.*
