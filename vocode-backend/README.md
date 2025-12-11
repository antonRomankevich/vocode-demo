# VoCode Demo Backend

Small FastAPI backend that turns voice input into an LLM-powered reply and returns synthesized speech.

## Summary
- Accepts audio uploads (`mp3`, `wav`, `webm`), transcribes with Whisper, answers with a local Llama model, and synthesizes speech via Google Cloud TTS.
- Models and binaries are expected under `models/` and `whisper.cpp/` beside `main.py`.
- Google Cloud service account JSON must be available as `credentials.json` in the backend folder.

## Installation
- Requirements: Python <=3.11, FFmpeg available in `PATH`, build tools for Whisper (if rebuilding), and a valid Google Cloud TTS service account file.
- Install dependencies (uses `uv` or `pip`):
  - `uv pip install -r uv.lock` (fast) or `pip install -e .`
- Models:
  - Place Whisper model `ggml-large-v3-turbo-q5_0.bin` in `models/`.
  - Place Llama model `Qwen3-0.6B-Q5_K_S.gguf` in `models/`.
- Whisper binary:
  - A prebuilt `whisper-cli.exe` is expected in `whisper.cpp/`. If missing, build Whisper locally (e.g., clone `whisper.cpp`, run CMake with CPU/GPU options, and copy the resulting `whisper-cli.exe` and DLLs into `whisper.cpp/`).
- Google TTS:
  - Download a service account JSON with Text-to-Speech enabled and save it as `credentials.json` next to `main.py`.
- Run the server:
  - `uvicorn main:app --reload`
