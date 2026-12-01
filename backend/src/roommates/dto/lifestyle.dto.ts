import { IsArray, IsBoolean, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** Shape only; answer ids and limits are checked against LIFESTYLE_QUESTIONS in the service. */
export class LifestyleDto {
  @IsObject()
  answers: Record<string, string>;

  @IsArray()
  @IsString({ each: true })
  dealbreakers: string[];

  @IsArray()
  @IsString({ each: true })
  languages: string[];

  @IsOptional()
  @IsBoolean()
  discoverable?: boolean;
}

export class RoommateRequestDto {
  @IsUUID()
  toId: string;
}

export class RoommateFeedbackDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}
