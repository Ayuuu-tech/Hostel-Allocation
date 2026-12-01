import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { SwapStatus } from '@prisma/client';

export class CreateSwapDto {
  /** Move: a room (with a free bed) to move into. */
  @IsOptional()
  @IsUUID()
  targetRoomId?: string;

  /** Exchange: the roll number of the student to trade rooms with. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Length(6, 20)
  targetRollNo?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(10, 1000, { message: 'Please explain the reason in at least 10 characters' })
  reason: string;
}

export class ResolveSwapDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string;
}

export class RejectSwapDto {
  @IsString()
  @Length(3, 1000, { message: 'Tell the student why (at least 3 characters)' })
  remarks: string;
}

export class ListSwapsDto {
  @IsOptional()
  @IsEnum(SwapStatus)
  status?: SwapStatus;

  /** Only requests the viewer can decide (for wardens: every room in their hostels). */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  actionable?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
