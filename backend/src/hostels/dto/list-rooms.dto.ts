import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { RoomType } from '@prisma/client';

export class ListRoomsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  floor?: number;

  @IsOptional()
  @IsEnum(RoomType)
  type?: RoomType;

  /** Only rooms with at least one free bed (not full, not under maintenance). */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  available?: boolean;
}
