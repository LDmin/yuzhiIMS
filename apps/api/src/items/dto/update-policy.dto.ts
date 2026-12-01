import { ForecastMethod } from "../../generated/prisma/client";
import { FORECAST_METHODS } from "@yuzhi/shared";
import { Type } from "class-transformer";
import { IsIn, IsNumber, IsOptional, Min } from "class-validator";

export class UpdatePolicyDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  serviceLevel?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  orderCycleDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  leadTimeDays?: number;

  @IsOptional()
  @IsIn(["week", "month"])
  forecastInterval?: "week" | "month";

  @IsOptional()
  @IsIn([...FORECAST_METHODS])
  forecastMethod?: ForecastMethod;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  alpha?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  beta?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  movingWindow?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  orderCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  carryingCostRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  annualDemandOverride?: number | null;
}
