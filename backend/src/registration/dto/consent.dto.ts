import { Equals } from 'class-validator';

export class ConsentDto {
  @Equals(true, { message: 'You must accept the anti-ragging undertaking' })
  accepted: true;
}
