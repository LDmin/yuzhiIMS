import { GroupType } from "../../generated/prisma/client";
import { IsIn, IsOptional, IsString, MinLength } from "class-validator";

export class CreateGroupDto {
  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  @MinLength(1)
  name: string;

  /** 商品分类默认 seasonal；也可建趋势/预测配置组。 */
  @IsOptional()
  @IsIn(["seasonal", "trend", "forecast_config"])
  type?: GroupType;
}

export class UpdateGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;
}
