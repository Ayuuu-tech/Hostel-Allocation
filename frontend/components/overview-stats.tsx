import type { HostelSummary } from '@haas/shared';

/** Totals across the hostels a staff member can see. */
export function OverviewStats({ hostels }: { hostels: HostelSummary[] }) {
  const beds = hostels.reduce((n, h) => n + h.totalCapacity, 0);
  const free = hostels.reduce((n, h) => n + h.bedsAvailable, 0);
  const open = hostels.filter((h) => h.window?.status === 'open').length;
  const tiles = [
    { label: hostels.length === 1 ? 'Hostel' : 'Hostels', value: hostels.length, sub: `${hostels.reduce((n, h) => n + h.rooms, 0)} rooms`, accent: 'border-t-bmu-blue' },
    { label: 'Total beds', value: beds, sub: 'across your hostels', accent: 'border-t-bmu-plum' },
    { label: 'Beds free', value: free, sub: beds ? `${Math.round((free / beds) * 100)}% available` : undefined, accent: 'border-t-bmu-mint' },
    { label: 'Selection open', value: open, sub: `${hostels.length - open} closed or scheduled`, accent: 'border-t-bmu-orange' },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className={`surface-card accent-top p-4 sm:p-5 ${t.accent}`}>
          <p className="text-sm text-ink-soft">{t.label}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{t.value}</p>
          {t.sub && <p className="mt-1 text-xs text-ink-soft">{t.sub}</p>}
        </div>
      ))}
    </div>
  );
}
