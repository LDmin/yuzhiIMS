import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateStaffDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  username: string;

  @IsString()
  @MinLength(6)
  @MaxLength(64)
  password: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  displayName: string;

  @IsOptional()
  @IsBoolean()
  canQuery?: boolean;

  @IsOptional()
  @IsBoolean()
  canInbound?: boolean;

  @IsOptional()
  @IsBoolean()
  canOutbound?: boolean;

  @IsOptional()
  @IsBoolean()
  canPurchase?: boolean;

  @IsOptional()
  @IsBoolean()
  canSales?: boolean;

  @IsOptional()
  @IsBoolean()
  canFinance?: boolean;

  @IsOptional()
  @IsBoolean()
  canApprove?: boolean;
}
