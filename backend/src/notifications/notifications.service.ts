import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailData, MailEvent, render, RenderedMail } from './templates';

export type MailDriver = 'log' | 'resend' | 'n8n';

export interface MailMessage extends RenderedMail {
  event: MailEvent;
  to: string;
  data: MailData;
}

const RESEND_URL = 'https://api.resend.com/emails';
// College Wi-Fi can be slow to reach the mail provider; give it time before giving up.
const TIMEOUT_MS = 8000;

export interface MailLogEntry {
  at: string;
  event: MailEvent;
  to: string;
  ok: boolean;
  driver: MailDriver;
  ms: number;
  error?: string;
}

/**
 * Sends email through one of three drivers (MAIL_DRIVER):
 *  - log:    print to the console (default; tests and offline dev)
 *  - n8n:    POST to the n8n webhook, which sends it through Resend
 *  - resend: call the Resend API directly
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Mail');
  private readonly production: boolean;
  /** Recent messages, kept outside production so tests (and local dev) can read codes. */
  readonly outbox: MailMessage[] = [];
  /** What happened to the last emails (never the codes), for Admin → Settings. */
  private readonly log: MailLogEntry[] = [];

  constructor(private readonly config: ConfigService) {
    this.production = config.get('NODE_ENV') === 'production';
  }

  get driver(): MailDriver {
    return this.config.get<MailDriver>('MAIL_DRIVER', 'log');
  }

  /** For codes the user is waiting on: if the email can't be sent (in production), the request fails. */
  async sendOrThrow(event: MailEvent, to: string, data: MailData): Promise<boolean> {
    const sent = await this.deliver(event, to, data);
    if (!sent && this.production) throw new ServiceUnavailableException("We couldn't send the email. Try again in a minute.");
    return sent;
  }

  /** Newest first. */
  recent() {
    return { driver: this.driver, from: this.from(), entries: [...this.log].reverse() };
  }

  /** A real email through the configured driver, to check delivery end to end. */
  async test(to: string, name: string) {
    const ok = await this.deliver('mail.test', to, { name });
    return { ok, driver: this.driver, error: ok ? undefined : this.log.at(-1)?.error };
  }

  private record(entry: MailLogEntry) {
    this.log.push(entry);
    if (this.log.length > 50) this.log.shift();
  }

  /** For notices (account locked, password changed): a failed email never undoes the action. */
  async notify(event: MailEvent, to: string, data: MailData) {
    await this.deliver(event, to, data);
  }

  private async deliver(event: MailEvent, to: string, data: MailData): Promise<boolean> {
    const msg: MailMessage = { event, to, data, ...render(event, data) };
    if (!this.production) {
      this.outbox.push(msg);
      if (this.outbox.length > 100) this.outbox.shift();
      // Resend's test mode only delivers to the account owner, so print codes for the seeded demo accounts.
      if (data.code && process.env.NODE_ENV !== 'test') this.logger.log(`${event} code for ${to}: ${data.code}`);
    }
    if (this.driver === 'log') {
      if (process.env.NODE_ENV !== 'test' && !data.code) this.logger.log(`${event} → ${to}: ${msg.subject}`);
      this.record({ at: new Date().toISOString(), event, to, ok: true, driver: 'log', ms: 0 });
      return true;
    }
    const started = Date.now();
    const driver = this.driver;
    try {
      await this.withRetry(() => (driver === 'n8n' ? this.viaN8n(msg) : this.viaResend(msg)));
      this.record({ at: new Date().toISOString(), event, to, ok: true, driver, ms: Date.now() - started });
      return true;
    } catch (e) {
      const error = (e as Error).message;
      this.logger.warn(`Could not send ${event} to ${to} via ${driver}: ${error}`);
      this.record({ at: new Date().toISOString(), event, to, ok: false, driver, ms: Date.now() - started, error: error.slice(0, 200) });
      return false;
    }
  }

  private async withRetry(fn: () => Promise<void>) {
    try {
      await fn();
    } catch {
      // A short pause first: the usual causes (rate limit, a dropped connection) clear in a moment.
      if (process.env.NODE_ENV !== 'test') await new Promise((r) => setTimeout(r, 400));
      await fn();
    }
  }

  private async viaN8n(msg: MailMessage) {
    const res = await fetch(this.config.getOrThrow<string>('N8N_WEBHOOK_URL'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-HAAS-Secret': this.config.getOrThrow<string>('N8N_WEBHOOK_SECRET') },
      body: JSON.stringify({ event: msg.event, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, from: this.from() }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`n8n answered ${res.status}`);
  }

  private async viaResend(msg: MailMessage) {
    const send = (from: string) =>
      fetch(RESEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.config.getOrThrow<string>('RESEND_API_KEY')}` },
        body: JSON.stringify({
          from,
          to: [msg.to],
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          tags: [{ name: 'event', value: msg.event.replace(/\./g, '_') }],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

    let res = await send(this.from());
    // Our own domain isn't verified in Resend yet: fall back to the fallback sender
    // (Resend's test sender, which only reaches the Resend account owner).
    const fallback = this.config.get<string>('MAIL_FALLBACK_FROM');
    if (res.status === 403 && fallback && fallback !== this.from()) {
      const reason = await res.text();
      if (/domain|authorized|verif/i.test(reason)) {
        this.logger.warn(`Resend refused ${this.from()} (${reason.slice(0, 120)}); sending from ${fallback} instead`);
        res = await send(fallback);
      }
    }
    if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  private from() {
    return this.config.get<string>('MAIL_FROM', 'BMU Hostels <onboarding@resend.dev>');
  }
}
