# Repository audit: hros-chatbot

Repository reviewed: `ThomalaSahithi/hros-chatbot`, default branch `main`.

## Confirmed structure and stack
- Next.js App Router + React 19 + TypeScript + Tailwind/shadcn-style components.
- Supabase Auth and Supabase JS/SSR packages are dependencies in `package.json`.
- Supabase client modules exist in `lib/supabase/{admin,client,proxy,server}.ts`.
- API handlers exist for applications, chat, HR summary, interviews, recruiter jobs and support.
- UI includes candidate, recruiter, chatbot and interview scheduler pages/components.
- `app/api/chat/route.ts` is a large orchestration route that imports authenticated and admin Supabase clients, persists chat messages, and performs application/candidate routing; it must be ported feature-by-feature, not replaced with a stub.

## Relevant source query archive
The supplied SQL export defines `hospitals`, `profiles`, `jobs`, `candidates`, `applications`, `recruitment_faqs`, `conversations`, `messages`, later `hros_chat_conversations`, `hros_chat_messages`, `hros_interviews`, notifications, support-request structures, and several auth/RLS functions/policies. Auth relies on `auth.users`, `auth.uid()`, and Supabase RLS. A vanilla PostgreSQL migration cannot preserve those semantics without a new identity provider and equivalent server-side authorization policies.

## Supplied workflow exports
- `WF-07 - HROS HR Escalation`: POST webhook validates support fields/roles/category/priority and applies phrase-based urgent/high escalation plus queue assignment. Python policy is ported to `support_escalation.py`; database and notification adapters are separate concerns.
- `WF-08 - HROS Chat API` and `WF-08_ context-aware HROS AI Agent updates`: webhook chat path, separate HR/candidate agents, session memory, published-jobs subworkflow and response body `{reply: ...}`. This Python backend provides persistent conversation tables and `/chat`; prompt/LLM/tool behavior still needs provider integration and product prompt review.
- `HROS CHATBOT`: generic public chatbot trigger + safety instructions and published jobs tool. Public unauthenticated mode is intentionally not carried forward for access to protected data; require an authenticated HROS session.
- `Published Jobs AI Tool` and `HROS Job Vacancy Database Integration`: Supabase REST read of `jobs` filtered to `status=published` with fields including title, department, qualifications, experience, employment type and hospital. Ported to `/jobs/published` using PostgreSQL queries.
- `WF-09 - HR Application Summary`: Supabase RPC `hros_hr_application_summary()` validates HR role and hospital assignment, returns application state counts and per-job summary. Ported to `/hr/summary` with equivalent counts and tenant filtering.

## Important incompatibility / migration caveat
The supplied specification document describes the older requested boundary as keeping WF-07/WF-08 operational and retaining Next.js/Supabase as app foundations. Your present message overrides this: replace n8n with Python and Supabase with self-managed PostgreSQL. This bundle follows the newer target. Do not disable hosted workflows or delete Supabase resources until the Python APIs, login, mail/storage adapters, frontend integration, data migration, and regression tests are deployed and accepted.

## Additional SQL exports reviewed
The archive also contains candidate application RLS recursion remediation, HR applicant access policies, secure status-update RPC, application status audit, job vacancy management, notification table definitions, support requests, hospital HR team lookup, and candidate-specific tracking/search SQL (WF-10/WF-11). Those define existing behavior and must be ported into Python before frontend cutover. This bundle does not claim complete parity for the old chat route's extensive natural-language intent detection, retry/regenerate conversation actions, chat pin/delete/history APIs, recruiter candidate search, or support notification/team/history endpoints.
