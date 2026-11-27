CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL
        REFERENCES user_profiles(user_id) ON DELETE CASCADE,
    token_hash char(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT password_reset_token_expiry_valid
        CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS
    password_reset_tokens_user_created_idx
ON password_reset_tokens (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS
    password_reset_tokens_active_expiry_idx
ON password_reset_tokens (expires_at)
WHERE used_at IS NULL;