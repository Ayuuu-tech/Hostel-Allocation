/** Every email HAAS sends. Rendered here so the n8n and direct-Resend paths send identical mail. */
export type MailEvent =
  | 'otp.signup'
  | 'otp.login'
  | 'otp.reset'
  | 'account.locked'
  | 'account.locked.admin'
  | 'account.unlocked'
  | 'password.changed'
  | 'allocation.assigned'
  | 'allocation.withdrawn'
  | 'account.invited'
  | 'roommate.request'
  | 'roommate.accepted'
  | 'mail.test'
  | 'notice.posted'
  | 'leave.decided';

export interface MailData {
  name: string;
  code?: string;
  minutes?: number;
  /** account.locked.admin: who was locked. */
  studentEmail?: string;
  ip?: string;
  /** allocation.*: where the student was placed. */
  hostelName?: string;
  roomNumber?: string;
  /** account.invited: where to sign in. */
  siteUrl?: string;
  /** roommate.*: the other student, and how well they match. */
  otherName?: string;
  score?: number | null;
  /** notice.posted / leave.decided */
  title?: string;
  body?: string;
  decision?: string;
  remarks?: string;
  passCode?: string;
}

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

const OTP_COPY: Record<'otp.signup' | 'otp.login' | 'otp.reset', { subject: string; lead: string }> = {
  'otp.signup': { subject: 'Verify your email for BMU Hostels', lead: 'Use this code to verify your email and finish creating your account.' },
  'otp.login': { subject: 'Your BMU Hostels sign-in code', lead: 'Use this code to finish signing in.' },
  'otp.reset': { subject: 'Reset your BMU Hostels password', lead: 'Use this code to set a new password.' },
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function layout(heading: string, body: string) {
  return `<!doctype html><html><body style="margin:0;background:#fbfaf7;font-family:Arial,Helvetica,sans-serif;color:#18213a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #ebe6dc;border-radius:12px;overflow:hidden">
<tr><td style="background:#16203a;color:#ffffff;padding:18px 24px;font-size:16px;font-weight:bold">BML Munjal University · Hostels</td></tr>
<tr><td style="height:4px;background:linear-gradient(90deg,#ffb300,#ff5900,#804775,#3d67b1,#00c4ff,#00aa8d,#40c98b)"></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 12px;font-size:20px">${heading}</h1>
${body}
</td></tr></table>
<p style="font-size:12px;color:#5b6378;margin:16px 0 0">You received this because of activity on your BMU Hostels account.</p>
</td></tr></table></body></html>`;
}

const p = (s: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#18213a">${s}</p>`;

export function render(event: MailEvent, d: MailData): RenderedMail {
  const name = escape(d.name);
  switch (event) {
    case 'otp.signup':
    case 'otp.login':
    case 'otp.reset': {
      const { subject, lead } = OTP_COPY[event];
      const minutes = d.minutes ?? 10;
      return {
        subject,
        text: `Hi ${d.name},\n\n${lead}\n\n${d.code}\n\nThe code expires in ${minutes} minutes. If you didn't ask for it, ignore this email.`,
        html: layout(
          subject,
          p(`Hi ${name},`) +
            p(lead) +
            `<p style="margin:8px 0 18px;font-size:32px;font-weight:bold;letter-spacing:8px;color:#16203a">${escape(d.code ?? '')}</p>` +
            p(`The code expires in ${minutes} minutes. If you didn't ask for it, ignore this email.`),
        ),
      };
    }
    case 'account.locked':
      return {
        subject: 'Your BMU Hostels account is locked',
        text: `Hi ${d.name},\n\nYour account was locked after 5 wrong passwords. Contact the hostel office to unlock it. If this wasn't you, tell the office so they can check.`,
        html: layout(
          'Your account is locked',
          p(`Hi ${name},`) +
            p('Your account was locked after 5 wrong passwords.') +
            p("Contact the hostel office to unlock it. If this wasn't you, tell the office so they can check."),
        ),
      };
    case 'account.locked.admin':
      return {
        subject: `Account locked: ${d.studentEmail}`,
        text: `${d.name} (${d.studentEmail}) was locked after 5 wrong passwords${d.ip ? ` from IP ${d.ip}` : ''}. Unlock it from Admin → Users once you've confirmed it's them.`,
        html: layout(
          'An account was locked',
          p(`<strong>${name}</strong> (${escape(d.studentEmail ?? '')}) was locked after 5 wrong passwords${d.ip ? ` from IP ${escape(d.ip)}` : ''}.`) +
            p("Unlock it from Admin → Users once you've confirmed it's them."),
        ),
      };
    case 'account.unlocked':
      return {
        subject: 'Your BMU Hostels account is unlocked',
        text: `Hi ${d.name},\n\nThe hostel office has unlocked your account. You can sign in again.`,
        html: layout('Your account is unlocked', p(`Hi ${name},`) + p('The hostel office has unlocked your account. You can sign in again.')),
      };
    case 'allocation.assigned':
      return {
        subject: `Your hostel room: ${d.hostelName}, room ${d.roomNumber}`,
        text: `Hi ${d.name},\n\nThe hostel office has allotted you ${d.hostelName}, room ${d.roomNumber}. Sign in to BMU Hostels to see your room and roommates.`,
        html: layout(
          'Your hostel room is ready',
          p(`Hi ${name},`) +
            p(`The hostel office has allotted you <strong>${escape(d.hostelName ?? '')}, room ${escape(d.roomNumber ?? '')}</strong>.`) +
            p('Sign in to BMU Hostels to see your room. To change it later, request a room change from My room.'),
        ),
      };
    case 'allocation.withdrawn':
      return {
        subject: 'Your hostel room allotment was withdrawn',
        text: `Hi ${d.name},\n\nThe hostel office withdrew your allotment of ${d.hostelName}, room ${d.roomNumber}. You'll be told when a new room is assigned, or you can pick one when selection opens.`,
        html: layout(
          'Your allotment was withdrawn',
          p(`Hi ${name},`) +
            p(`The hostel office withdrew your allotment of <strong>${escape(d.hostelName ?? '')}, room ${escape(d.roomNumber ?? '')}</strong>.`) +
            p("You'll be told when a new room is assigned, or you can pick one yourself when room selection opens."),
        ),
      };
    case 'account.invited': {
      const room = d.hostelName ? ` and allotted you ${d.hostelName}, room ${d.roomNumber}` : '';
      const site = d.siteUrl ?? 'the BMU Hostels site';
      return {
        subject: 'Your BMU Hostels account is ready',
        text: `Hi ${d.name},\n\nThe hostel office created your BMU Hostels account${room}.\n\nTo sign in for the first time:\n1. Open ${site}/forgot-password\n2. Enter this email address\n3. Set a password with the code we send you\n\nThen sign in and accept the anti-ragging undertaking.`,
        html: layout(
          'Your account is ready',
          p(`Hi ${name},`) +
            p(`The hostel office created your BMU Hostels account${d.hostelName ? ` and allotted you <strong>${escape(d.hostelName)}, room ${escape(d.roomNumber ?? '')}</strong>` : ''}.`) +
            p('To sign in for the first time:') +
            `<ol style="margin:0 0 14px;padding-left:20px;font-size:15px;line-height:1.7;color:#18213a"><li>Open <a href="${escape(site)}/forgot-password" style="color:#3d67b1">${escape(site)}/forgot-password</a></li><li>Enter this email address</li><li>Set a password with the code we send you</li></ol>` +
            p('Then sign in and accept the anti-ragging undertaking.'),
        ),
      };
    }
    case 'roommate.request': {
      const match = d.score != null ? ` You're a ${d.score}% match.` : '';
      return {
        subject: `${d.otherName} wants to be your roommate`,
        text: `Hi ${d.name},\n\n${d.otherName} sent you a roommate request.${match} Open BMU Hostels → Roommates to accept or decline.`,
        html: layout(`${escape(d.otherName ?? '')} wants to be your roommate`, p(`Hi ${name},`) + p(`<strong>${escape(d.otherName ?? '')}</strong> sent you a roommate request.${match}`) + p('Open BMU Hostels → <strong>Roommates</strong> to accept or decline.')),
      };
    }
    case 'roommate.accepted':
      return {
        subject: `${d.otherName} accepted your roommate request`,
        text: `Hi ${d.name},\n\n${d.otherName} accepted. You're now roommates: when room selection opens, either of you can book a room for both.`,
        html: layout('You have a roommate', p(`Hi ${name},`) + p(`<strong>${escape(d.otherName ?? '')}</strong> accepted your request. You're now roommates.`) + p('When room selection opens, either of you can book a room for the whole group.')),
      };
    case 'mail.test':
      return {
        subject: 'BMU Hostels email check',
        text: `Hi ${d.name},\n\nThis is a test email from BMU Hostels. If you can read it, emails and login codes are reaching this inbox.`,
        html: layout('Email is working', p(`Hi ${name},`) + p('This is a test email from BMU Hostels. If you can read it, emails and login codes are reaching this inbox.')),
      };
    case 'notice.posted':
      return {
        subject: `Hostel notice: ${d.title}`,
        text: `Hi ${d.name},\n\n${d.title}\n\n${d.body}\n\n${d.hostelName ?? 'Hostel office'}`,
        html: layout(escape(d.title ?? 'Notice'), p(`Hi ${name},`) + p(escape(d.body ?? '').replace(/\n/g, '<br>')) + p(`<span style="color:#5b6378">${escape(d.hostelName ?? 'Hostel office')}</span>`)),
      };
    case 'leave.decided':
      return {
        subject: `Your leave request was ${d.decision}`,
        text: `Hi ${d.name},\n\nYour leave request was ${d.decision}.${d.remarks ? ` Note from the warden: ${d.remarks}` : ''}${d.passCode ? `\n\nGate pass code: ${d.passCode}. Show it at the gate from My room → Leave.` : ''}`,
        html: layout(
          `Leave ${escape(d.decision ?? '')}`,
          p(`Hi ${name},`) +
            p(`Your leave request was <strong>${escape(d.decision ?? '')}</strong>.${d.remarks ? ` Note from the warden: ${escape(d.remarks)}` : ''}`) +
            (d.passCode ? `<p style="margin:8px 0 18px;font-size:28px;font-weight:bold;letter-spacing:6px;color:#16203a">${escape(d.passCode)}</p>` + p('Show this gate pass code at the gate. It is also in BMU Hostels → Leave.') : ''),
        ),
      };
    case 'password.changed':
      return {
        subject: 'Your BMU Hostels password was changed',
        text: `Hi ${d.name},\n\nYour password was just changed and you were signed out on every device. If this wasn't you, contact the hostel office now.`,
        html: layout(
          'Your password was changed',
          p(`Hi ${name},`) +
            p('Your password was just changed and you were signed out on every device.') +
            p("If this wasn't you, contact the hostel office now."),
        ),
      };
  }
}
