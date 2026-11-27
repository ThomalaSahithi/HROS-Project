ALTER TABLE user_credentials
ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS email_verification_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL
        REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    code_hash char(64) NOT NULL,
    expires_at timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT email_verification_attempts_valid
        CHECK (attempts >= 0 AND attempts <= 5),
    CONSTRAINT email_verification_expiry_valid
        CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS
    email_verification_codes_user_created_idx
ON email_verification_codes (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS
    email_verification_codes_active_expiry_idx
ON email_verification_codes (expires_at)
WHERE used_at IS NULL;
