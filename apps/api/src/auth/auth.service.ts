import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PassportStrategy } from "@nestjs/passport";
import * as bcrypt from "bcryptjs";
import { ExtractJwt, Strategy } from "passport-jwt";
import { AppRole, isAdminRole } from "@yuzhi/shared";
import { PrismaService } from "../prisma/prisma.module";
import { AuthUser } from "./auth.decorators";

/** 本地用户名密码登录在 accounts 表中的 provider。 */
export const CREDENTIALS_PROVIDER = "credentials";

type UserRecord = {
  id: string;
  username: string;
  displayName: string;
  role: AppRole;
  enabled: boolean;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
};

/**
 * 把数据库用户收成接口返回的资料。管理员始终拥有查询和出入库权限。
 * @param user 数据库中的用户
 * @returns 不含密码的用户资料
 */
export function presentUser(user: UserRecord): AuthUser {
  const admin = isAdminRole(user.role);
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    enabled: user.enabled,
    canQuery: admin || user.canQuery,
    canInbound: admin || user.canInbound,
    canOutbound: admin || user.canOutbound,
  };
}

@Injectable()
export class AuthService {
  /**
   * 注入数据库和令牌服务。
   * @param prisma 数据库客户端
   * @param jwt JWT 签发服务
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /**
   * 校验账号密码并签发 7 天有效的访问令牌。
   * @param username 登录名
   * @param password 明文密码
   * @returns 访问令牌和用户信息
   */
  async login(username: string, password: string) {
    const account = await this.prisma.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider: CREDENTIALS_PROVIDER,
          providerAccountId: username,
        },
      },
      include: { user: true },
    });
    if (!account?.passwordHash || !(await bcrypt.compare(password, account.passwordHash))) {
      throw new UnauthorizedException("账号或密码不正确");
    }
    const user = account.user;
    if (!user.enabled) throw new UnauthorizedException("账号已停用");
    const payload = { sub: user.id, username: user.username, role: user.role, displayName: user.displayName };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user: presentUser(user),
    };
  }
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  /**
   * 从环境变量读取 JWT 密钥，并从 Authorization 头提取令牌。
   * @param config 环境配置
   */
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>("JWT_SECRET"),
    });
  }

  /**
   * 按令牌重新读取用户。停用后旧令牌立即失效。
   * @param payload JWT 载荷
   * @returns 当前用户
   */
  async validate(payload: { sub: string }): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.enabled) throw new UnauthorizedException("账号已停用");
    return presentUser(user);
  }
}
