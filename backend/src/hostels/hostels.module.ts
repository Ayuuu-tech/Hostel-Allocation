import { Module } from '@nestjs/common';
import { WindowsModule } from '../windows/windows.module';
import { HostelAccessService } from './hostel-access.service';
import { HostelsController } from './hostels.controller';
import { HostelsService } from './hostels.service';

@Module({
  imports: [WindowsModule],
  controllers: [HostelsController],
  providers: [HostelsService, HostelAccessService],
  exports: [HostelAccessService],
})
export class HostelsModule {}
