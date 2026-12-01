import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { NoticesController } from './notices.controller';
import { NoticesService } from './notices.service';

@Module({ imports: [HostelsModule], controllers: [NoticesController], providers: [NoticesService] })
export class NoticesModule {}
