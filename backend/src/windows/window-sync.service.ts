import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WindowsService } from './windows.service';

/** Runs WindowsService.syncScheduled on an interval. WINDOW_SYNC_INTERVAL_SECONDS=0 disables it. */
@Injectable()
export class WindowSyncService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly log = new Logger(WindowSyncService.name);

  constructor(
    private readonly windows: WindowsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const seconds = Number(this.config.get('WINDOW_SYNC_INTERVAL_SECONDS', 30));
    if (!seconds) return;
    this.timer = setInterval(() => {
      this.windows.syncScheduled().then(
        (r) => (r.opened || r.closed) && this.log.log(`windows opened: ${r.opened}, closed: ${r.closed}`),
        (e) => this.log.error(e),
      );
    }, seconds * 1000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
