# HROS Frontend & Workspace App (`hros-chatbot`)

Next.js 16 (App Router) web application for the **Hospital Recruitment Operating System (HROS)**, providing the Candidate Portal, HR Recruiter Workspace, Role-Aware AI Recruitment Assistant, and API routes.

---

## Features

- **Candidate Portal (`/candidate`):** Browse published hospital vacancies, submit applications with resume uploads, complete structured screening assessments, self-book proposed interview slots, and track real-time application status.
- **HR Recruiter Workspace (`/recruiter`):**
  - Manage job vacancies and approve versioned requirement criteria (mandatory/preferred skills, qualifications, certifications, experience, and weights).
  - Review candidate applications with resume parsing provenance, per-field HR verification (`verify`, `confirm`, `correct`, `reject`), deterministic match breakdowns, and experimental vector similarity.
  - Evaluate screenings, preserve verbatim candidate answers, and apply audited HR overrides.
  - Propose/manage interview slots, track reminders, log structured feedback, and record final human hiring decisions with full audit trails.
- **Role-Aware HROS AI Assistant (`/chatbot`):**
  - Powered by **Google Gemini (`@google/genai`)** with **OpenAI** fallback (`lib/ai-chat-llm.ts`) grounded in live hospital database records.
  - Tailored quick actions and responses for both **Candidates** and **HR Managers**.
  - Persistent conversations with search, pinning, archiving, summaries, and message regeneration.

---

## Tech Stack

- **Framework:** Next.js 16.4 (App Router, Turbopack), React 19, TypeScript 5
- **Styling & UI:** Tailwind CSS, Radix UI primitives, Lucide React icons, `next-themes`
- **Database & Auth:** Drizzle ORM, PostgreSQL (`pg`), Firebase / Firebase Admin, HTTP-only JWT cookie middleware (`proxy.ts`)
- **AI SDK:** `@google/genai` (server-only) + OpenAI Chat Completions fallback

---

## Local Development

From the repository root:

```bash
npm install
npm run dev
```

Or directly inside `hros-chatbot/hros-chatbot`:

```bash
npm run dev     # Starts Next.js on http://localhost:3000
npm run build   # Builds for production
npm run start   # Runs production server on port 3000
npm run lint    # Runs ESLint
```

---

## Environment Variables

Configure variables in the root `.env` (see `../../.env.example`):

- `DATABASE_URL` — PostgreSQL connection string
- `HROS_API_URL` — Optional Python FastAPI backend URL (when omitted, falls back to the built-in Drizzle/PostgreSQL backend)
- `GEMINI_API_KEY` / `GEMINI_MODEL` — Google Gemini API credentials for the AI chatbot
- `OPENAI_API_KEY` / `OPENAI_MODEL` — Optional OpenAI fallback credentials
- `JWT_SECRET` — Secret used for session token verification

See the root [`README.md`](../../README.md) for the complete system architecture and Python backend setup.
