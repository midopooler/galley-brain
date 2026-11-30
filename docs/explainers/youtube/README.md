# YouTube cut: the mesh explainer with voice-over

**Published: [https://youtu.be/FCh3OFfJshU](https://youtu.be/FCh3OFfJshU)**

A narrated, roughly 4½-minute version of the [explainer scenes](../README.md), built for YouTube: 1080p30 video with no burned-in captions, a separate captions file, chapters, a thumbnail and a ready-made description.

```bash
node docs/explainers/youtube/make-video.mjs
```

Everything lands in `out/` (gitignored; these are upload files, not source):

| File | What it is |
| - | - |
| `galley-brain-mesh-explained.mp4` | The video: 1920×1080, 30 fps, H.264 + AAC 192 kbps, loudness levelled to −16 LUFS |
| `galley-brain-mesh-explained.srt` | Closed captions, one cue per spoken sentence, timed from the narration itself |
| `description.txt` | YouTube description with chapter timestamps filled in |
| `chapters.txt` | The chapter list on its own |
| `thumbnail.jpg` | 1280×720 thumbnail |
| `scenes/*.mp4` | Each scene on its own with narration, for short clips on LinkedIn or X |
| `recording-script.md` | The narration split into clips, if you want to record it yourself |

## How the picture stays in sync with the voice

[`narration.json`](narration.json) holds the script. Each scene's narration is split into segments that line up one-to-one with that scene's on-screen captions in [`mesh-explainer.html`](../mesh-explainer.html), and each segment is a list of sentences.

1. Every sentence is spoken separately, so its exact start and end are known. That also gives exact caption timings.
2. The builder reads each scene's caption start times from the page, then **time-warps the animation**: it renders frame by frame with the scene's clock stretched piecewise, so caption *i*'s moment lands exactly when narration segment *i* starts. Ben's phone dies on the words "Ben's phone dies".
3. Scenes are joined, and the audio is levelled for YouTube.

To change what's said, edit `narration.json` (keep the segment count equal to the scene's caption count) and re-run. Only changed sentences are re-spoken; the rest come from a cache.

## The voice

The default narrator is **Kokoro-82M**, an open-weight text-to-speech model (Apache-2.0), run locally through [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) (MIT), with the American male voice **`am_fenrir`**. Nothing is sent to a cloud service.

One-time setup, in this folder's gitignored `.kokoro/` directory:

```bash
cd docs/explainers/youtube
/opt/homebrew/bin/python3.12 -m venv .kokoro/venv          # kokoro-onnx needs Python 3.10–3.13
.kokoro/venv/bin/pip install kokoro-onnx==0.6.1 soundfile
mkdir -p .kokoro/models && cd .kokoro/models
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx   # 325 MB
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin    # 28 MB
shasum -a 256 kokoro-v1.0.onnx voices-v1.0.bin
# 7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5  kokoro-v1.0.onnx
# bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d  voices-v1.0.bin
```

Other options:

```bash
node docs/explainers/youtube/make-video.mjs --voice bm_george             # another Kokoro voice (am_michael, am_puck, bm_lewis, …)
node docs/explainers/youtube/make-video.mjs --engine say --voice Daniel   # macOS built-in voices (no setup, more robotic)
node docs/explainers/youtube/make-video.mjs --recordings ~/galley-vo      # your own voice
node docs/explainers/youtube/make-video.mjs --scenes title,relay-fails    # quick preview of a few scenes
```

**Your own voice:** record each line in `out/recording-script.md` as its own clip (Voice Memos or QuickTime), named as shown (`relay-fails-3.m4a`, …), and point `--recordings` at the folder. The pauses and the animation's pacing adapt to your takes. Any clip you don't record falls back to the synthetic voice.

## Uploading to YouTube

1. **Upload** `out/galley-brain-mesh-explained.mp4`.
2. **Title**, for example one of:
   - *AI at 35,000 ft with no internet: how a phone mesh answers crew questions*
   - *An offline AI assistant over a Bluetooth mesh (Raspberry Pi + iPhone + Android)*
3. **Description:** paste `out/description.txt`. It includes the chapters, so YouTube turns them into chapter markers on the timeline.
4. **Thumbnail:** upload `out/thumbnail.jpg`.
5. **Captions:** YouTube Studio → Subtitles → Add language → Upload file → *With timing* → `out/galley-brain-mesh-explained.srt`.
6. **Category:** Science & Technology.
7. **"Altered or synthetic content":** YouTube asks this for *realistic* content that could be mistaken for real people or events. An animated explainer with a synthetic narrator isn't that, and the description already says the narration is synthetic; the answer is your call.

The numbers spoken in the video are our own measurements on our hardware (see [DEMO.md](../../../DEMO.md#timings-to-expect)), never benchmarks, and the airline and manuals are fictional. Keep it that way when editing the script.
