import { Global, Module } from '@nestjs/common';
import { HostelAccessService } from '../hostels/hostel-access.service';
import { LiveGateway } from './live.gateway';

// Global so services in any module can broadcast. HostelAccessService is stateless; providing
// it here avoids a module cycle (hostels → windows → live → hostels).
@Global()
@Module({ providers: [LiveGateway, HostelAccessService], exports: [LiveGateway] })
export class LiveModule {}
