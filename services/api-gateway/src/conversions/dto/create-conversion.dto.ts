import { IsNotEmpty, IsString } from 'class-validator';

export class CreateConversionDto {
  @IsString()
  @IsNotEmpty()
  targetFormat!: string;
}
