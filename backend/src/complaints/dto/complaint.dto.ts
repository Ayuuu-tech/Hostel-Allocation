import { COMPLAINT_CATEGORIES, type ComplaintCategory } from '@haas/shared';
import { ComplaintStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateComplaintDto {
  @IsIn(COMPLAINT_CATEGORIES.map((c) => c.value))
  category: ComplaintCategory;

  @Transform(trim)
  @IsString()
  @Length(5, 120, { message: 'Subject must be 5–120 characters' })
  subject: string;

  @Transform(trim)
  @IsString()
  @Length(10, 2000, { message: 'Describe the problem in 10–2000 characters' })
  description: string;
}

export class CommentDto {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  message: string;
}

export class ChangeStatusDto {
  @IsEnum(ComplaintStatus)
  status: ComplaintStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  message?: string;
}

export class ListComplaintsDto {
  @IsOptional() @IsEnum(ComplaintStatus) status?: ComplaintStatus;
  @IsOptional() @IsUUID() hostelId?: string;
  @IsOptional() @IsIn(COMPLAINT_CATEGORIES.map((c) => c.value)) category?: ComplaintCategory;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 30;
}
