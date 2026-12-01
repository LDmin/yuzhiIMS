import { IsString, MaxLength, MinLength } from "class-validator";

export class UpdatePromptDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  content: string;
}
