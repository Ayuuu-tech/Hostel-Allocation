import { execSync } from 'node:child_process';
import path from 'node:path';
import { useTestDatabase } from './test-db';

// Non-destructive: apply pending migrations and the idempotent seed to the test database.
// Tests create their own uniquely-named data, so they never depend on a wiped DB.
export default function globalSetup() {
  useTestDatabase();
  // The tests sign in as the demo accounts, so seed those whatever the dev .env customises.
  // (Set explicitly: Prisma's config would otherwise fill missing values from .env.)
  const env = {
    ...process.env,
    SEED_ADMIN_EMAIL: 'admin@bmu.edu.in',
    SEED_ADMIN_NAME: 'HAAS Administrator',
    SEED_WARDEN_BOYS_EMAIL: 'warden.boys@bmu.edu.in',
    SEED_WARDEN_BOYS_NAME: 'Rajesh Kumar',
    SEED_WARDEN_APARTMENTS_EMAIL: 'warden.apartments@bmu.edu.in',
    SEED_WARDEN_APARTMENTS_NAME: 'Anil Sharma',
    SEED_WARDEN_GIRLS_EMAIL: 'warden.girls@bmu.edu.in',
    SEED_WARDEN_GIRLS_NAME: 'Sunita Verma',
    SEED_SAMPLE_STUDENTS: 'true',
  };
  const opts = { cwd: path.resolve(__dirname, '..'), env, stdio: 'pipe' as const };
  execSync('npx prisma migrate deploy', opts);
  execSync('npx prisma db seed', opts);
}
