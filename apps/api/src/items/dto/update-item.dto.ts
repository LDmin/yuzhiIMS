import { AbcClass } from "../../generated/prisma/client";
import { Type } from "class-transformer";
import { IsIn, IsNumber, IsOptional, IsString, Min, MinLength } from "class-validator";

/** 规格基本资料。只覆盖传入的字段。 */
export class UpdateItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  sku?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsIn(["A", "B", "C"])
  abcClass?: AbcClass;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @IsOptional()
  @IsString()
  uom?: string;

  /** null 或空字符串表示不分类。不传则不改分类。 */
  @IsOptional()
  @IsString()
  categoryGroupId?: string | null;
}
