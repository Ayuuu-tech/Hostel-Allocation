import { CATEGORIES, isValidBatch, MAX_STUDY_YEAR, ROLL_NO_PATTERN, STREAMS, type Category, type Stream } from '@haas/shared';
import { Gender } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, Validate, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';

@ValidatorConstraint({ name: 'batch' })
class BatchFormat implements ValidatorConstraintInterface {
  validate = (v: unknown) => typeof v === 'string' && isValidBatch(v);
  defaultMessage = () => 'batch must look like 2024-2028 (end year 1–6 years after start)';
}

export class AcademicDto {
  @IsEnum(Gender)
  gender: Gender;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(ROLL_NO_PATTERN, { message: 'roll number must be 6–20 letters or digits' })
  rollNo: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') : value))
  @Validate(BatchFormat)
  batch: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_STUDY_YEAR)
  year: number;

  @IsIn(STREAMS)
  stream: Stream;

  @IsOptional()
  @IsIn(CATEGORIES)
  category?: Category;
}
