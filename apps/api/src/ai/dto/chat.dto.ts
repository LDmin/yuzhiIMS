import { AiChannel } from "@yuzhi/shared";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";

export class AttachmentDto {
  @IsString()
  @MaxLength(80)
  name: string;

  @IsString()
  @MaxLength(120)
  mime: string;

  @IsString()
  @MaxLength(3_200_000)
  dataUrl: string;
}

export class ChatDto {
  @IsOptional()
  @IsString()
  conversationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8_000)
  message?: string;

  @IsIn(["admin", "portal"])
  channel: AiChannel;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}
