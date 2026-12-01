import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { WindowsModule } from '../windows/windows.module';
import { ManageController } from './manage.controller';
import { OccupancyService } from './occupancy.service';
import { RoomsService } from './rooms.service';
import { RulesService } from './rules.service';
import { ToursController } from './tours.controller';

@Module({
  imports: [HostelsModule, WindowsModule],
  controllers: [ManageController, ToursController],
  providers: [RulesService, RoomsService, OccupancyService],
})
export class ManageModule {}
