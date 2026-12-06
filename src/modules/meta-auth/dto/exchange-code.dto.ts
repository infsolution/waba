import { IsString, IsOptional, IsNotEmpty } from 'class-validator';

export class ExchangeCodeDto {
  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  waba_id?: string;

  @IsString()
  @IsOptional()
  phone_number_id?: string;
  @IsString()
  @IsOptional()
  business_id?: string;

  @IsString()
  @IsOptional()
  userId?: string;
}
