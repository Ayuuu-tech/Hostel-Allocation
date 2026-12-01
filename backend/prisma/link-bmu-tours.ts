/**
 * Links BMU's official virtual-tour scenes (published on Google Maps) to hostels and rooms that
 * don't have a 360° tour yet. Run: npm run tours:bmu -w backend
 *
 * The scenes are generic ("boys double occupancy room"), not a specific hostel's rooms, so wardens
 * should replace them with their own hostel's photos where those differ.
 */
import path from 'node:path';
import { config } from 'dotenv';
import { BMU_HOSTEL_SCENES as S, BMU_VIRTUAL_TOUR, streetViewEmbedUrl } from '@haas/shared';
import { PrismaClient, RoomType } from '@prisma/client';

config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const prisma = new PrismaClient();

const PLAN = {
  male: { rooms: { double: S.boysDouble, triple: S.boysTriple } as Partial<Record<RoomType, typeof S.boysDouble>> },
  female: { rooms: { single: S.girlsSingle, double: S.girlsDouble } as Partial<Record<RoomType, typeof S.boysDouble>> },
};

async function main() {
  let hostelsLinked = 0;
  let roomsLinked = 0;
  for (const h of await prisma.hostel.findMany()) {
    const plan = PLAN[h.gender];
    // Hostels get BMU's full official virtual tour (its Section Menu has the hostel scenes);
    // rooms get the matching single room view.
    if (!h.tourAssetUrl) {
      const url = BMU_VIRTUAL_TOUR.embedUrl;
      await prisma.$transaction([
        prisma.hostel.update({ where: { id: h.id }, data: { tourAssetUrl: url } }),
        prisma.auditLog.create({ data: { actorId: null, action: 'tour.link', entityType: 'Hostel', entityId: h.id, afterState: { tourAssetUrl: url, source: 'bmu_official_tour', scene: 'BMU virtual tour' } } }),
      ]);
      hostelsLinked++;
    }
    for (const [type, scene] of Object.entries(plan.rooms) as [RoomType, typeof S.boysDouble][]) {
      const url = streetViewEmbedUrl(scene);
      const rooms = await prisma.room.findMany({ where: { hostelId: h.id, type, tourAssetUrl: null }, select: { id: true } });
      if (!rooms.length) continue;
      await prisma.$transaction([
        prisma.room.updateMany({ where: { id: { in: rooms.map((r) => r.id) } }, data: { tourAssetUrl: url } }),
        prisma.auditLog.create({
          data: { actorId: null, action: 'tour.link', entityType: 'Hostel', entityId: h.id, afterState: { roomType: type, rooms: rooms.length, tourAssetUrl: url, source: 'bmu_official_tour', scene: scene.label } },
        }),
      ]);
      roomsLinked += rooms.length;
    }
  }
  console.log(`Linked BMU official 360° views: ${hostelsLinked} hostels, ${roomsLinked} rooms (only where no tour existed).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
