import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { AuthUser, CurrentUser, Public, Roles } from "./auth.decorators";
import { JwtAuthGuard, RolesGuard } from "./auth.guards";
import { AuthService } from "./auth.service";
import { IsString, MinLength } from "class-validator";
import { LoginDto } from "./dto/login.dto";
import { SsoExchangeDto } from "./dto/sso-exchange.dto";

class RegisterDto {
  @IsString()
  phone: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  @MinLength(1)
  displayName: string;
}

class AdminSsoDto {
  @IsString()
  @MinLength(1)
  userId: string;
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
    return this.auth.login(dto.phone, dto.password);
  }

  /**
   * 用手机号注册。注册后创建公司即成为公司管理员。
   */
  @Public()
  @Post("register")
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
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

  /**
   * 后台签发跳前台的一次性票据。需要已登录且具备后台准入权限。
   * @param user 当前后台用户
   * @returns 票据和前台地址
   */
  @Post("sso/portal")
  issuePortalSso(@CurrentUser() user: AuthUser) {
    return this.auth.issuePortalSso(user);
  }

  /**
   * 超级管理员签发一次性票据，以指定业务人员身份打开业务后台。
   */
  @Roles("super_admin")
  @Post("sso/admin")
  issueAdminSso(@CurrentUser() user: AuthUser, @Body() dto: AdminSsoDto) {
    return this.auth.issueAdminSso(user, dto.userId);
  }

  /**
   * 兑换一次性 SSO 票据（前台 portal 或业务后台 admin）。
   * @param dto 票据
   * @returns 访问令牌和用户信息
   */
  @Public()
  @Post("sso/exchange")
  exchangePortalSso(@Body() dto: SsoExchangeDto) {
    return this.auth.exchangePortalSso(dto.ticket);
  }
}
