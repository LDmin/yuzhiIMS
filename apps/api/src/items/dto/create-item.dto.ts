import { AbcClass } from "../../generated/prisma/client";
import { Type } from "class-transformer";
import { IsIn, IsNumber, IsOptional, IsString, Min, MinLength } from "class-validator";

export class CreateItemDto {
  @IsString()
  @MinLength(1)
  sku: string;

  @IsString()
  @MinLength(1)
  name: string;

  @IsIn(["A", "B", "C"])
  abcClass: AbcClass;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost: number;

  @IsOptional()
  @IsString()
  uom?: string;

  /** 商品分类（seasonal 分组）主键。 */
  @IsOptional()
  @IsString()
  @MinLength(1)
  categoryGroupId?: string;
}
