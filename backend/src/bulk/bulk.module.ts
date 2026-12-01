import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { BulkController } from './bulk.controller';
import { BulkService } from './bulk.service';

@Module({ imports: [HostelsModule], controllers: [BulkController], providers: [BulkService] })
export class BulkModule {}
