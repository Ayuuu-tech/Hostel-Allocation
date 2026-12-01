import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { LeaveController, StaffLeaveController } from './leave.controller';
import { LeaveService } from './leave.service';

@Module({ imports: [HostelsModule], controllers: [LeaveController, StaffLeaveController], providers: [LeaveService] })
export class LeaveModule {}
