import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateConversionDto {
  @IsString()
  @IsNotEmpty()
  targetFormat!: string;

  /** Optional JSON string, e.g. {"userId":"u1","label":"contract"} */
  @IsOptional()
  @IsString()
  metadata?: string;
}
