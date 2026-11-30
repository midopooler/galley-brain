"""Batch text-to-speech with Kokoro-82M (Apache-2.0 weights) through kokoro-onnx (MIT), for make-video.mjs.

Usage:
  python -I kokoro_tts.py --model kokoro-v1.0.onnx --voices voices-v1.0.bin --voice am_michael jobs.json
  python -I kokoro_tts.py --model ... --voices ... --list            # print the voice names

jobs.json is a list of {"text": "...", "out": "/absolute/path.wav"}. The model loads once for the whole batch.
British voices (names starting with "b") are spoken with UK English phonemes; the rest with US English.
"""
import argparse
import json
import sys

import soundfile as sf
from kokoro_onnx import Kokoro

parser = argparse.ArgumentParser()
parser.add_argument("--model", required=True)
parser.add_argument("--voices", required=True)
parser.add_argument("--voice", default="am_michael")
parser.add_argument("--speed", type=float, default=1.0)
parser.add_argument("--list", action="store_true")
parser.add_argument("jobs", nargs="?")
args = parser.parse_args()

kokoro = Kokoro(args.model, args.voices)
if args.list:
    print("\n".join(sorted(kokoro.get_voices())))
    sys.exit(0)

lang = "en-gb" if args.voice.startswith("b") else "en-us"
with open(args.jobs, encoding="utf-8") as f:
    jobs = json.load(f)
for i, job in enumerate(jobs, 1):
    samples, rate = kokoro.create(job["text"], voice=args.voice, speed=args.speed, lang=lang)
    sf.write(job["out"], samples, rate)
    print(f"{i}/{len(jobs)} {job['out'].rsplit('/', 1)[-1]}", flush=True)
