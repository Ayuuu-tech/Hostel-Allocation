import { Module } from '@nestjs/common';
import { WindowSyncService } from './window-sync.service';
import { WindowsService } from './windows.service';

@Module({ providers: [WindowsService, WindowSyncService], exports: [WindowsService] })
export class WindowsModule {}
