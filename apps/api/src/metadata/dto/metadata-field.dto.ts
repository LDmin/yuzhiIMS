import { MetadataFieldType, MetadataTarget } from "../../generated/prisma/client";
import { Type } from "class-transformer";
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export const METADATA_TARGETS = ["item", "warehouse", "supplier"] as const;
export const METADATA_FIELD_TYPES = ["text", "number", "date", "boolean", "select"] as const;

export class MetadataFieldDto {
  @IsIn(METADATA_TARGETS)
  target: MetadataTarget;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  label: string;

  @IsIn(METADATA_FIELD_TYPES)
  fieldType: MetadataFieldType;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class UpdateMetadataFieldDto {
  @IsOptional()
  @IsIn(METADATA_TARGETS)
  target?: MetadataTarget;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  label?: string;

  @IsOptional()
  @IsIn(METADATA_FIELD_TYPES)
  fieldType?: MetadataFieldType;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}
