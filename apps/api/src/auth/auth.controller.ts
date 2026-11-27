import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { IsString } from "class-validator";
import { AuthUser, CurrentUser, Public } from "./auth.decorators";
import { JwtAuthGuard, RolesGuard } from "./auth.guards";
import { AuthService } from "./auth.service";

class LoginDto {
  @IsString()
  username: string;

  @IsString()
  password: string;
}

@Controller("auth")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AuthController {
  /**
   * 注入登录服务。
   * @param auth 登录服务
   */
  constructor(private readonly auth: AuthService) {}

  /**
   * 登录并返回访问令牌。
   * @param dto 账号和密码
   * @returns 访问令牌和用户信息
   */
  @Public()
  @Post("login")
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.username, dto.password);
  }

  /**
   * 返回当前登录用户。
   * @param user 令牌对应的用户
   * @returns 用户信息
   */
  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
