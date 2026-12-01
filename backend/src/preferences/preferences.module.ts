import { Module } from '@nestjs/common';
import { HostelsModule } from '../hostels/hostels.module';
import { AllocationRunsService } from './allocation-runs.service';
import { AllocationRunsController, PreferencesController } from './preferences.controller';
import { PreferencesService } from './preferences.service';

@Module({ imports: [HostelsModule], controllers: [PreferencesController, AllocationRunsController], providers: [PreferencesService, AllocationRunsService] })
export class PreferencesModule {}
