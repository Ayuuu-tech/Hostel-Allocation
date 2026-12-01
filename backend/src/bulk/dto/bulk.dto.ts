import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class BulkUploadDto {
  /** The file's text. 500 students fit comfortably in this limit. */
  @IsString()
  @MaxLength(600_000, { message: 'The file is too large (max about 600 KB).' })
  csv: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;

  /** Create accounts (with an invite email) for students who don't have one yet. */
  @IsOptional()
  @IsBoolean()
  createAccounts?: boolean;

  /** Place students with compatible roommates (lifestyle preferences) where possible. */
  @IsOptional()
  @IsBoolean()
  matchRoommates?: boolean;
}
