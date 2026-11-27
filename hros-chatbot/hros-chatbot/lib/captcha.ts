import crypto from "crypto";

const CAPTCHA_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const CAPTCHA_LENGTH = 5;
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

function getCaptchaSecret(): string {
  return (
    process.env.HROS_CAPTCHA_SECRET ||
    process.env.JWT_SECRET ||
    "hros-local-captcha-signing-key"
  );
}

function signPayload(payload: string): string {
  return crypto
    .createHmac("sha256", getCaptchaSecret())
    .update(payload)
    .digest("base64url");
}

export function generateCaptcha(): { text: string; token: string } {
  let text = "";
  for (let i = 0; i < CAPTCHA_LENGTH; i += 1) {
    text += CAPTCHA_CHARSET[crypto.randomInt(0, CAPTCHA_CHARSET.length)];
  }
  const nonce = crypto.randomBytes(8).toString("hex");
  const expiresAt = Date.now() + CAPTCHA_TTL_MS;
  const payload = `${nonce}.${expiresAt}.${text}`;
  const sig = signPayload(payload);
  const encodedPayload = Buffer.from(payload, "utf8").toString("base64url");
  return {
    text,
    token: `local.${encodedPayload}.${sig}`,
  };
}

export function verifyCaptcha(token: string, answer: string): boolean {
  if (!token || !answer) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "local") return false;

  const [, encodedPayload, providedSig] = parts;
  let payload = "";
  try {
    payload = Buffer.from(encodedPayload, "base64url").toString("utf8");
  } catch {
    return false;
  }

  const expectedSig = signPayload(payload);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return false;
  }

  const payloadParts = payload.split(".");
  if (payloadParts.length !== 3) return false;
  const expiresAt = Number(payloadParts[1]);
  const expectedText = payloadParts[2];

  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
    return false;
  }

  return answer.trim().toLowerCase() === expectedText.toLowerCase();
}
