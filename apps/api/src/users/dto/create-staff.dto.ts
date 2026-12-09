import { IsString, MaxLength, MinLength } from "class-validator";

export class CreateStaffDto {
  @IsString()
  phone: string;

  @IsString()
  @MinLength(6)
  @MaxLength(64)
  password: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  displayName: string;
}
