import { IsBoolean, IsOptional } from "class-validator";

export class UpdateStaffDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  canQuery?: boolean;

  @IsOptional()
  @IsBoolean()
  canInbound?: boolean;

  @IsOptional()
  @IsBoolean()
  canOutbound?: boolean;
}
