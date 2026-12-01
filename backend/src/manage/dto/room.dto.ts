import { RoomType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

export class CreateRoomDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  floor: number;

  @Transform(upper)
  @Matches(/^[A-Z0-9-]{1,10}$/, { message: 'room number must be 1–10 letters, digits or dashes' })
  roomNumber: string;

  @IsEnum(RoomType)
  type: RoomType;
}

export class UpdateRoomDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  floor?: number;

  @IsOptional()
  @Transform(upper)
  @Matches(/^[A-Z0-9-]{1,10}$/, { message: 'room number must be 1–10 letters, digits or dashes' })
  roomNumber?: string;

  @IsOptional()
  @IsEnum(RoomType)
  type?: RoomType;
}

export class MaintenanceDto {
  @IsBoolean()
  maintenance: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
