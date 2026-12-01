import { IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

export class VacateDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AssignDto {
  @IsUUID()
  studentId: string;

  @IsUUID()
  roomId: string;

  /** Overrides must be justified; the reason goes into the audit log. */
  @IsString()
  @Length(3, 500)
  reason: string;
}
