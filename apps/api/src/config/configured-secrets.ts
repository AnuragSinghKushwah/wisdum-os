/** Environment variable names that hold a credential: `GEMINI_API_KEY`, `JWT_SECRET`, `SLACK_BOT_TOKEN`… */
const SECRET_NAME = /(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PASS)$/i;
/** Shorter values are too likely to appear in ordinary text ("not-required"). */
const MIN_SECRET_LENGTH = 16;
const MIN_URL_PASSWORD_LENGTH = 8;

/**
 * The secrets this server is configured with, so the secret guard can remove them from text
 * whatever their format (ADR 0026): every credential-named environment variable, and the password
 * inside any `…_URL` such as `DATABASE_URL`. Values are kept in memory only, never logged.
 */
export function configuredSecrets(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const secrets = new Set<string>();
  for (const [name, raw] of Object.entries(env)) {
    const value = raw?.trim() ?? '';
    if (value.length === 0 || /\s/.test(value)) continue;
    if (SECRET_NAME.test(name) && value.length >= MIN_SECRET_LENGTH) {
      secrets.add(value);
    }
    if (name.endsWith('_URL')) {
      const password = urlPassword(value);
      if (password !== undefined && password.length >= MIN_URL_PASSWORD_LENGTH)
        secrets.add(password);
    }
  }
  return [...secrets];
}

function urlPassword(value: string): string | undefined {
  try {
    const password = decodeURIComponent(new URL(value).password);
    return password.length > 0 ? password : undefined;
  } catch {
    return undefined;
  }
}
