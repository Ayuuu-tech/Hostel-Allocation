import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { ComplaintsController, StaffComplaintsController } from './complaints.controller';
import { ComplaintsService } from './complaints.service';

@Module({ imports: [HostelsModule], controllers: [ComplaintsController, StaffComplaintsController], providers: [ComplaintsService] })
export class ComplaintsModule {}
