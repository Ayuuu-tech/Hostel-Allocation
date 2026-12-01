import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import {
  AllocationWindowView,
  ClientToServerEvents,
  LIVE_NAMESPACE,
  RoomUpdatedEvent,
  ServerToClientEvents,
  SubscribeAck,
  SwapUpdatedEvent,
} from '@haas/shared';
import { isUUID } from 'class-validator';
import { Namespace, Socket } from 'socket.io';
import { AccessTokenPayload, AUTH_USER_SELECT, AuthUser } from '../auth/auth.types';
import { ROOM_SELECT } from '../hostels/room-select';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { PrismaService } from '../prisma/prisma.service';

type LiveSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { userId: string; role: string }>;
const channel = (hostelId: string) => `hostel:${hostelId}`;

/**
 * Live room availability. Clients connect with their access token and subscribe per hostel;
 * a subscription goes through the same HostelAccessService check as the REST API, so a student
 * can never receive updates about a hostel they couldn't query (e.g. the opposite gender's).
 */
@WebSocketGateway({ namespace: LIVE_NAMESPACE })
export class LiveGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server: Namespace<ClientToServerEvents, ServerToClientEvents>;
  private readonly log = new Logger(LiveGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly access: HostelAccessService,
  ) {}

  private async loadUser(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: AUTH_USER_SELECT });
    return user?.status === 'active' ? user : null;
  }

  /**
   * Authenticate in middleware, which runs before the connection is accepted. (Doing it in
   * handleConnection would race: the client could subscribe before auth finished.)
   * A bad or missing token surfaces on the client as `connect_error`.
   */
  afterInit(server: Namespace<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { userId: string; role: string }>) {
    server.use(async (socket: LiveSocket, next) => {
      try {
        const token = String(socket.handshake.auth?.token ?? '');
        const { sub } = await this.jwt.verifyAsync<AccessTokenPayload>(token);
        if (!(await this.loadUser(sub))) throw new Error('inactive');
        socket.data.userId = sub;
        socket.data.role = (await this.loadUser(sub))!.role;
        next();
      } catch {
        next(new Error('Unauthorized'));
      }
    });
  }

  /** Every socket joins a private channel for its user (and admins a shared one) for personal events. */
  async handleConnection(client: LiveSocket) {
    if (!client.data.userId) return;
    await client.join(`user:${client.data.userId}`);
    if (client.data.role === 'admin') await client.join('admins');
    if (client.data.role === 'warden') {
      const profile = await this.prisma.wardenProfile.findUnique({ where: { userId: client.data.userId } });
      for (const id of profile?.assignedHostelIds ?? []) await client.join(`staff:${id}`);
    }
  }

  @SubscribeMessage('hostel:subscribe')
  async subscribe(client: LiveSocket, hostelId: unknown): Promise<SubscribeAck> {
    if (typeof hostelId !== 'string' || !isUUID(hostelId)) return { ok: false, error: 'Invalid hostel id' };
    // Re-read the user so a suspension or rule change since connecting is respected.
    const user = client.data.userId ? await this.loadUser(client.data.userId) : null;
    if (!user) return { ok: false, error: 'Not signed in' };
    try {
      await this.access.assertCanAccess(user, hostelId);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Forbidden' };
    }
    await client.join(channel(hostelId));
    return { ok: true };
  }

  @SubscribeMessage('hostel:unsubscribe')
  async unsubscribe(client: LiveSocket, hostelId: unknown) {
    if (typeof hostelId === 'string') await client.leave(channel(hostelId));
  }

  /** Broadcast a room's current state. Call after the transaction commits. Never throws. */
  async roomChanged(hostelId: string, roomId: string) {
    try {
      const [room, free] = await Promise.all([
        this.prisma.room.findUnique({ where: { id: roomId }, select: ROOM_SELECT }),
        this.prisma.room.aggregate({
          where: { hostelId, status: { in: ['available', 'partial'] } },
          _sum: { capacity: true, currentOccupancy: true },
        }),
      ]);
      const event: RoomUpdatedEvent = {
        hostelId,
        roomId,
        room,
        bedsAvailable: (free._sum.capacity ?? 0) - (free._sum.currentOccupancy ?? 0),
      };
      this.server?.to(channel(hostelId)).emit('room:updated', event);
    } catch (e) {
      this.log.error(e);
    }
  }

  /** Tells the students involved, all admins, and the wardens of the hostels involved. */
  swapChanged(event: SwapUpdatedEvent, userIds: (string | null | undefined)[], hostelIds: (string | null | undefined)[] = []) {
    const rooms = [
      'admins',
      ...userIds.filter((id): id is string => !!id).map((id) => `user:${id}`),
      ...hostelIds.filter((id): id is string => !!id).map((id) => `staff:${id}`),
    ];
    this.server?.to(rooms).emit('swap:updated', event);
  }

  /** A private event for one user (e.g. their allocation changed in a batch run). */
  userEvent<E extends keyof ServerToClientEvents>(userId: string, event: E, ...args: Parameters<ServerToClientEvents[E]>) {
    this.server?.to(`user:${userId}`).emit(event, ...args);
  }

  /** An event for the wardens of one hostel (and all admins). */
  staffEvent<E extends keyof ServerToClientEvents>(hostelId: string, event: E, ...args: Parameters<ServerToClientEvents[E]>) {
    this.server?.to(['admins', `staff:${hostelId}`]).emit(event, ...args);
  }

  /** An event for everyone connected. */
  broadcast<E extends keyof ServerToClientEvents>(event: E, ...args: Parameters<ServerToClientEvents[E]>) {
    this.server?.emit(event, ...args);
  }

  windowChanged(window: AllocationWindowView) {
    this.server?.to(channel(window.hostelId)).emit('window:updated', { hostelId: window.hostelId, window });
  }
}
