import { BMU_VIRTUAL_TOUR } from '@haas/shared';
import type { Metadata } from 'next';
import { AppShell, Page, PageHeader } from '@/components/layout';
import { ButtonLink } from '@/components/ui';

export const metadata: Metadata = { title: 'Virtual tour · HAAS · BML Munjal University' };

/** BMU's official virtual tour, exactly as on bmu.edu.in. Public: no sign-in needed. */
export default function VirtualTourPage() {
  return (
    <AppShell>
      <Page>
        <PageHeader
          title="BMU virtual tour"
          subtitle="Walk around the campus and hostels before you choose. Press Enter, then open Section Menu → Hostel for the entrance, rooms and common rooms."
          actions={
            <>
              <ButtonLink href={BMU_VIRTUAL_TOUR.embedUrl} target="_blank" rel="noreferrer" variant="secondary" size="sm">
                Open full screen ↗
              </ButtonLink>
              <ButtonLink href={BMU_VIRTUAL_TOUR.alternateUrl} target="_blank" rel="noreferrer" variant="secondary" size="sm">
                Alternate tour ↗
              </ButtonLink>
            </>
          }
        />
        <div className="overflow-hidden rounded-2xl border border-line bg-band shadow-sm">
          <iframe
            src={BMU_VIRTUAL_TOUR.embedUrl}
            title="BML Munjal University virtual tour"
            className="block h-[70dvh] min-h-[420px] w-full border-0 lg:h-[calc(100dvh-16rem)]"
            allow="fullscreen; gyroscope; accelerometer"
            allowFullScreen
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
        <p className="mt-3 text-xs text-ink-soft">
          Official BML Munjal University virtual tour, as published on{' '}
          <a href={BMU_VIRTUAL_TOUR.sourcePage} target="_blank" rel="noreferrer" className="underline">
            bmu.edu.in
          </a>
          . Provided by EasyTourz; imagery via Google.
        </p>
      </Page>
    </AppShell>
  );
}
