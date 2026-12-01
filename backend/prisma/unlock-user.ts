/**
 * Unlocks an account from the command line, for when the locked account is the admin's own
 * (nobody else could unlock it from the Users page).
 *   npm run user:unlock -w backend -- admin@bmu.edu.in
 */
import path from 'node:path';
import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';

config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error('Usage: npm run user:unlock -w backend -- <email>');
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, lockedAt: true } });
    if (!user) throw new Error(`No account for ${email}`);
    if (!user.lockedAt) return console.log(`${email} is not locked.`);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { lockedAt: null, failedLoginCount: 0 } }),
      prisma.auditLog.create({
        data: { actorId: null, action: 'user.unlock', entityType: 'User', entityId: user.id, beforeState: { lockedAt: user.lockedAt.toISOString() }, afterState: { via: 'cli' } },
      }),
    ]);
    console.log(`Unlocked ${email}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
