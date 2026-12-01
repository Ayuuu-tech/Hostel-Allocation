/* Idempotent dev seed: 8 hostels with rooms, 1 admin, wardens, and (optionally) 2 sample students. */
import { hash } from '@node-rs/argon2';
import { PrismaClient, RoomStatus, RoomType } from '@prisma/client';
import { HOSTELS, ROOM_CAPACITY } from '@haas/shared';

const prisma = new PrismaClient();
const env = (key: string, fallback: string) => process.env[key] ?? fallback;

// Floors × rooms per floor, and the room-type pattern repeated along each floor.
const LAYOUT: Record<string, { floors: number; perFloor: number; pattern: RoomType[] }> = {
  BSH: { floors: 4, perFloor: 8, pattern: ['double', 'double', 'triple', 'single'] },
  RTH: { floors: 4, perFloor: 8, pattern: ['double', 'triple', 'double', 'single'] },
  APTA: { floors: 3, perFloor: 6, pattern: ['triple', 'triple', 'double'] },
  APTB: { floors: 3, perFloor: 6, pattern: ['triple', 'double', 'triple'] },
  MAITRI: { floors: 3, perFloor: 8, pattern: ['double', 'double', 'single'] },
  GARGI: { floors: 4, perFloor: 8, pattern: ['double', 'triple', 'single', 'double'] },
  KCH: { floors: 3, perFloor: 8, pattern: ['double', 'double', 'triple'] },
  APJ: { floors: 3, perFloor: 8, pattern: ['triple', 'double', 'single'] },
};

// Sample eligibility rules: the apartments are reserved for senior years.
const SENIOR_ONLY = ['APTA', 'APTB'];

// Staff accounts. Emails and names can be set in .env (SEED_WARDEN_*); the defaults are the demo
// accounts the automated tests use. Wardens given the same email are merged into one account
// that manages all of their hostels. Gender is only kept for the demo defaults (staff don't need one).
const warden = (key: string, email: string, name: string, gender: 'male' | 'female', hostels: string[]) => {
  const chosen = process.env[`SEED_WARDEN_${key}_EMAIL`] || email;
  return { email: chosen, name: process.env[`SEED_WARDEN_${key}_NAME`] || name, gender: chosen === email ? gender : null, hostels };
};
const WARDENS = Object.values(
  [
    warden('BOYS', 'warden.boys@bmu.edu.in', 'Rajesh Kumar', 'male', ['BSH', 'RTH', 'MAITRI']),
    warden('APARTMENTS', 'warden.apartments@bmu.edu.in', 'Anil Sharma', 'male', ['APTA', 'APTB']),
    warden('GIRLS', 'warden.girls@bmu.edu.in', 'Sunita Verma', 'female', ['GARGI', 'KCH', 'APJ']),
  ].reduce<Record<string, ReturnType<typeof warden>>>((acc, w) => {
    acc[w.email] = acc[w.email] ? { ...acc[w.email], hostels: [...acc[w.email].hostels, ...w.hostels] } : w;
    return acc;
  }, {}),
);

// SEED_SAMPLE_STUDENTS=false leaves students out, so they sign up themselves.
const SEED_STUDENTS = process.env.SEED_SAMPLE_STUDENTS !== 'false';

const STUDENTS = [
  { email: 'aarav.student@bmu.edu.in', name: 'Aarav Mehta', gender: 'male', rollNo: 'BMU24CSE001', stream: 'B.Tech CSE' },
  { email: 'diya.student@bmu.edu.in', name: 'Diya Kapoor', gender: 'female', rollNo: 'BMU24ECE002', stream: 'B.Tech ECE' },
] as const;

