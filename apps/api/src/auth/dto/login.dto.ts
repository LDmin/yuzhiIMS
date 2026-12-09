import { IsString, MinLength } from "class-validator";

export class LoginDto {
  /** 手机号 */
  @IsString()
  phone: string;

  @IsString()
  @MinLength(6)
  password: string;
}
