CREATE TABLE IF NOT EXISTS hr_profiles (
    user_id uuid PRIMARY KEY
        REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    full_name text,
    phone text,
    job_title text,
    department text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_change_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL
        REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    new_email text NOT NULL,
    token_hash char(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT email_change_token_expiry_valid
        CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS
    email_change_tokens_user_created_idx
ON email_change_tokens (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS
    email_change_tokens_active_expiry_idx
ON email_change_tokens (expires_at)
WHERE used_at IS NULL;