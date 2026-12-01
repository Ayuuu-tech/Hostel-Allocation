# n8n email workflow

HAAS doesn't talk to a mail server itself. With `MAIL_DRIVER=n8n`, the backend posts every email to this workflow, and the workflow sends it through Resend.

```
HAAS backend ── POST /webhook/haas-mail ──▶ [Webhook, Header Auth: X-HAAS-Secret]
                                                   │ wrong secret → 403
                                                   ▼
                                            [Route by event]
                     otp.*  ──▶ Code email      (category=code, unique X-Entity-Ref-ID)
       account.locked*, password.changed ──▶ Security email (category=security)
                account.unlocked ──▶ Notice email    (category=notice)
                         anything else ──▶ 400 Unknown event
                                                   │
                                                   ▼
                                            [Send via Resend] ──ok──▶ 200 {sent: true, id}
                                                   └──error──▶ 502 {sent: false}
```

The backend renders the subject and HTML itself, so `MAIL_DRIVER=resend` (no n8n) sends exactly the same emails. n8n adds the routing, the tags you can filter by in the Resend dashboard, and one place to add more channels later (WhatsApp, Slack alerts for locked accounts, and so on).

## Set up

1. Start n8n: `npx n8n` (UI at http://localhost:5678). n8n only supports certain Node LTS versions. If it refuses to start on this machine's Node, run it with Node 22 (for example `npx -p node@22 -p n8n n8n`).
2. Create two **Header Auth** credentials (Credentials → Add → Header Auth):
   - **HAAS webhook secret**: name `X-HAAS-Secret`, value = `N8N_WEBHOOK_SECRET` from the HAAS `.env`.
   - **Resend API**: name `Authorization`, value `Bearer re_…` (your Resend API key).
3. Workflows → Import from file → `haas-mail.workflow.json`. Open both credential nodes ("HAAS backend" and "Send via Resend") and pick the credentials from step 2.
4. Activate the workflow (toggle at the top). The production URL is `http://localhost:5678/webhook/haas-mail`.
5. In the HAAS `.env`: `MAIL_DRIVER=n8n`, `N8N_WEBHOOK_URL=http://localhost:5678/webhook/haas-mail`. Restart the backend.

## Check it

```bash
curl -i -X POST http://localhost:5678/webhook/haas-mail \
  -H 'Content-Type: application/json' -H "X-HAAS-Secret: $N8N_WEBHOOK_SECRET" \
  -d '{"event":"account.unlocked","to":"YOUR_RESEND_ACCOUNT_EMAIL","from":"BMU Hostels <onboarding@resend.dev>","subject":"Test","html":"<p>Hello from n8n</p>","text":"Hello from n8n"}'
```

`200 {"sent":true,…}` means the email went out. Without a verified domain, Resend only delivers to the email address you signed up to Resend with.
