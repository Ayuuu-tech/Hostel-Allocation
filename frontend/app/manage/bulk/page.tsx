'use client';

import { BULK_COLUMNS, BULK_MAX_ROWS, type BulkBatchView, type BulkResult, type BulkRowResult, type BulkUndoResult } from '@haas/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { askConfirm } from '@/components/dialog';
import { AppShell, CARD, Chips, EmptyState, Page, PageHeader, Section } from '@/components/layout';
import { RequireAuth } from '@/components/require-auth';
import { MatchBadge } from '@/components/roommates/match';
import { Alert, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

const TEMPLATE = [
  BULK_COLUMNS.join(','),
  'aarav.mehta@bmu.edu.in,,Aarav Mehta,,,,,,,',
  'kabir.rao@bmu.edu.in,,Kabir Rao,BSH,,friends,,,,',
  ',BMU24CSE017,Ishaan Verma,BSH,,friends,,,,',
  'rohan.das@bmu.edu.in,,Rohan Das,RTH,204,,,,,',
  'neha.new@bmu.edu.in,BMU24ECE042,Neha Sharma,GARGI,,,female,1,B.Tech ECE,2025-2029',
].join('\n');

/** Starts a browser download of `text` as a file. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function resultsCsv(rows: BulkRowResult[]) {
  const head = ['line', 'email', 'roll_no', 'name', 'group', 'result', 'hostel', 'room', 'message'];
  const body = rows.map((r) =>
    [r.line, r.email, r.rollNo, r.name, r.group, r.outcome === 'allocated' ? 'allocated' : 'not allocated', r.hostel?.name, r.roomNumber, r.error?.message ?? r.warning ?? ''].map(csvCell).join(','),
  );
  return [head.join(','), ...body].join('\n');
}

function Icon({ d, className = 'size-5' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d.split(' M').map((p, i) => (
        <path key={i} d={i ? `M${p}` : p} />
      ))}
    </svg>
  );
}
const ICON = {
  download: 'M12 3v12 M7 10l5 5 5-5 M5 21h14',
  upload: 'M12 21V9 M7 14l5-5 5 5 M5 3h14',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6',
};

/** One row of the preview/result: who, and where they go or why they can't. */
function RowResult({ r }: { r: BulkRowResult }) {
  return (
    <>
      <div className="min-w-0">
        <p className="truncate font-medium">{r.name ?? r.email ?? r.rollNo ?? '—'}</p>
        <p className="truncate text-xs text-ink-soft">{[r.email, r.rollNo].filter(Boolean).join(' · ') || 'no email or roll number'}</p>
        {(r.group || r.newAccount) && (
          <span className="mt-1 flex flex-wrap gap-1.5">
            {r.newAccount && <span className="rounded-full bg-bmu-blue/10 px-2 py-0.5 text-[11px] font-medium text-bmu-blue">new account</span>}
            {r.group && <span className="rounded-full bg-bmu-plum/10 px-2 py-0.5 text-[11px] font-medium text-bmu-plum">group {r.group}</span>}
          </span>
        )}
      </div>
      <div className="min-w-0">
        {r.outcome === 'allocated' ? (
          <>
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                {r.hostel?.code} · Room {r.roomNumber}
              </span>
              {r.match && <MatchBadge score={r.match.score} notAMatch={r.match.notAMatch} />}
            </span>
            {r.warning && <p className="mt-1 text-xs text-bmu-bark">⚠ {r.warning}</p>}
          </>
        ) : (
          <p className="text-sm text-danger">{r.error?.message}</p>
        )}
      </div>
    </>
  );
}

function ResultsTable({ result }: { result: BulkResult }) {
  const [show, setShow] = useState<'all' | 'allocated' | 'problems'>('all');
  const rows = result.rows.filter((r) => show === 'all' || (show === 'allocated' ? r.outcome === 'allocated' : r.outcome === 'error' || r.warning));
  return (
    <div className="mt-5">
      <Chips
        label="Show"
        value={show}
        onChange={setShow}
        options={[
          { value: 'all', label: `All ${result.counts.total}` },
          { value: 'allocated', label: `${result.dryRun ? 'Will get a room' : 'Allocated'} ${result.counts.allocated}` },
          { value: 'problems', label: `Problems ${result.counts.errors + result.counts.warnings}` },
        ]}
      />
      {rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState>Nothing here.</EmptyState>
        </div>
      ) : (
        <ul className={`${CARD} mt-4 divide-y divide-black/[0.06] overflow-hidden`}>
          {rows.map((r) => (
            <li key={r.line} className="grid gap-2 px-4 py-3 sm:grid-cols-[3rem_minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:gap-4 sm:px-5">
              <span className="text-xs tabular-nums text-ink-soft">Line {r.line}</span>
              <RowResult r={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className={`${CARD} accent-top ${tone} px-5 py-4`}>
      <p className="text-3xl font-bold tabular-nums">{value}</p>
      <p className="mt-0.5 text-sm text-ink-soft">{label}</p>
    </div>
  );
}

function BulkAllocate() {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [batches, setBatches] = useState<BulkBatchView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const [createAccounts, setCreateAccounts] = useState(false);
  const [matchRoommates, setMatchRoommates] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);

  const loadBatches = useCallback(() => api<BulkBatchView[]>('/manage/bulk-allocations').then(setBatches), []);
  useEffect(() => {
    loadBatches().catch((e) => setError(e.message));
  }, [loadBatches]);

  async function choose(f: File | undefined) {
    if (!f) return;
    setError('');
    setNotice('');
    setResult(null);
    if (!/\.csv$/i.test(f.name)) return setError('Choose a .csv file. In Excel or Google Sheets: File → Download / Save as → CSV.');
    if (f.size > 1_000_000) return setError('The file is larger than 1 MB. Split it into smaller files.');
    const text = await f.text();
    setFile({ name: f.name, text });
    await runPreview({ name: f.name, text }, createAccounts, matchRoommates);
  }

  async function runPreview(f: { name: string; text: string }, create: boolean, match: boolean) {
    setBusy('preview');
    setError('');
    try {
      setResult(await api<BulkResult>('/manage/bulk-allocations/preview', { method: 'POST', body: { csv: f.text, fileName: f.name, createAccounts: create, matchRoommates: match } }));
      requestAnimationFrame(() => results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file');
      setFile(null);
    } finally {
      setBusy(null);
    }
  }

  async function allocate() {
    if (!file || !result) return;
    const n = result.counts.allocated;
    const ok = await askConfirm({
      title: `Allocate rooms to ${n} student${n === 1 ? '' : 's'}?`,
      message: `${result.counts.newAccounts ? `${result.counts.newAccounts} new account${result.counts.newAccounts === 1 ? '' : 's'} will be created and invited by email. ` : ''}${result.counts.errors ? `${result.counts.errors} row${result.counts.errors === 1 ? '' : 's'} with problems will be skipped. ` : ''}Each student gets an email. You can undo the room allotments later.`,
      confirmLabel: 'Allocate',
    });
    if (!ok) return;
    setBusy('upload');
    setError('');
    try {
      const done = await api<BulkResult>('/manage/bulk-allocations', { method: 'POST', body: { csv: file.text, fileName: file.name, createAccounts, matchRoommates } });
      setResult(done);
      setFile(null);
      setNotice(`Done: ${done.counts.allocated} of ${done.counts.total} students got a room.`);
      await loadBatches();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(null);
    }
  }

  async function view(b: BulkBatchView, then?: (r: BulkResult) => void) {
    setBusy(`view-${b.id}`);
    try {
      const r = await api<BulkResult>(`/manage/bulk-allocations/${b.id}`);
      if (then) then(r);
      else {
        setResult(r);
        setFile(null);
        requestAnimationFrame(() => results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the upload');
    } finally {
      setBusy(null);
    }
  }

  async function undo(b: BulkBatchView) {
    const ok = await askConfirm({
      title: 'Undo this upload?',
      message: `${b.activeAllocations} student${b.activeAllocations === 1 ? '' : 's'} will lose the room this upload gave them and get an email. Students who already moved are left alone.${b.newAccounts ? ' Accounts created by the upload stay (students may already be using them).' : ''}`,
      confirmLabel: 'Undo upload',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(`undo-${b.id}`);
    setError('');
    try {
      const r = await api<BulkUndoResult>(`/manage/bulk-allocations/${b.id}/undo`, { method: 'POST' });
      setNotice(`Undone: ${r.removed} room${r.removed === 1 ? '' : 's'} freed${r.skipped ? `, ${r.skipped} student${r.skipped === 1 ? '' : 's'} had already moved` : ''}.`);
      if (result?.batch?.id === b.id) setResult(null);
      await loadBatches();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Undo failed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page>
      <PageHeader title="Bulk allocate" subtitle="Upload a list of students and give each a room in one go. You see a preview first, nothing is saved until you confirm, and you can undo an upload." />

      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mb-6">
          <Alert tone="info">{notice}</Alert>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className={`${CARD} flex flex-col p-6 sm:p-7`}>
          <span className="flex size-10 items-center justify-center rounded-full bg-bmu-blue/10 text-bmu-blue">
            <Icon d={ICON.download} />
          </span>
          <h2 className="mt-4 text-lg font-bold">1. Get the template</h2>
          <p className="mt-1.5 flex-1 text-[15px] leading-relaxed text-ink-soft">
            One student per line. Only <strong className="text-ink">email</strong> or <strong className="text-ink">roll_no</strong> is required. Add <strong className="text-ink">hostel</strong> (code like BSH) or{' '}
            <strong className="text-ink">room</strong> to choose for them, and the same <strong className="text-ink">group</strong> name to keep friends in one room. Up to {BULK_MAX_ROWS} students per file.
          </p>
          <Button variant="secondary" className="mt-5 self-start" onClick={() => download('bulk-allocation-template.csv', TEMPLATE)}>
            <Icon d={ICON.download} className="size-4" />
            Download template
          </Button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            choose(e.dataTransfer.files[0]);
          }}
          className={`flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-8 text-center transition-colors ${
            dragging ? 'border-primary bg-primary/[0.05]' : 'border-ink/15 bg-surface/60'
          }`}
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Icon d={busy === 'preview' ? ICON.file : ICON.upload} className="size-6" />
          </span>
          <h2 className="mt-4 text-lg font-bold">2. Upload your list</h2>
          <p className="mt-1.5 max-w-sm text-[15px] text-ink-soft">
            {busy === 'preview' ? 'Checking every student…' : file ? `${file.name}, ready to preview` : 'Drag a .csv file here, or choose one. Nothing is saved yet: you’ll see a preview first.'}
          </p>
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => choose(e.target.files?.[0] ?? undefined).finally(() => (e.target.value = ''))} />
          <Button className="mt-5" disabled={!!busy} onClick={() => input.current?.click()}>
            {busy === 'preview' ? 'Checking…' : 'Choose CSV file'}
          </Button>
          <label className="mt-6 flex max-w-md cursor-pointer items-start gap-3 rounded-2xl bg-ink/[0.03] p-4 text-left">
            <input
              type="checkbox"
              checked={createAccounts}
              disabled={!!busy}
              onChange={(e) => {
                setCreateAccounts(e.target.checked);
                if (file && result?.dryRun) runPreview(file, e.target.checked, matchRoommates);
              }}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="text-sm leading-relaxed">
              <span className="font-semibold text-ink">Create accounts for students who don&apos;t have one yet</span>
              <span className="block text-ink-soft">
                The file then needs their email, name, roll_no, gender, year, stream and batch. They get an email to set a password and accept the anti-ragging undertaking.
              </span>
            </span>
          </label>
          <label className="mt-3 flex max-w-md cursor-pointer items-start gap-3 rounded-2xl bg-ink/[0.03] p-4 text-left">
            <input
              type="checkbox"
              checked={matchRoommates}
              disabled={!!busy}
              onChange={(e) => {
                setMatchRoommates(e.target.checked);
                if (file && result?.dryRun) runPreview(file, createAccounts, e.target.checked);
              }}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="text-sm leading-relaxed">
              <span className="font-semibold text-ink">Match roommates by lifestyle</span>
              <span className="block text-ink-soft">Students who filled in their roommate preferences are placed with people they’ll get on with. Others are placed as usual.</span>
            </span>
          </label>
        </div>
      </div>

      <div ref={results} className="scroll-mt-24">
        {result && (
          <Section
            title={result.dryRun ? '3. Check the preview' : result.batch?.undoneAt ? `Upload undone · ${result.batch.fileName ?? ''}` : `Result · ${result.batch?.fileName ?? 'upload'}`}
            hint={result.dryRun ? 'Nothing is saved yet. Rows with problems are skipped; fix them in the file and upload again later.' : `Uploaded ${formatDateTime(result.batch!.createdAt)} by ${result.batch!.createdBy.name}.`}
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => download(`allocation-${result.dryRun ? 'preview' : 'result'}.csv`, resultsCsv(result.rows))}>
                  <Icon d={ICON.download} className="size-4" />
                  Download as CSV
                </Button>
                {result.dryRun && (
                  <Button disabled={!!busy || result.counts.allocated === 0} onClick={allocate}>
                    {busy === 'upload' ? 'Allocating…' : `Allocate ${result.counts.allocated} student${result.counts.allocated === 1 ? '' : 's'}`}
                  </Button>
                )}
              </div>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat value={result.counts.total} label="Students in file" tone="border-t-bmu-blue" />
              <Stat value={result.counts.allocated} label={result.dryRun ? 'Will get a room' : 'Got a room'} tone="border-t-bmu-mint" />
              <Stat value={result.counts.warnings} label="Placed with a note" tone="border-t-bmu-amber" />
              <Stat value={result.counts.errors} label="Can’t be placed" tone="border-t-bmu-flame" />
            </div>
            <ResultsTable result={result} />
          </Section>
        )}
      </div>

      <Section title="Past uploads" hint="Undo takes back the rooms an upload gave out. Students who moved since are left alone.">
        {!batches ? (
          <Spinner />
        ) : batches.length === 0 ? (
          <EmptyState>No uploads yet.</EmptyState>
        ) : (
          <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 sm:px-5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] text-ink-soft">
                  <Icon d={ICON.file} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{b.fileName ?? 'Upload'}</p>
                  <p className="text-xs text-ink-soft">
                    {formatDateTime(b.createdAt)} · {b.createdBy.name} · {b.allocated} of {b.total} got a room
                    {b.newAccounts ? ` · ${b.newAccounts} new account${b.newAccounts === 1 ? '' : 's'}` : ''}
                    {b.errors ? ` · ${b.errors} skipped` : ''}
                  </p>
                </div>
                {b.undoneAt ? (
                  <span className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-xs font-medium text-ink-soft">Undone {formatDateTime(b.undoneAt)}</span>
                ) : (
                  <span className="rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">{b.activeAllocations} in their rooms</span>
                )}
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => view(b)}>
                    View
                  </Button>
                  <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => view(b, (r) => download(`${(b.fileName ?? 'upload').replace(/\.csv$/i, '')}-result.csv`, resultsCsv(r.rows)))}>
                    Download
                  </Button>
                  {!b.undoneAt && b.activeAllocations > 0 && (
                    <Button size="sm" variant="danger" disabled={!!busy} onClick={() => undo(b)}>
                      {busy === `undo-${b.id}` ? 'Undoing…' : 'Undo'}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}

export default function BulkPage() {
  return (
    <AppShell>
      <RequireAuth roles={['warden', 'admin']}>
        <BulkAllocate />
      </RequireAuth>
    </AppShell>
  );
}
