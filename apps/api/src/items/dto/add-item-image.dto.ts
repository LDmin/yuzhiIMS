import { IsString, MaxLength, MinLength } from "class-validator";

export class AddItemImageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4_000_000)
  dataUrl: string;
}
