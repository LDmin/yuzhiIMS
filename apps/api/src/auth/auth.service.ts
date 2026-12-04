import { ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PassportStrategy } from "@nestjs/passport";
import * as bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { ExtractJwt, Strategy } from "passport-jwt";
import { AppRole, isAdminRole } from "@yuzhi/shared";
import { PrismaService } from "../prisma/prisma.module";
import { AuthUser } from "./auth.decorators";

/** 本地用户名密码登录在 accounts 表中的 provider。 */
export const CREDENTIALS_PROVIDER = "credentials";

/** 后台跳前台 SSO 的固定用途，不签发其它方向。 */
export const SSO_PURPOSE_PORTAL = "portal";

const SSO_TTL_MS = 60_000;

type UserRecord = {
  id: string;
  username: string;
  displayName: string;
  role: AppRole;
  enabled: boolean;
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canFinance: boolean;
};

/**
 * 把数据库用户收成接口返回的资料。管理员始终拥有查询、出入库、采购、销售和财务权限。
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
    canPurchase: admin || user.canPurchase,
    canSales: admin || user.canSales,
    canFinance: admin || user.canFinance,
  };
}

/**
 * 能否从后台发起前台 SSO：管理员，或具备入库/出库权限的成员。
 */
function canIssuePortalSso(user: AuthUser) {
  return isAdminRole(user.role) || user.canInbound || user.canOutbound;
}

@Injectable()
export class AuthService {
  /**
   * 注入数据库、令牌和环境配置。
   * @param prisma 数据库客户端
   * @param jwt JWT 签发服务
   * @param config 环境配置
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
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
    return this.issueAccess(user);
  }

  /**
   * 后台已登录用户申请跳前台的一次性票据。前台不能反向申请。
   * @param user 当前后台用户
   * @returns 票据和前台兑换地址
   */
  async issuePortalSso(user: AuthUser) {
    if (!canIssuePortalSso(user)) {
      throw new ForbiddenException("当前账号不能从后台进入前台");
    }
    const code = randomBytes(24).toString("hex");
    await this.prisma.ssoTicket.create({
      data: {
        code,
        userId: user.id,
        purpose: SSO_PURPOSE_PORTAL,
        expiresAt: new Date(Date.now() + SSO_TTL_MS),
      },
    });
    const portalUrl = new URL("/sso", this.portalOrigin());
    portalUrl.searchParams.set("ticket", code);
    return { ticket: code, portalUrl: portalUrl.toString() };
  }

  /**
   * 前台用一次性票据换取访问令牌。票据必须是 portal，且未使用、未过期。
   * @param ticket 后台签发的票据
   * @returns 访问令牌和用户信息
   */
  async exchangePortalSso(ticket: string) {
    const code = ticket.trim();
    if (!code) throw new UnauthorizedException("单点登录票据无效");

    const result = await this.prisma.$transaction(async (tx) => {
      const row = await tx.ssoTicket.findUnique({
        where: { code },
        include: { user: true },
      });
      if (!row || row.purpose !== SSO_PURPOSE_PORTAL || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedException("单点登录票据无效或已过期");
      }
      if (!row.user.enabled) throw new UnauthorizedException("账号已停用");
      await tx.ssoTicket.update({
        where: { id: row.id },
        data: { usedAt: new Date() },
      });
      return row.user;
    });

    return this.issueAccess(result);
  }

  /**
   * 按用户签发访问令牌。
   * @param user 数据库用户
   */
  private async issueAccess(user: UserRecord) {
    const payload = { sub: user.id, username: user.username, role: user.role, displayName: user.displayName };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user: presentUser(user),
    };
  }

  /**
   * 前台站点根地址。优先 WEB_ORIGIN，否则按 WEB_PORT 拼本地地址。
   */
  private portalOrigin() {
    const configured = this.config.get<string>("WEB_ORIGIN")?.trim();
    if (configured) return configured.replace(/\/$/, "");
    const port = this.config.get<string>("WEB_PORT")?.trim() || "5174";
    return `http://127.0.0.1:${port}`;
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
