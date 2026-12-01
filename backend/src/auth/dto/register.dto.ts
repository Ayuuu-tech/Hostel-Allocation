import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
export const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Password rules shared by sign-up and password reset (mirrors PASSWORD_RULES in @haas/shared). */
export const StrongPassword = () =>
  applyDecorators(
    IsString(),
    Length(8, 128),
    Matches(/[a-z]/, { message: 'password must contain a lowercase letter' }),
    Matches(/[A-Z]/, { message: 'password must contain an uppercase letter' }),
    Matches(/\d/, { message: 'password must contain a digit' }),
  );

/** Step 1 of registration (personal details). Academic details + consent follow in Phase 3. */
export class RegisterDto {
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  @Matches(/^[\p{L} .'-]+$/u, { message: 'name may only contain letters, spaces and . \' -' })
  name: string;

  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @StrongPassword()
  password: string;
}
