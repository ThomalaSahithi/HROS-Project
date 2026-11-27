BEGIN;
COPY public.recruitment_faqs (id, hospital_id, question, answer, category, is_active, created_at) FROM stdin;
33333333-3333-4333-8333-333333333331	\N	How do I apply for a job?	Browse published vacancies, select a suitable position, review its requirements and submit your application through the recruitment platform.	Application Process	t	2026-11-02 08:24:59.129662+00
33333333-3333-4333-8333-333333333332	\N	What documents are generally required?	Depending on the vacancy, applicants may need a resume, educational certificates, professional registration and relevant experience documents. Check the specific vacancy requirements.	Documents	t	2026-11-02 08:24:59.129662+00
33333333-3333-4333-8333-333333333333	\N	What are the recruitment stages?	A typical process includes application submission, initial screening, shortlisting, interview and final selection. The actual process may vary by hospital and vacancy.	Recruitment	t	2026-11-02 08:24:59.129662+00
\.
COMMIT;
