# VoCode Demo Frontend

## Summary
- Vite + React + TypeScript UI for the VoCode demo.
- Records or uploads audio, sends it to the backend `/api/voice`, and plays the synthesized reply.

## Installation
- Requirements: Node.js 18+ and npm.
- Install deps: `npm install`
- Run dev server: `npm run dev` (defaults to `http://localhost:5173`)
- Build for prod: `npm run build` then preview via `npm run preview`
- Backend is expected at `http://localhost:8000`; adjust the fetch URL or `.env` if different.
