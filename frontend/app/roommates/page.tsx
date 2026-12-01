'use client';

import {
  LANGUAGES,
  LIFESTYLE_QUESTIONS,
  MAX_DEALBREAKERS,
  MAX_GROUP_SIZE,
  type LifestyleAnswers,
  type LifestyleProfileView,
  type LifestyleQuestionId,
  type RoommatePerson,
  type RoommatesOverview,
  type RoommateSuggestion,
} from '@haas/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { askConfirm } from '@/components/dialog';
import { AppShell, CARD, EmptyState, Page, PageHeader, Section, Tabs } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { MatchRing } from '@/components/roommates/match';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useUserLive } from '@/lib/live';

type Tab = 'prefs' | 'find';
const TABS = [
  { id: 'prefs', label: 'My preferences' },
  { id: 'find', label: 'Find a roommate' },
] as const;

const EMOJI: Record<LifestyleQuestionId, string> = { sleep: '😴', wake: '⏰', lights: '💡', noise: '🔇', study: '📚', tidy: '🧹', guests: '👥', temperature: '❄️', food: '🍜', social: '💬' };

function Preferences({ onSaved }: { onSaved: () => void }) {
  const [answers, setAnswers] = useState<LifestyleAnswers>({});
  const [must, setMust] = useState<LifestyleQuestionId[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [discoverable, setDiscoverable] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [exists, setExists] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    api<{ profile: LifestyleProfileView | null }>('/lifestyle/me').then(({ profile }) => {
      if (profile) {
        setAnswers(profile.answers);
        setMust(profile.dealbreakers);
        setLanguages(profile.languages);
        setDiscoverable(profile.discoverable);
        setExists(true);
      }
      setLoaded(true);
    });
  }, []);

  const answered = Object.keys(answers).length;
  const toggleMust = (id: LifestyleQuestionId) =>
    setMust((m) => (m.includes(id) ? m.filter((x) => x !== id) : m.length >= MAX_DEALBREAKERS ? m : [...m, id]));

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api('/lifestyle/me', { method: 'PUT', body: { answers, dealbreakers: must.filter((m) => m in answers), languages, discoverable } });
      setExists(true);
      setMsg({ tone: 'info', text: 'Saved. Room maps and roommate suggestions now use your preferences.' });
      onSaved();
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'Could not save' });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await askConfirm({ title: 'Delete your preferences?', message: 'You’ll stop seeing match scores and won’t appear in suggestions.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    await api('/lifestyle/me', { method: 'DELETE' });
    setAnswers({});
    setMust([]);
    setLanguages([]);
    setExists(false);
    setMsg({ tone: 'info', text: 'Your preferences were deleted.' });
    onSaved();
  }

  if (!loaded) return <Spinner />;
  return (
    <div className="mt-8">
      <div className={`${CARD} mb-6 flex flex-wrap items-center gap-4 p-5 sm:p-6`}>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {answered} of {LIFESTYLE_QUESTIONS.length} answered
          </p>
          <p className="mt-0.5 text-sm text-ink-soft">
            Only you see your answers. Others see a match score, like “87% match: same bedtime”. Tap <strong className="text-ink">Must-have</strong> on up to {MAX_DEALBREAKERS} answers you can’t live without.
          </p>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-ink/[0.06] sm:w-48">
          <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${(answered / LIFESTYLE_QUESTIONS.length) * 100}%` }} />
        </div>
      </div>

      {msg && (
        <div className="mb-6">
          <Alert tone={msg.tone}>{msg.text}</Alert>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {LIFESTYLE_QUESTIONS.map((q) => {
          const isMust = must.includes(q.id);
          return (
            <fieldset key={q.id} className={`${CARD} p-5 transition-shadow ${isMust ? 'ring-2 ring-primary/40' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <legend className="text-[15px] font-semibold">
                  <span className="mr-2" aria-hidden>
                    {EMOJI[q.id]}
                  </span>
                  {q.label}
                </legend>
                <button
                  type="button"
                  onClick={() => toggleMust(q.id)}
                  disabled={!answers[q.id] || (!isMust && must.length >= MAX_DEALBREAKERS)}
                  aria-pressed={isMust}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${isMust ? 'bg-primary text-white' : 'bg-ink/[0.05] text-ink-soft hover:text-ink'}`}
                  title={isMust ? 'A different answer rules a roommate out' : 'Make this a must-have'}
                >
                  {isMust ? '★ Must-have' : '☆ Must-have'}
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={q.label}>
                {q.options.map((o) => {
                  const on = answers[q.id] === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => {
                        setAnswers((a) => (on ? Object.fromEntries(Object.entries(a).filter(([k]) => k !== q.id)) : { ...a, [q.id]: o.id }));
                        if (on) setMust((m) => m.filter((x) => x !== q.id));
                      }}
                      className={`rounded-full px-3.5 py-2 text-sm font-medium transition duration-200 active:scale-[0.98] ${on ? 'bg-ink text-white' : 'bg-ink/[0.05] text-ink hover:bg-ink/[0.09]'}`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>

      <Section title="Languages you speak" hint="Optional. Sharing one gives a small boost.">
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((l) => {
            const on = languages.includes(l);
            return (
              <button
                key={l}
                type="button"
                aria-pressed={on}
                onClick={() => setLanguages((x) => (on ? x.filter((y) => y !== l) : [...x, l]))}
                className={`rounded-full px-3.5 py-2 text-sm font-medium transition ${on ? 'bg-ink text-white' : 'bg-ink/[0.05] text-ink hover:bg-ink/[0.09]'}`}
              >
                {l}
              </button>
            );
          })}
        </div>
      </Section>

      <label className={`${CARD} mt-8 flex cursor-pointer items-start gap-3 p-5`}>
        <input type="checkbox" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} className="mt-1 size-4 accent-primary" />
        <span>
          <span className="font-semibold">Show me in other students’ suggestions</span>
          <span className="block text-sm text-ink-soft">Students looking for a roommate can see your name, year, programme and match score, never your answers.</span>
        </span>
      </label>

      <div className="mt-8 flex flex-wrap gap-3">
        <Button onClick={save} disabled={busy || answered === 0}>
          {busy ? 'Saving…' : exists ? 'Save changes' : 'Save preferences'}
        </Button>
        {exists && (
          <Button variant="danger" onClick={remove} disabled={busy}>
            Delete my preferences
          </Button>
        )}
      </div>
    </div>
  );
}

function PersonRow({ p, actions, extra }: { p: RoommatePerson; actions?: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5">
      <MatchRing score={p.score} notAMatch={p.notAMatch} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{p.name}</p>
        <p className="text-sm text-ink-soft">{[p.year && `Year ${p.year}`, p.stream].filter(Boolean).join(' · ')}</p>
        {p.reasons.length > 0 && (
          <p className="mt-1.5 flex flex-wrap gap-1.5">
            {p.reasons.map((r) => (
              <span key={r} className={`rounded-full px-2 py-0.5 text-xs ${r.startsWith('Different') ? 'bg-bmu-amber/12 text-bmu-bark' : 'bg-success/10 text-success'}`}>
                {r}
              </span>
            ))}
          </p>
        )}
        {extra}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}

function FindRoommate({ version }: { version: number }) {
  const [overview, setOverview] = useState<RoommatesOverview | null>(null);
  const [suggestions, setSuggestions] = useState<RoommateSuggestion[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [o, s] = await Promise.all([api<RoommatesOverview>('/roommates'), api<{ suggestions: RoommateSuggestion[] }>('/roommates/suggestions')]);
    setOverview(o);
    setSuggestions(s.suggestions);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load, version]);
  useUserLive(true, () => load().catch(() => undefined)); // requests show up without a reload

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  }

  if (!overview || !suggestions) return error ? <Alert>{error}</Alert> : <Spinner />;
  if (!overview.hasProfile) {
    return (
      <div className="mt-8">
        <EmptyState>Fill in “My preferences” first: suggestions are ranked by how well your answers match.</EmptyState>
      </div>
    );
  }

  const groupSize = (overview.group?.members.length ?? 0) + 1;
  return (
    <div className="mt-8">
      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}
      {overview.hasRoom && (
        <div className="mb-6">
          <Alert tone="info">You already have a room, so roommate requests are switched off. Your preferences still help match whoever moves in with you.</Alert>
        </div>
      )}

      {overview.group && (
        <Section
          title={`Your roommate group · ${groupSize} of ${MAX_GROUP_SIZE}`}
          hint="When room selection opens, any of you can book a room for the whole group from the room map."
          actions={
            <Button
              variant="danger"
              size="sm"
              disabled={!!busy}
              onClick={async () => (await askConfirm({ title: 'Leave your roommate group?', confirmLabel: 'Leave', tone: 'danger' })) && act('leave', () => api('/roommates/leave', { method: 'POST' }))}
            >
              Leave group
            </Button>
          }
        >
          <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
            {overview.group.members.map((m) => (
              <PersonRow key={m.userId} p={m} />
            ))}
          </ul>
        </Section>
      )}

      {overview.incoming.length > 0 && (
        <Section title="Requests for you">
          <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
            {overview.incoming.map((r) => (
              <PersonRow
                key={r.id}
                p={r.person}
                actions={
                  <>
                    <Button size="sm" disabled={!!busy} onClick={() => act(r.id, () => api(`/roommates/requests/${r.id}/accept`, { method: 'POST' }))}>
                      Accept
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act(r.id, () => api(`/roommates/requests/${r.id}/decline`, { method: 'POST' }))}>
                      Decline
                    </Button>
                  </>
                }
              />
            ))}
          </ul>
        </Section>
      )}

      {overview.outgoing.length > 0 && (
        <Section title="Requests you sent">
          <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
            {overview.outgoing.map((r) => (
              <PersonRow
                key={r.id}
                p={r.person}
                actions={
                  <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => act(r.id, () => api(`/roommates/requests/${r.id}/cancel`, { method: 'POST' }))}>
                    Cancel request
                  </Button>
                }
              />
            ))}
          </ul>
        </Section>
      )}

      <Section title="Best matches for you" hint="Students of your hostels who are looking for a roommate, best match first. Must-haves on either side are respected.">
        {suggestions.length === 0 ? (
          <EmptyState>No suggestions right now. As more students fill in their preferences, they’ll appear here.</EmptyState>
        ) : (
          <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
            {suggestions.map((s) => (
              <PersonRow
                key={s.userId}
                p={s}
                extra={s.groupSize > 1 && <p className="mt-1 text-xs text-ink-soft">Already in a group of {s.groupSize}: you’d join them.</p>}
                actions={
                  s.requestDirection === 'outgoing' ? (
                    <span className="rounded-full bg-ink/[0.05] px-3 py-1.5 text-xs font-medium text-ink-soft">Request sent</span>
                  ) : s.requestDirection === 'incoming' ? (
                    <Button size="sm" disabled={!!busy} onClick={() => act(s.userId, () => api(`/roommates/requests/${s.requestId}/accept`, { method: 'POST' }))}>
                      Accept their request
                    </Button>
                  ) : (
                    <Button size="sm" disabled={!!busy || overview.hasRoom} onClick={() => act(s.userId, () => api('/roommates/requests', { method: 'POST', body: { toId: s.userId } }))}>
                      {busy === s.userId ? 'Sending…' : 'Send request'}
                    </Button>
                  )
                }
              />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function Roommates() {
  const [tab, setTab] = useState<Tab>('find');
  const [version, setVersion] = useState(0);
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);

  useEffect(() => {
    api<{ profile: LifestyleProfileView | null }>('/lifestyle/me').then((r) => {
      setHasProfile(!!r.profile);
      if (!r.profile) setTab('prefs');
    });
  }, [version]);

  return (
    <Page>
      <PageHeader
        title="Roommates"
        subtitle="Tell us how you live, then find people you’ll get on with. Your match score also shows on every room in the room map."
        actions={
          hasProfile && (
            <Link href="/dashboard" className="text-sm font-medium text-primary hover:underline">
              See matches on the room map →
            </Link>
          )
        }
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'prefs' ? (
        <Preferences
          onSaved={() => {
            setVersion((v) => v + 1);
          }}
        />
      ) : (
        <FindRoommate version={version} />
      )}
    </Page>
  );
}

export default function RoommatesPage() {
  return (
    <AppShell>
      <RequireAuth roles={['student']}>
        <Roommates />
      </RequireAuth>
    </AppShell>
  );
}
