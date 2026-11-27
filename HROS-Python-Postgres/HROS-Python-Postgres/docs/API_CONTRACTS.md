# API contract notes

All routes are under `/api/v1`. Authenticated routes require `Authorization: Bearer <JWT>`. The backend derives user role and hospital from `user_profiles` after JWT validation; ignore `role` and `hospital_id` fields sent by clients.

| Method | Route | Meaning |
|---|---|---|
| POST | `/applications/{id}/resumes` | Multipart `file`; validates and stores resume privately |
| POST | `/resumes/{id}/complete-upload` | Enqueue parse job, returns 202 |
| GET | `/resumes/{id}/status` | Processing state and safe warnings |
| GET | `/applications/{id}/candidate-profile` | Parsed profile with verification/evidence |
| PUT | `/vacancies/{id}/requirements/draft` | HR creates immutable version draft |
| POST | `/vacancies/{id}/requirements/{version}/approve` | HR approves draft |
| POST | `/applications/{id}/match?requirement_version_id=...` | Explainable match result |
| POST | `/screening-templates` | Create versioned screening template |
| POST | `/screening-templates/{id}/publish` | Publish approved template |
| POST | `/applications/{id}/screenings?template_id=...` | Assign a screening |
| PUT | `/screenings/{id}/responses` | Save answers or submit |
| POST | `/screenings/{id}/evaluate` | Re-evaluate deterministic rubric with HR review markers |
| GET | `/vacancies/{id}/rankings` | Provisional vacancy ranking |
| POST | `/applications/{id}/human-decision` | Record explicit HR decision with reason |
| POST | `/interviews` | Conflict-checked booking + reminder metadata |
| POST | `/interviews/{id}/reschedule` | Reschedule + reminder regeneration + audit |
| POST | `/chat` | Persistent role-aware HROS chat |
| GET | `/jobs/published` | Published job information only |
| GET | `/hr/summary` | Hospital-scoped summary |
| POST | `/support/escalate` | Validated WF-07 support escalation policy |

The original frontend has more existing routes than these. Maintain an endpoint parity matrix before switching the frontend base URL.
