import { AbcClass } from "../../generated/prisma/client";
import { Type } from "class-transformer";
import { IsIn, IsNumber, IsOptional, IsString, Min, MinLength } from "class-validator";

/** 产品下的一条规格。有 id 时是修改，没有 id 时是新增。 */
export class ProductSkuDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  id?: string;

  @IsString()
  @MinLength(1)
  sku!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsIn(["A", "B", "C"])
  abcClass!: AbcClass;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost!: number;

  @IsOptional()
  @IsString()
  uom?: string;

  /** 空字符串表示不分类。 */
  @IsOptional()
  @IsString()
  categoryGroupId?: string;
}
