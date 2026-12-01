import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { StaffSwapsController, SwapsController } from './swaps.controller';
import { SwapsService } from './swaps.service';

@Module({ imports: [HostelsModule], controllers: [SwapsController, StaffSwapsController], providers: [SwapsService] })
export class SwapsModule {}
