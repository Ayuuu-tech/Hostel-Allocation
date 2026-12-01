import Image from 'next/image';
import Link from 'next/link';
import { ApiStatus } from './api-status';
import { CONTAINER } from '@/lib/container';
import { SiteNotice } from './site-notice';
import { UserNav } from './user-nav';

export function SiteHeader() {
  return (
    // Sticky and frosted, like Apple's nav bar: content scrolls under a translucent navy band.
    <header className="sticky top-0 z-40">
      <div className="bg-band/[0.97] backdrop-blur-xl backdrop-saturate-150 supports-[backdrop-filter]:bg-band/[0.92]">
        <div className={`${CONTAINER} flex items-center justify-between gap-4 py-2.5`}>
          <Link href="/" className="flex min-w-0 shrink-0 items-center gap-4">
            <Image
              src="/brand/bmu-logo-white.png"
              alt="BML Munjal University"
              width={275}
              height={105}
              priority
              className="h-10 w-auto"
            />
            <span className="hidden border-l border-white/20 pl-4 text-sm font-medium text-white/90 md:block">
              Hostel Allocation
            </span>
          </Link>
          <div className="flex items-center gap-4">
            <span className="hidden 2xl:block">
              <ApiStatus />
            </span>
            <UserNav />
          </div>
        </div>
      </div>
      <div className="spectrum h-[3px]" />
      <SiteNotice />
    </header>
  );
}
