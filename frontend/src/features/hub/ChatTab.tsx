import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Button, ErrorText } from '../../components/ui';
import type { Hub } from '../../pages/TripHubPage';
import { ReportButton } from './ReportButton';
import { useChat } from './useChat';

export function ChatTab({ hub, onChanged }: { hub: Hub; onChanged: () => void }) {
  const { t } = useTranslation();
  const tripId = hub.trip.id;
  const chat = useChat(tripId);
  const [text, setText] = useState('');
  const remove = useMutation({ mutationFn: (id: string) => api(`/trips/${tripId}/messages/${id}`, { method: 'DELETE' }) });
  const mute = useMutation({
    mutationFn: (v: { userId: string; muted: boolean }) => api(`/trips/${tripId}/mutes/${v.userId}`, { method: 'PUT', body: { muted: v.muted } }),
    onSuccess: onChanged,
  });
  const organizer = hub.role === 'organizer';
  const submit = () => { if (text.trim()) { chat.send(text.trim()); setText(''); } };

  return (
    <div className="space-y-4">
      {!chat.online && <p role="status" className="text-sm text-amber-800">{t('hub.reconnecting')}</p>}
      <ErrorText error={chat.error ?? remove.error ?? mute.error} />
      <div className="flex max-h-[28rem] flex-col-reverse overflow-y-auto rounded-lg border border-stone-200 bg-white p-4">
        <ul className="space-y-3">
          {chat.hasOlder && <li><button className="text-sm text-teal-700 underline" onClick={() => void chat.loadOlder()}>{t('hub.older')}</button></li>}
          {chat.messages.length === 0 && chat.pending.length === 0 && <li className="text-stone-600">{t('hub.noMessages')}</li>}
          {chat.messages.map((m) => {
            const mine = m.senderId === hub.me;
            return (
              <li key={m.id}>
                <p className="text-xs text-stone-500">{mine ? t('hub.you') : m.senderName}, {new Date(m.createdAt).toLocaleString()}</p>
                {m.removed ? <p className="italic text-stone-500">{t('hub.removed')}</p> : (
                  <>
                    <p className="whitespace-pre-line break-words">{m.body}</p>
                    <div className="flex gap-3 text-xs">
                      {(mine || organizer) && <button className="text-stone-600 underline" onClick={() => remove.mutate(m.id)}>{t('hub.remove')}</button>}
                      {!mine && <ReportButton targetType="message" targetId={m.id} />}
                    </div>
                  </>
                )}
              </li>
            );
          })}
          {chat.pending.map((p) => (
            <li key={p.clientId} className="text-stone-500">
              <p className="whitespace-pre-line break-words">{p.body}</p>
              {p.error
                ? <p className="text-xs text-red-700">{p.error} <button className="underline" onClick={() => { setText(p.body); chat.discard(p.clientId); }}>{t('common.edit')}</button></p>
                : <p className="text-xs">{t('hub.sending')}</p>}
            </li>
          ))}
        </ul>
      </div>
      {hub.chatOpen ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input aria-label={t('hub.messageLabel')} placeholder={t('hub.messageLabel')} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 rounded border border-stone-300 px-3 py-2" />
          <Button type="submit" disabled={!text.trim()}>{t('hub.send')}</Button>
        </form>
      ) : <p className="text-sm text-stone-600">{t('hub.chatClosed')}</p>}
      <section>
        <h2 className="mb-1 font-semibold">{t('hub.members')}</h2>
        <ul className="space-y-1 text-sm">
          {hub.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3">
              <span>{m.name}{m.role === 'organizer' ? ` (${t('hub.organizer')})` : ''}</span>
              {organizer && m.userId !== hub.me && (
                <button className="text-teal-700 underline" onClick={() => mute.mutate({ userId: m.userId, muted: !m.muted })}>{m.muted ? t('hub.unmute') : t('hub.mute')}</button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
