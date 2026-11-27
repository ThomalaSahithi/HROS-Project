# HROS AI and employment decision policy

1. AI provides assistive extraction, evidence retrieval, criteria comparison and summaries only.
2. No autonomous hire, rejection, selection or final shortlist action. A separately authenticated HR user records a decision and reason.
3. Never score or infer age, gender, caste, religion, disability, race/ethnicity, photo, voice/accent, emotion, appearance, personality, family status or irrelevant health data.
4. Unknown remains null/unknown; extracted data is unverified until reviewed. Show evidence and parser/model/version metadata.
5. Match criteria are vacancy-specific and HR-approved. Weights and rubrics are configurable and versioned; no sample weight is an approved production policy.
6. Incomplete screening is not zero. Free-text screening remains human-reviewed unless HR has approved a transparent rubric.
7. Rankings show data coverage, matched evidence, missing requirements, uncertainty and provisional state. Do not imply the highest score is the best hire.
8. Do not send resumes or candidate answers to a third-party LLM without legal basis, candidate notice/consent as required, data processing terms, retention and region approvals.
9. Avoid logging raw resume contents, candidate responses, credentials or unnecessary PII.
