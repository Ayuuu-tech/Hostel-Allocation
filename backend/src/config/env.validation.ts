/** Fails fast at boot when required configuration is missing or unsafe. */
export function validateEnv(env: Record<string, unknown>) {
  const errors: string[] = [];
  if (!env.DATABASE_URL) errors.push('DATABASE_URL is required');
  const secret = String(env.JWT_ACCESS_SECRET ?? '');
  if (secret.length < 32) errors.push('JWT_ACCESS_SECRET must be at least 32 characters');
  const mail = String(env.MAIL_DRIVER ?? 'log');
  if (!['log', 'resend', 'n8n'].includes(mail)) errors.push('MAIL_DRIVER must be log, resend or n8n');
  if (mail === 'log' && env.NODE_ENV === 'production') errors.push('MAIL_DRIVER=log cannot be used in production (codes would never reach users)');
  if (mail === 'resend' && !env.RESEND_API_KEY) errors.push('RESEND_API_KEY is required when MAIL_DRIVER=resend');
  if (mail === 'n8n') {
    if (!env.N8N_WEBHOOK_URL) errors.push('N8N_WEBHOOK_URL is required when MAIL_DRIVER=n8n');
    if (String(env.N8N_WEBHOOK_SECRET ?? '').length < 16) errors.push('N8N_WEBHOOK_SECRET must be at least 16 characters');
  }
  if (errors.length) throw new Error(`Invalid environment:\n  - ${errors.join('\n  - ')}`);
  return env;
}
