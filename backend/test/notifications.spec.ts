import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../src/notifications/notifications.service';
import { render } from '../src/notifications/templates';

const service = (env: Record<string, string>) => new NotificationsService(new ConfigService(env));

describe('NotificationsService', () => {
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn(async () => new Response('{}', { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('log driver sends nothing and keeps the message in the outbox', async () => {
    const mail = service({ MAIL_DRIVER: 'log' });
    await mail.sendOrThrow('otp.signup', 'a@bmu.edu.in', { name: 'Aarav', code: '123456' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mail.outbox.at(-1)).toMatchObject({ event: 'otp.signup', to: 'a@bmu.edu.in', data: { code: '123456' } });
  });

  it('n8n driver posts the rendered email with the shared secret', async () => {
    const mail = service({ MAIL_DRIVER: 'n8n', N8N_WEBHOOK_URL: 'http://n8n.test/webhook/haas-mail', N8N_WEBHOOK_SECRET: 's3cret-s3cret-s3cret' });
    await mail.sendOrThrow('otp.login', 'a@bmu.edu.in', { name: 'Aarav', code: '654321' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://n8n.test/webhook/haas-mail');
    expect(init.headers['X-HAAS-Secret']).toBe('s3cret-s3cret-s3cret');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ event: 'otp.login', to: 'a@bmu.edu.in', subject: 'Your BMU Hostels sign-in code' });
    expect(body.html).toContain('654321');
  });

  it('resend driver calls the Resend API with the key and an event tag', async () => {
    const mail = service({ MAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test' });
    await mail.notify('account.unlocked', 'a@bmu.edu.in', { name: 'Aarav' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body)).toMatchObject({ to: ['a@bmu.edu.in'], tags: [{ name: 'event', value: 'account_unlocked' }] });
  });

  it('falls back to MAIL_FALLBACK_FROM when Resend refuses an unverified domain', async () => {
    fetchMock
      .mockImplementationOnce(async () => new Response('{"message":"This API key is not authorized to send emails from ayushmaan.me"}', { status: 403 }))
      .mockImplementationOnce(async () => new Response('{"id":"x"}', { status: 200 }));
    const mail = service({
      MAIL_DRIVER: 'resend',
      RESEND_API_KEY: 're_test',
      MAIL_FROM: 'BMU Hostels <noreply@ayushmaan.me>',
      MAIL_FALLBACK_FROM: 'BMU Hostels <onboarding@resend.dev>',
    });
    await mail.sendOrThrow('otp.login', 'a@bmu.edu.in', { name: 'Aarav', code: '123456' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).from).toBe('BMU Hostels <noreply@ayushmaan.me>');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).from).toBe('BMU Hostels <onboarding@resend.dev>');
  });

  it('sends from our own domain when Resend accepts it (no fallback)', async () => {
    const mail = service({ MAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test', MAIL_FROM: 'BMU Hostels <noreply@ayushmaan.me>', MAIL_FALLBACK_FROM: 'BMU Hostels <onboarding@resend.dev>' });
    await mail.sendOrThrow('otp.login', 'anyone@gmail.com', { name: 'Aarav', code: '123456' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ from: 'BMU Hostels <noreply@ayushmaan.me>', to: ['anyone@gmail.com'] });
  });

  it('retries once, then fails a code email with 503 in production', async () => {
    fetchMock.mockImplementation(async () => new Response('down', { status: 502 }));
    const mail = service({ MAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test', NODE_ENV: 'production' });
    await expect(mail.sendOrThrow('otp.reset', 'a@bmu.edu.in', { name: 'Aarav', code: '111111' })).rejects.toThrow(ServiceUnavailableException);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never throws for notices, and not for codes outside production', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const prod = service({ MAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test', NODE_ENV: 'production' });
    await expect(prod.notify('account.locked', 'a@bmu.edu.in', { name: 'Aarav' })).resolves.toBeUndefined();
    const dev = service({ MAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test' });
    // Outside production the request goes on (the code is in the server log), but the caller is told it wasn't delivered.
    await expect(dev.sendOrThrow('otp.signup', 'a@bmu.edu.in', { name: 'Aarav', code: '222222' })).resolves.toBe(false);
  });

  it('escapes user-supplied names in HTML', () => {
    const { html, text } = render('otp.signup', { name: '<script>x</script>', code: '123456' });
    expect(html).not.toContain('<script>');
    expect(text).toContain('<script>x</script>'); // plain text is not HTML
  });
});
