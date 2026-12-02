import { IsOptional, IsString, MinLength, ValidateIf } from "class-validator";

export class UpdateItemCategoryDto {
  /** 商品分类（seasonal 分组）主键；传 null/空字符串表示清空。 */
  @ValidateIf((_, value) => value !== null && value !== "")
  @IsOptional()
  @IsString()
  @MinLength(1)
  categoryGroupId?: string | null;
}
