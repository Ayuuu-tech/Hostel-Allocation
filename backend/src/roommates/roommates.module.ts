import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { LifestyleService } from './lifestyle.service';
import { RoommatesController } from './roommates.controller';
import { RoommatesService } from './roommates.service';

@Module({ imports: [HostelsModule], controllers: [RoommatesController], providers: [LifestyleService, RoommatesService], exports: [LifestyleService] })
export class RoommatesModule {}
