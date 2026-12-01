import { isValidBatch, MAX_STUDY_YEAR, STREAMS, type Stream } from '@haas/shared';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min, Validate, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';

@ValidatorConstraint({ name: 'batch' })
class BatchFormat implements ValidatorConstraintInterface {
  validate = (v: unknown) => typeof v === 'string' && isValidBatch(v);
  defaultMessage = () => 'batch must look like 2024-2028';
}

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);

/** Omitted fields match any student. */
export class CreateRuleDto {
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(STREAMS)
  stream?: Stream;

  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_STUDY_YEAR)
  year?: number;

  @Transform(emptyToUndefined)
  @IsOptional()
  @Validate(BatchFormat)
  batch?: string;
}
