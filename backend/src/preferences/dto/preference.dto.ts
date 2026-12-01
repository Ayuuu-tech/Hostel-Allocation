import { MAX_RANKED_HOSTELS } from '@haas/shared';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

export class SubmitPreferenceDto {
  /** Most wanted first. */
  @IsArray()
  @ArrayMinSize(1, { message: 'Rank at least one hostel' })
  @ArrayMaxSize(MAX_RANKED_HOSTELS)
  @ArrayUnique({ message: 'Each hostel can be ranked only once' })
  @IsUUID('4', { each: true })
  rankedHostelIds: string[];
}
