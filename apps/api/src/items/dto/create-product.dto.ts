import { Type } from "class-transformer";
import { ArrayMinSize, IsArray, IsOptional, IsString, MinLength, ValidateNested } from "class-validator";
import { ProductSkuDto } from "./product-sku.dto";

export class CreateProductDto {
  /** 留空时用第一条 SKU 作为产品编码。 */
  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  /** 留空时用第一条 SKU 名称。 */
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProductSkuDto)
  skus!: ProductSkuDto[];
}
