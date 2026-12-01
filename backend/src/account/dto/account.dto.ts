import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { StrongPassword } from '../../auth/dto/register.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const PHONE = /^\+?[0-9][0-9 -]{7,14}$/;

export class UpdateAccountDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @Matches(/^[\p{L} .'-]+$/u, { message: "name may only contain letters, spaces and . ' -" })
  name?: string;

  /** '' clears it. */
  @IsOptional()
  @Transform(trim)
  @Matches(/^$|^\+?[0-9][0-9 -]{7,14}$/, { message: 'Enter a valid phone number' })
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 100)
  guardianName?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^$|^\+?[0-9][0-9 -]{7,14}$/, { message: "Enter a valid phone number for your guardian" })
  guardianPhone?: string;
}

export class ChangePasswordDto {
  @IsString()
  @Length(1, 128)
  currentPassword: string;

  @StrongPassword()
  password: string;
}

export class TotpCodeDto {
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from your authenticator app' })
  code: string;
}

export class PasswordConfirmDto {
  @IsString()
  @Length(1, 128)
  password: string;
}

export { PHONE };
