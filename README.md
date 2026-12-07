# ShiftOptimizer

Small-business weekly shift scheduling web application built with **React + TypeScript + Tailwind CSS**, a deterministic constraint-based scheduling solver, and live **Gemini 2.5 Flash** (`@google/genai`) natural-language parsing.

## Quick Start

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default: `http://localhost:5173`).

## Gemini API Key (Live AI Parsing)

You can configure your Gemini API key in either of two ways:
1. Create a `.env` file in the project root (see `.env.example`):
   ```env
   VITE_GEMINI_API_KEY=your_gemini_api_key_here
   ```
2. Or click **Set API Key** directly inside the **Manager AI Assistant** or **Employee AI Assistant** panel in the UI.

## Scripts

- `npm run dev` — Start development server
- `npm run build` — Type-check (`tsc -b`) and build production bundle
- `npm run lint` — Run linter (`oxlint`)
- `npx vitest run` — Run scheduling engine unit tests

## Demo Accounts (Password: `1234`)

- **Manager:** Yaron (`yaron@cafe.com`)
- **Waiters:** Danny (`danny@cafe.com`), Noa (`noa@cafe.com`)
- **Baristas:** Amit (`amit@cafe.com`), Eli (`eli@cafe.com`)
