# Existing Next.js frontend integration plan

The repository is currently a Next.js app and must be ported separately to meet the requested Python-only stack. This bundle keeps the frontend outside to avoid breaking existing screens without a complete schema/auth context.

## Replace
- Remove `@supabase/ssr`, `@supabase/supabase-js`, `lib/supabase/*`, Supabase middleware/proxy hooks and `NEXT_PUBLIC_SUPABASE_*` values only after corresponding features are migrated.
- Build a typed API client for FastAPI using an authenticated session/token from the replacement identity provider.
- Replace every Supabase `.from(...)`, `.rpc(...)`, storage call and n8n webhook in all `app/api/**` handlers with Python API calls; then consolidate business logic in FastAPI.
- Port authentication callback, login, signup, password reset and profile hydration.
- Preserve current page routes and interaction patterns for dashboards, published vacancies, application management, Candidate Directory, interview scheduler, chat and HR support while changing data access.

## Required parity matrix
Inspect all repository `app/api/**/route.ts` and frontend `lib/**` imports to enumerate endpoints. At minimum cover application create/status, recruiter job CRUD, recruiter candidate search, HR summary, interviews list/create/update/cancel, support requests/history/notifications/team, chat conversation CRUD/pin/retry/regenerate, auth and storage. This starter currently implements summary, published jobs, chat post, escalation and recruitment feature APIs; the remaining legacy contracts must be migrated before decommission.

## Suggested typed client
```ts
const API = process.env.NEXT_PUBLIC_HROS_API_URL!;
export async function apiFetch<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}/api/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
  });
  if (!response.ok) throw new Error(`HROS API request failed (${response.status})`);
  return response.json() as Promise<T>;
}
```

The target frontend can be React/Next.js while backend/application logic is Python. If “whole Python” literally means no JavaScript frontend either, a separate Python UI (e.g. server-rendered templates/HTMX or Streamlit for internal HR) is required and would not preserve the present Next.js UX one-for-one.
