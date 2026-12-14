import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsObject,
  IsArray,
  ValidateNested,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';

export class TemplateLanguageDto {
  @IsString()
  @IsNotEmpty()
  code: string; // pt_BR
}

export class TemplateParameterDto {
  @IsString()
  @IsNotEmpty()
  type: string; // text | image | document | video

  @IsOptional()
  @IsString()
  text?: string;
}

export class TemplateComponentDto {
  @IsString()
  @IsNotEmpty()
  type: string; // header | body | button

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TemplateParameterDto)
  parameters?: TemplateParameterDto[];

  @IsOptional()
  @IsString()
  sub_type?: string;

  @IsOptional()
  @IsString()
  index?: string;
}

export class TemplateDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsObject()
  @ValidateNested()
  @Type(() => TemplateLanguageDto)
  language: TemplateLanguageDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TemplateComponentDto)
  components?: TemplateComponentDto[];
}

export class SendMessageDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['whatsapp'])
  messaging_product: string;

  @IsString()
  @IsNotEmpty()
  to: string; // 5586999999999, só números

  @IsString()
  @IsNotEmpty()
  @IsIn(['text', 'template', 'image', 'document', 'video'])
  type: string;

  @IsOptional()
  @IsObject()
  text?: Record<string, any>;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => TemplateDto)
  template?: TemplateDto;

  @IsOptional()
  @IsString()
  recipient_type?: string;

  @IsOptional()
  @IsString()
  preview_url?: string;

  @IsOptional()
  @IsBoolean()
  _24h_window?: boolean;
}
