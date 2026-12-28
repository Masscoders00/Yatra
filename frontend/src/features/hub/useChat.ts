import { useCallback, useEffect, useRef, useState } from 'react';
import { api, wsUrl } from '../../lib/api';

export interface ChatMessage {
  id: string; clientId: string; senderId: string; senderName: string; body: string; removed: boolean; createdAt: string;
}
export interface Pending { clientId: string; body: string; error?: string }

const merge = (old: ChatMessage[], add: ChatMessage[]) => {
  const byId = new Map([...old, ...add].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
};

/** History over REST, live messages over a WebSocket that reconnects and refills anything missed. */
export function useChat(tripId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [online, setOnline] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const ws = useRef<WebSocket | null>(null);
  const unsent = useRef<Pending[]>([]);
  unsent.current = pending;

  useEffect(() => {
    let stopped = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const socket = new WebSocket(wsUrl(`/ws/trips/${tripId}/chat`));
      ws.current = socket;
      socket.onmessage = (ev) => {
        const e = JSON.parse(String(ev.data)) as
          | { type: 'ready' } | { type: 'message'; message: ChatMessage } | { type: 'ack'; message: ChatMessage }
          | { type: 'removed'; messageId: string } | { type: 'error'; clientId?: string; message: string };
        if (e.type === 'ready') {
          retry = 0;
          setOnline(true);
          api<{ messages: ChatMessage[] }>(`/trips/${tripId}/messages`)
            .then((r) => { setMessages((m) => merge(m, r.messages)); setHasOlder((h) => h || r.messages.length === 50); setError(null); })
            .catch(setError);
          // Safe to resend: the server ignores a clientId it has already stored.
          for (const p of unsent.current) if (!p.error) socket.send(JSON.stringify({ type: 'send', clientId: p.clientId, body: p.body }));
        } else if (e.type === 'message' || e.type === 'ack') {
          setMessages((m) => merge(m, [e.message]));
          setPending((p) => p.filter((x) => x.clientId !== e.message.clientId));
        } else if (e.type === 'removed') {
          setMessages((m) => m.map((x) => (x.id === e.messageId ? { ...x, removed: true, body: '' } : x)));
        } else if (e.clientId) {
          setPending((p) => p.map((x) => (x.clientId === e.clientId ? { ...x, error: e.message } : x)));
        }
      };
      socket.onclose = (ev) => {
        setOnline(false);
        // 4401 signed out, 4403 no longer a member: reconnecting would not help.
        if (stopped || ev.code === 4401 || ev.code === 4403) return;
        timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++));
      };
    };
    // Deferred so React StrictMode's mount/unmount/mount opens a single socket.
    timer = setTimeout(connect, 0);
    return () => { stopped = true; clearTimeout(timer); ws.current?.close(); };
  }, [tripId]);

  const send = useCallback((body: string) => {
    const p = { clientId: crypto.randomUUID(), body };
    setPending((x) => [...x, p]);
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'send', ...p }));
  }, []);
  const discard = (clientId: string) => setPending((p) => p.filter((x) => x.clientId !== clientId));
  const loadOlder = async () => {
    const first = messages[0];
    if (!first) return;
    try {
      const r = await api<{ messages: ChatMessage[] }>(`/trips/${tripId}/messages?before=${encodeURIComponent(first.createdAt)}`);
      setMessages((m) => merge(m, r.messages));
      setHasOlder(r.messages.length === 50);
    } catch (e) { setError(e); }
  };
  return { messages, pending, online, hasOlder, error, send, discard, loadOlder };
}
