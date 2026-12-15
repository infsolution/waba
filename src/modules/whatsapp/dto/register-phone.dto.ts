import { IsNotEmpty, IsString, Length, Matches } from 'class-validator';

export class RegisterPhoneDto {
  @IsString()
  @IsNotEmpty()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'PIN deve ter 6 dígitos' })
  pin: string;
}
