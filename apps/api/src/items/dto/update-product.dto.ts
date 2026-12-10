import { Type } from "class-transformer";
import { IsArray, IsOptional, IsString, MinLength, ValidateNested } from "class-validator";
import { ProductSkuDto } from "./product-sku.dto";

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  /** 传入的规格会修改；没有 id 的会新增。未出现的已有规格保持不变。 */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductSkuDto)
  skus?: ProductSkuDto[];
}
