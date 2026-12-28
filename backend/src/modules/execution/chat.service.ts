import { EventEmitter } from 'node:events';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { AppError, notFound } from '../../shared/errors.js';
import { listMembers, requireMember } from './access.js';
import { chatWritable, createLimiter } from './rules.js';

const { chatMessages, chatMutes } = schema;
type Row = typeof chatMessages.$inferSelect;

export interface ChatMessage {
  id: string; clientId: string; senderId: string; senderName: string; body: string; removed: boolean; createdAt: Date;
}
export type ChatEvent = { type: 'message'; tripId: string; message: ChatMessage } | { type: 'removed'; tripId: string; messageId: string };

export function createChatService(db: Db) {
  // In-process fan-out. With several API instances this needs Postgres LISTEN/NOTIFY or Redis.
  const events = new EventEmitter();
  const allow = createLimiter(10, 10_000);

  const view = (m: Row, names: Map<string, string>): ChatMessage => ({
    id: m.id, clientId: m.clientId, senderId: m.senderId, senderName: names.get(m.senderId) ?? '—',
    body: m.removedAt ? '' : m.body, removed: m.removedAt !== null, createdAt: m.createdAt,
  });
  const nameMap = async (tripId: string) => new Map((await listMembers(db, tripId)).map((m) => [m.userId, m.name]));

  return {
    onEvent: (fn: (e: ChatEvent) => void) => { events.on('event', fn); return () => { events.off('event', fn); }; },

    /** Newest page first in the query, returned oldest-first for display. */
    async history(tripId: string, userId: string, before?: Date, limit = 50) {
      await requireMember(db, tripId, userId);
      const rows = await db.select().from(chatMessages)
        .where(and(eq(chatMessages.tripId, tripId), before ? lt(chatMessages.createdAt, before) : undefined))
        .orderBy(desc(chatMessages.createdAt)).limit(limit);
      const names = await nameMap(tripId);
      return rows.reverse().map((m) => view(m, names));
    },

    /** Persists first, then broadcasts. Membership is re-checked on every message. */
    async send(tripId: string, userId: string, clientId: string, body: string): Promise<ChatMessage> {
      const { trip } = await requireMember(db, tripId, userId);
      if (!chatWritable(trip.status)) throw new AppError(409, 'chat_closed', 'This chat is closed');
      const [muted] = await db.select().from(chatMutes).where(and(eq(chatMutes.tripId, tripId), eq(chatMutes.userId, userId)));
      if (muted) throw new AppError(403, 'muted', 'The organizer has muted you in this chat');
      if (!allow(userId)) throw new AppError(429, 'rate_limited', 'You are sending messages too quickly');
      const [row] = await db.insert(chatMessages).values({ tripId, senderId: userId, clientId, body }).onConflictDoNothing().returning();
      const names = await nameMap(tripId);
      if (!row) {
        const [existing] = await db.select().from(chatMessages)
          .where(and(eq(chatMessages.tripId, tripId), eq(chatMessages.senderId, userId), eq(chatMessages.clientId, clientId)));
        return view(existing!, names);
      }
      const message = view(row, names);
      events.emit('event', { type: 'message', tripId, message } satisfies ChatEvent);
      return message;
    },

    /** Senders can remove their own messages; the organizer can remove any in their trip. */
    async remove(tripId: string, userId: string, messageId: string): Promise<void> {
      const { role } = await requireMember(db, tripId, userId);
      const [m] = await db.select().from(chatMessages).where(and(eq(chatMessages.id, messageId), eq(chatMessages.tripId, tripId)));
      if (!m || (role !== 'organizer' && m.senderId !== userId)) throw notFound('Message not found');
      await this.markRemoved(messageId, userId);
    },

    async markRemoved(messageId: string, by: string): Promise<void> {
      const [m] = await db.update(chatMessages).set({ removedAt: new Date(), removedBy: by }).where(eq(chatMessages.id, messageId)).returning();
      if (m) events.emit('event', { type: 'removed', tripId: m.tripId, messageId } satisfies ChatEvent);
    },
  };
}
export type ChatService = ReturnType<typeof createChatService>;
