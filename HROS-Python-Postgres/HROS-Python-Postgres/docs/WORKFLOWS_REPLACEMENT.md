# n8n workflow replacement matrix

| Supplied workflow/export | Existing behavior observed | Python replacement |
|---|---|---|
| WF-07 - HROS HR Escalation | Webhook validation, role/category/priority checks, phrase escalation, queue mapping, notifications | `/support/escalate` + `services/support_escalation.py`; configure durable notification adapter |
| WF-08 - HROS Chat API | Separate candidate/HR branches, role instructions, session memory, published jobs tool, response `{reply}` | `/chat`, persistent PostgreSQL history, role/tenant authorization and `services/chat.py`; wire approved LLM provider when prompts/tool calls are ported |
| WF-08 context-aware updates | Follow-up context and role-specific agent prompt; same jobs workflow | PostgreSQL conversation message window + Python orchestration; complete intent parity still requires full legacy prompt port |
| HROS CHATBOT | General recruitment assistant and job lookup safety instructions | Authenticated `/chat` and `/jobs/published` |
| Published Jobs AI Tool | Supabase REST query for published jobs | PostgreSQL query in `/jobs/published` and chat service |
| HROS Job Vacancy Database Integration | Manual published-job query | `/jobs/published` |
| WF-09 HR Application Summary | HR role/hospital validation and application counts/by-job | `/hr/summary` |

No n8n workflow is required at runtime by this Python bundle. Keep source exports only for audit until cutover is approved.
