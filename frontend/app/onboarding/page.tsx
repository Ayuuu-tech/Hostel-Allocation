'use client';

import { CATEGORIES, MAX_STUDY_YEAR, STREAMS, type RegistrationState, type SessionUser } from '@haas/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { RequireAuth } from '@/components/require-auth';
import { Stepper } from '@/components/stepper';
import { Alert, Button, Field, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

const thisYear = new Date().getFullYear();

function AcademicStep({ initial, onSaved }: { initial: RegistrationState['profile']; onSaved: (s: RegistrationState) => void }) {
  const [gender, setGender] = useState(initial?.gender ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      onSaved(
        await api<RegistrationState>('/registration/academic', {
          method: 'PUT',
          body: {
            gender,
            rollNo: f.get('rollNo'),
            batch: f.get('batch'),
            year: Number(f.get('year')),
            stream: f.get('stream'),
            ...(f.get('category') && { category: f.get('category') }),
          },
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save details');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {error && <Alert>{error}</Alert>}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Gender</legend>
        <div className="grid grid-cols-2 gap-3">
          {(['male', 'female'] as const).map((g) => (
            <label
              key={g}
              className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-4 py-3 text-[15px] transition ${
                gender === g ? 'border-primary bg-primary/[0.06] font-semibold ring-4 ring-primary/10' : 'border-line bg-surface hover:border-ink/20'
              }`}
            >
              <input type="radio" name="gender" value={g} checked={gender === g} onChange={() => setGender(g)} required className="accent-primary" />
              {g === 'male' ? 'Male' : 'Female'}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-ink-soft">
          Hostels are gender-segregated. This decides which hostels you can see and can&apos;t be changed after you submit.
        </p>
      </fieldset>
      <Field label="Roll number" name="rollNo" required defaultValue={initial?.rollNo} placeholder="BMU24CSE001" autoCapitalize="characters" />
      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Batch"
          name="batch"
          required
          defaultValue={initial?.batch}
          placeholder={`${thisYear}-${thisYear + 4}`}
          pattern="20\d{2}-20\d{2}"
          title="Start and end year, e.g. 2024-2028"
        />
        <Select label="Current year" name="year" required defaultValue={initial?.year ?? ''}>
          <option value="" disabled>
            Select
          </option>
          {Array.from({ length: MAX_STUDY_YEAR }, (_, i) => (
            <option key={i} value={i + 1}>
              Year {i + 1}
            </option>
          ))}
        </Select>
      </div>
      <Select label="Programme" name="stream" required defaultValue={initial?.stream ?? ''}>
        <option value="" disabled>
          Select your programme
        </option>
        {STREAMS.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </Select>
      <Select label="Category (optional)" name="category" defaultValue={initial?.category ?? ''}>
        <option value="">Prefer not to say</option>
        {CATEGORIES.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </Select>
      <Button type="submit" disabled={busy || !gender} className="w-full">
        {busy ? 'Saving…' : 'Continue'}
      </Button>
    </form>
  );
}

const UNDERTAKING = [
  'Ragging in any form is a criminal offence and is strictly prohibited on campus, in hostels and in transport.',
  'I will not take part in, abet or stay silent about ragging, whether physical, verbal, psychological or online.',
  'I understand that if I am found guilty I may be expelled from the hostel and the university, and face legal action under the UGC Regulations on Curbing the Menace of Ragging in Higher Educational Institutions, 2009.',
  'I will report any incident to my warden, the anti-ragging committee, or the national helpline (1800-180-5522, antiragging.in).',
];

function ConsentStep({ onBack, onDone }: { onBack: () => void; onDone: (u: SessionUser) => void }) {
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ user: SessionUser }>('/registration/consent', { method: 'POST', body: { accepted: true } });
      onDone(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record consent');
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {error && <Alert>{error}</Alert>}
      <div className="rounded-xl border border-bmu-flame/20 bg-bmu-flame/5 p-5">
        <h2 className="font-bold text-danger">Anti-ragging undertaking</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-ink">
          {UNDERTAKING.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
        <span>I have read and agree to this undertaking. I understand my acceptance is recorded with the date and time.</span>
      </label>
      <div className="flex gap-3">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button onClick={submit} disabled={!checked || busy} className="flex-1">
          {busy ? 'Submitting…' : 'Accept and finish'}
        </Button>
      </div>
    </div>
  );
}

function Onboarding() {
  const { setUser } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<RegistrationState | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<RegistrationState>('/registration')
      .then((s) => (s.step === 'complete' ? router.replace('/dashboard') : setState(s)))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load registration'));
  }, [router]);

  if (error) return <Alert>{error}</Alert>;
  if (!state) return <Spinner />;

  const step = editing || state.step === 'academic' ? 1 : 2;
  return (
    <>
      <Stepper current={step} />
      {step === 1 ? (
        <AcademicStep
          initial={state.profile}
          onSaved={(s) => {
            setState(s);
            setEditing(false);
          }}
        />
      ) : (
        <ConsentStep
          onBack={() => setEditing(true)}
          onDone={(u) => {
            setUser(u);
            router.push('/dashboard');
          }}
        />
      )}
    </>
  );
}

export default function OnboardingPage() {
  return (
    <AuthShell title="Complete your registration" subtitle="Two quick steps before you can choose a room.">
      <RequireAuth roles={['student']}>
        <Onboarding />
      </RequireAuth>
    </AuthShell>
  );
}
