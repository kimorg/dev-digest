/**
 * Secret redaction for outbound error and log text (SPEC-008 AC-119, AC-122).
 * Never applied to prompt input: untrusted text is not keyword-scanned.
 */

const REDACTED = '***';

/** `Authorization: <scheme> <value>` (also `=` and the quoted JSON form). */
const AUTHORIZATION_HEADER =
  /(\bAuthorization["']?\s*[:=]\s*["']?)(?:(?:Bearer|Basic|Token)\s+)?[^\s"',;}]+/gi;
/** A bare `Bearer <token>`; the minimum length spares prose such as "Bearer token". */
const BEARER_TOKEN = /(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
/** OpenAI (`sk-`), Anthropic (`sk-ant-`) and OpenRouter (`sk-or-`) keys. */
const LLM_API_KEY = /\bsk-[A-Za-z0-9_*-]{4,}/g;
/** GitHub classic and fine-grained personal access tokens. */
const GITHUB_TOKEN = /\b(?:ghp_|github_pat_)[A-Za-z0-9_]+/g;

export function redactSecrets(text: string): string {
  return text
    .replace(AUTHORIZATION_HEADER, `$1${REDACTED}`)
    .replace(BEARER_TOKEN, `$1${REDACTED}`)
    .replace(LLM_API_KEY, REDACTED)
    .replace(GITHUB_TOKEN, REDACTED);
}
