import { useTestDatabase } from './test-db';

useTestDatabase();
// Rate limiting is exercised by its own spec; keep it out of the way elsewhere.
process.env.AUTH_RATE_LIMIT = '1000';
process.env.AUTH_IP_RATE_LIMIT = '100000';
// Tests call WindowsService.syncScheduled() directly instead of waiting on a timer.
process.env.WINDOW_SYNC_INTERVAL_SECONDS = '0';
// Uploads from tests go to a throwaway folder, never the dev uploads directory.
process.env.STORAGE_DRIVER = 'local';
process.env.UPLOAD_DIR = require('node:path').join(require('node:os').tmpdir(), 'haas-test-uploads');
// Never send real email from tests; codes are read from NotificationsService.outbox.
process.env.MAIL_DRIVER = 'log';
// Lockout is exercised by its own spec; elsewhere a few wrong passwords must not lock seeded users.
process.env.LOGIN_LOCK_THRESHOLD = '1000';
// The developer's .env may have login codes switched off; tests assume the default (on) unless a spec says otherwise.
process.env.LOGIN_OTP_REQUIRED = 'true';
