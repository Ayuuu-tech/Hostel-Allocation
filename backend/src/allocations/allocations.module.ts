import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { WindowsModule } from '../windows/windows.module';
import { AllocationsController } from './allocations.controller';
import { AllocationsService } from './allocations.service';
import { OverridesController } from './overrides.controller';
import { OverridesService } from './overrides.service';

@Module({ imports: [HostelsModule, WindowsModule], controllers: [AllocationsController, OverridesController], providers: [AllocationsService, OverridesService] })
export class AllocationsModule {}