async function main() {
  const [adminHash, wardenHash, studentHash] = await Promise.all([
    hash(env('SEED_ADMIN_PASSWORD', 'Admin@12345')),
    hash(env('SEED_WARDEN_PASSWORD', 'Warden@12345')),
    hash(env('SEED_STUDENT_PASSWORD', 'Student@12345')),
  ]);

  const admin = await prisma.user.upsert({
    where: { email: env('SEED_ADMIN_EMAIL', 'admin@bmu.edu.in') },
    update: {},
    create: {
      email: env('SEED_ADMIN_EMAIL', 'admin@bmu.edu.in'),
      name: env('SEED_ADMIN_NAME', 'HAAS Administrator'),
      passwordHash: adminHash,
      role: 'admin',
      status: 'active',
      emailVerifiedAt: new Date(),
    },
  });

  // Hostels + rooms
  const hostelIds: Record<string, string> = {};
  for (const h of HOSTELS) {
    const layout = LAYOUT[h.code];
    const hostel = await prisma.hostel.upsert({
      where: { code: h.code },
      update: { name: h.name, gender: h.gender },
      create: { code: h.code, name: h.name, gender: h.gender },
    });
    hostelIds[h.code] = hostel.id;

    let total = 0;
    for (let floor = 1; floor <= layout.floors; floor++) {
      for (let i = 1; i <= layout.perFloor; i++) {
        const type = layout.pattern[(i - 1) % layout.pattern.length];
        const capacity = ROOM_CAPACITY[type];
        const roomNumber = `${floor}${String(i).padStart(2, '0')}`;
        // A couple of rooms per hostel start under maintenance, for realistic demo data.
        const status: RoomStatus = floor === 1 && i === layout.perFloor ? 'maintenance' : 'available';
        await prisma.room.upsert({
          where: { hostelId_roomNumber: { hostelId: hostel.id, roomNumber } },
          update: {},
          create: { hostelId: hostel.id, floor, roomNumber, type, capacity, status },
        });
        total += capacity;
      }
    }
    await prisma.hostel.update({ where: { id: hostel.id }, data: { totalCapacity: total } });
  }

  // Wardens
  for (const w of WARDENS) {
    const assignedHostelIds = w.hostels.map((c) => hostelIds[c]);
    await prisma.user.upsert({
      where: { email: w.email },
      update: { wardenProfile: { update: { assignedHostelIds } } },
      create: {
        email: w.email,
        name: w.name,
        gender: w.gender,
        passwordHash: wardenHash,
        role: 'warden',
        status: 'active',
        emailVerifiedAt: new Date(),
        wardenProfile: { create: { assignedHostelIds } },
      },
    });
  }

  // Apartments: 3rd and 4th years only.
  for (const code of SENIOR_ONLY) {
    const hostelId = hostelIds[code];
    if ((await prisma.eligibilityRule.count({ where: { hostelId } })) === 0) {
      await prisma.eligibilityRule.createMany({
        data: [3, 4].map((year) => ({ hostelId, year, createdById: admin.id })),
      });
    }
  }

  // Sample students (already registered, consent given)
  for (const s of SEED_STUDENTS ? STUDENTS : []) {
    await prisma.user.upsert({
      where: { email: s.email },
      update: {},
      create: {
        email: s.email,
        name: s.name,
        gender: s.gender,
        passwordHash: studentHash,
        role: 'student',
        status: 'active',
        emailVerifiedAt: new Date(),
        studentProfile: {
          create: {
            rollNo: s.rollNo,
            batch: '2024-2028',
            year: 2,
            stream: s.stream,
            antiRaggingAck: true,
            antiRaggingAckAt: new Date(),
          },
        },
      },
    });
  }

  const [hostels, rooms, beds] = await Promise.all([
    prisma.hostel.count(),
    prisma.room.count(),
    prisma.room.aggregate({ _sum: { capacity: true } }),
  ]);
  console.log(`Seeded ${hostels} hostels, ${rooms} rooms, ${beds._sum.capacity} beds.`);
  console.log('Dev logins (passwords from .env SEED_* values):');
  console.log(`  admin    ${admin.email}`);
  WARDENS.forEach((w) => console.log(`  warden   ${w.email}  → ${w.hostels.join(', ')}`));
  if (SEED_STUDENTS) STUDENTS.forEach((s) => console.log(`  student  ${s.email}  (${s.gender})`));
  else console.log('  students sign up themselves (SEED_SAMPLE_STUDENTS=false)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
