import { IsObject } from "class-validator";

export class UpdateItemMetadataDto {
  @IsObject()
  values: Record<string, unknown>;
}
