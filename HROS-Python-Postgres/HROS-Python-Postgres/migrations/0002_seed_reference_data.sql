-- Optional smoke-test seed data only. Uses deliberately synthetic records.
INSERT INTO hospitals(id,name,location,email)
VALUES ('11111111-1111-4111-8111-111111111111','HROS Demo Hospital','Hyderabad','hr@example.test')
ON CONFLICT (id) DO NOTHING;
INSERT INTO user_profiles(user_id,role,hospital_id)
VALUES ('22222222-2222-4222-8222-222222222222','admin','11111111-1111-4111-8111-111111111111')
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO jobs(id,hospital_id,title,department,description,qualifications,experience_required,employment_type,status)
VALUES ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','Clinical Data Analyst','Health Informatics','Maintain clinical reporting workflows','BSc/BE in relevant discipline','2 years','Full-time','published')
ON CONFLICT (id) DO NOTHING;
