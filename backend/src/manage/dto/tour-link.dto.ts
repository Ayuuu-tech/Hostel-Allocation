import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';

export class TourLinkDto {
  /** A Google Maps link / embed code / panorama id for a 360° view. */
  @IsString()
  @Length(10, 4000)
  url: string;

  /** Rooms only: also use it for every room of the same type in the hostel that has no tour yet. */
  @IsOptional()
  @IsBoolean()
  applyToType?: boolean;
}
