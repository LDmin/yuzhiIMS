import { Type } from "class-transformer";
import { IsArray, IsIn, IsNumber, IsOptional, IsString, MinLength, ValidateNested } from "class-validator";

export class LineDto {
  @IsString()
  @MinLength(1)
  sku: string;

  @Type(() => Number)
  @IsNumber()
  qty: number;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  locationCode?: string;
}

export class CreateDocumentDto {
  @IsIn(["inbound", "outbound", "adjust"])
  type: "inbound" | "outbound" | "adjust";

  @IsOptional()
  @IsString()
  warehouseCode?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines: LineDto[];
}
