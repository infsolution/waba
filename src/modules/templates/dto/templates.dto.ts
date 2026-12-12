// src/templates/dto/create-template.dto.ts
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';

export class TemplateButtonDto {
  @IsString()
  @IsNotEmpty()
  type: string; // QUICK_REPLY | URL | PHONE_NUMBER

  @IsString()
  @IsNotEmpty()
  text: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  phone_number?: string;
}

export class TemplateComponentDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['HEADER', 'BODY', 'FOOTER', 'BUTTONS'])
  type: string;

  @IsOptional()
  @IsString()
  format?: string; // TEXT | IMAGE | VIDEO | DOCUMENT - só pro HEADER

  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TemplateButtonDto)
  buttons?: TemplateButtonDto[];
}

export class CreateTemplateDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-z0-9_]+$/, {
    message:
      'name deve ser minúsculo, sem espaço e sem acento, só a-z, 0-9 e _',
  })
  name: string;

  @IsString()
  @IsNotEmpty()
  language: string; // ex: pt_BR

  @IsString()
  @IsNotEmpty()
  @IsIn(['MARKETING', 'UTILITY', 'AUTHENTICATION'])
  category: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TemplateComponentDto)
  components: TemplateComponentDto[];
}

export class ListTemplatesQuery {
  @IsOptional()
  @IsString()
  fields?: string;
}
