import { IsBoolean, IsOptional, IsUUID, Matches } from 'class-validator';

export class OtpResendDto {
  @IsUUID()
  challengeId: string;
}

export class OtpVerifyDto extends OtpResendDto {
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from the email' })
  code: string;

  /** Don't ask this browser for a code again for 30 days. */
  @IsOptional()
  @IsBoolean()
  trustDevice?: boolean;
}
