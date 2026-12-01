'use client';

import { MAX_STUDY_YEAR, STREAMS, type EligibilityRuleView, type Gender } from '@haas/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Alert, Button, Field, Select, Spinner } from '../ui';
import { askConfirm } from '@/components/dialog';

const describe = (r: EligibilityRuleView) =>
  [r.stream, r.year && `Year ${r.year}`, r.batch && `Batch ${r.batch}`].filter(Boolean).join(' · ') || 'Everyone';

export function RulesPanel({ hostelId, gender }: { hostelId: string; gender: Gender }) {
  const [rules, setRules] = useState<EligibilityRuleView[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const who = gender === 'male' ? 'male' : 'female';

  const load = useCallback(() => api<EligibilityRuleView[]>(`/manage/hostels/${hostelId}/rules`).then(setRules), [hostelId]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const body = { stream: f.get('stream') || undefined, year: f.get('year') ? Number(f.get('year')) : undefined, batch: f.get('batch') || undefined };
    await run(() => api(`/manage/hostels/${hostelId}/rules`, { method: 'POST', body }));
    form.reset();
  }

  if (!rules) return error ? <Alert>{error}</Alert> : <Spinner />;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <section>
        <Alert tone="info">
          {rules.length === 0
            ? `No rules: every ${who} student can see and choose rooms in this hostel.`
            : `Only ${who} students matching at least one rule below can see this hostel. Changes apply immediately to new selections; existing allocations are not affected.`}
        </Alert>
        {error && (
          <div className="mt-4">
            <Alert>{error}</Alert>
          </div>
        )}
        <ul className="mt-4 divide-y divide-line surface-card">
          {rules.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <p className="font-semibold">{describe(r)}</p>
                <p className="text-xs text-ink-soft">Added by {r.createdBy.name}</p>
              </div>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={async () => (await askConfirm({ title: 'Remove this rule?', message: describe(r), confirmLabel: 'Remove', tone: 'danger' })) && run(() => api(`/manage/hostels/${hostelId}/rules/${r.id}`, { method: 'DELETE' }))}
              >
                Remove
              </Button>
            </li>
          ))}
          {rules.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-soft">No rules yet.</li>}
        </ul>
      </section>

      <form onSubmit={add} className="space-y-4 surface-card p-5 sm:p-6">
        <h3 className="text-base font-bold sm:text-lg">Add a rule</h3>
        <p className="text-xs text-ink-soft">Leave a field empty to match any value.</p>
        <Select label="Programme" name="stream" defaultValue="">
          <option value="">Any programme</option>
          {STREAMS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
        <Select label="Year" name="year" defaultValue="">
          <option value="">Any year</option>
          {Array.from({ length: MAX_STUDY_YEAR }, (_, i) => (
            <option key={i} value={i + 1}>
              Year {i + 1}
            </option>
          ))}
        </Select>
        <Field label="Batch" name="batch" placeholder="Any batch (e.g. 2024-2028)" pattern="20\d{2}-20\d{2}" />
        <Button type="submit" disabled={busy} className="w-full">
          Add rule
        </Button>
      </form>
    </div>
  );
}
