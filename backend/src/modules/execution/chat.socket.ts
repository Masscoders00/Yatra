import http, { type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestHandler } from 'express';
import type { Session, SessionData, Store } from 'express-session';
import { WebSocketServer, type WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { AppError } from '../../shared/errors.js';
import { listMembers, requireMember } from './access.js';
import type { ChatService } from './chat.service.js';

const PATH = /^\/api\/v1\/ws\/trips\/([0-9a-f-]{36})\/chat$/i;
const HEARTBEAT_MS = 30_000;
const incoming = z.object({ type: z.literal('send'), clientId: z.uuid(), body: z.string().trim().min(1).max(2000) });

type SessionRequest = IncomingMessage & { session?: Session & Partial<SessionData>; sessionID?: string; sessionStore?: Store };
interface Client { ws: WebSocket; userId: string; tripId: string; alive: boolean; sessionValid: () => Promise<boolean> }

/** Two-way trip chat. Uses the same session cookie as the REST API. */
export function attachChatSocket(deps: { server: Server; db: Db; chat: ChatService; session: RequestHandler; origins: string[] }) {
  const { server, db, chat, session, origins } = deps;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const clients = new Set<Client>();

  const reject = (socket: Duplex, status: number) => {
    socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\n\r\n`);
  };
  const isActive = async (userId: string) => {
    const [u] = await db.select({ status: schema.users.status }).from(schema.users).where(eq(schema.users.id, userId));
    return u?.status === 'active';
  };
  const send = (ws: WebSocket, data: unknown) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data)); };

  async function onUpgrade(req: SessionRequest, socket: Duplex, head: Buffer) {
    const tripId = PATH.exec((req.url ?? '').split('?')[0]!)?.[1];
    if (!tripId) return reject(socket, 404);
    // Browsers don't apply CORS to WebSockets, so the origin is checked here (prevents cross-site hijacking).
    if (!req.headers.origin || !origins.includes(req.headers.origin)) return reject(socket, 403);
    await new Promise<void>((resolve, fail) => {
      void session(req as never, new http.ServerResponse(req) as never, (e?: unknown) => (e ? fail(e as Error) : resolve()));
    });
    const userId = req.session?.userId;
    if (!userId || !(await isActive(userId))) return reject(socket, 401);
    try { await requireMember(db, tripId, userId); } catch (e) { return reject(socket, e instanceof AppError ? e.status : 500); }

    const { sessionStore, sessionID } = req;
    const sessionValid = () => new Promise<boolean>((resolve) => {
      sessionStore!.get(sessionID!, (err, s) => resolve(!err && s?.userId === userId));
    });
    wss.handleUpgrade(req, socket, head, (ws) => {
      const c: Client = { ws, userId, tripId, alive: true, sessionValid };
      clients.add(c);
      ws.on('pong', () => { c.alive = true; });
      ws.on('close', () => clients.delete(c));
      ws.on('error', () => ws.terminate());
      ws.on('message', (raw) => void onMessage(c, String(raw)));
      send(ws, { type: 'ready' });
    });
  }

  async function onMessage(c: Client, raw: string) {
    let clientId: string | undefined;
    try {
      const msg = incoming.parse(JSON.parse(raw));
      clientId = msg.clientId;
      if (!(await isActive(c.userId)) || !(await c.sessionValid())) { c.ws.close(4401, 'signed out'); return; }
      // The ack is sent only after the message is stored.
      send(c.ws, { type: 'ack', message: await chat.send(c.tripId, c.userId, msg.clientId, msg.body) });
    } catch (e) {
      const known = e instanceof AppError;
      send(c.ws, { type: 'error', clientId, code: known ? e.code : 'invalid', message: known ? e.message : 'Message could not be sent' });
    }
  }

  const off = chat.onEvent((e) => void (async () => {
    const room = [...clients].filter((c) => c.tripId === e.tripId);
    if (!room.length) return;
    // Someone who gave up their seat must stop receiving messages immediately.
    const members = new Set((await listMembers(db, e.tripId)).map((m) => m.userId));
    for (const c of room) members.has(c.userId) ? send(c.ws, e) : c.ws.close(4403, 'not a member');
  })().catch(() => undefined));

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      c.ws.ping();
      void (async () => {
        if (!(await c.sessionValid()) || !(await isActive(c.userId))) c.ws.close(4401, 'signed out');
      })().catch(() => undefined);
    }
  }, HEARTBEAT_MS);

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    onUpgrade(req, socket, head).catch(() => reject(socket, 500));
  });

  return { close: () => { clearInterval(heartbeat); off(); for (const c of clients) c.ws.close(1001, 'server restarting'); wss.close(); } };
}
