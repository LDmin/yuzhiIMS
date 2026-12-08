import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PassportStrategy } from "@nestjs/passport";
import * as bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { ExtractJwt, Strategy } from "passport-jwt";
import { AppRole, isAdminRole } from "@yuzhi/shared";
import { companyGate } from "../company/tenant";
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
  canApprove: boolean;
};

/**
 * 把数据库用户收成接口返回的资料。管理员始终拥有查询、出入库、采购、销售和财务权限。
 * @param user 数据库中的用户
 * @returns 不含密码的用户资料
 */
type MembershipRecord = {
  kind: "owner" | "admin" | "member";
  canQuery: boolean;
  canInbound: boolean;
  canOutbound: boolean;
  canAdjust: boolean;
  canPurchase: boolean;
  canSales: boolean;
  canApprovePurchase: boolean;
  canApproveSales: boolean;
  canFinance: boolean;
  canStocktake: boolean;
  canTransfer: boolean;
  canManageOrg: boolean;
  warehouses: Array<{ warehouseId: string }>;
  company: { id: string; name: string; enabled: boolean; expiresAt: Date };
};

/**
 * 把数据库用户收成接口返回的资料。平台管理员拥有全部权限；公司成员以成员权限为准。
 * @param user 数据库中的用户
 * @param membership 公司成员资料；没有公司时为空
 * @returns 不含密码的用户资料
 */
export function presentUser(user: UserRecord, membership?: MembershipRecord | null): AuthUser {
  const admin = isAdminRole(user.role);
  const owner = membership?.kind === "owner";
  const allow = (flag: boolean) => admin || owner || flag;
  const approvePurchase = allow(Boolean(membership?.canApprovePurchase));
  const approveSales = allow(Boolean(membership?.canApproveSales));
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    enabled: user.enabled,
    canQuery: allow(membership ? membership.canQuery : user.canQuery),
    canInbound: allow(membership ? membership.canInbound : user.canInbound),
    canOutbound: allow(membership ? membership.canOutbound : user.canOutbound),
    canPurchase: allow(membership ? membership.canPurchase : user.canPurchase),
    canSales: allow(membership ? membership.canSales : user.canSales),
    canFinance: allow(membership ? membership.canFinance : user.canFinance),
    canApprove: admin || owner || approvePurchase || approveSales || (!membership && user.canApprove),
    canAdjust: allow(Boolean(membership?.canAdjust)),
    canApprovePurchase: approvePurchase,
    canApproveSales: approveSales,
    canStocktake: allow(Boolean(membership?.canStocktake)),
    canTransfer: allow(Boolean(membership?.canTransfer)),
    canManageOrg: admin || owner || membership?.kind === "admin" || Boolean(membership?.canManageOrg),
    companyId: membership?.company.id ?? null,
    companyName: membership?.company.name ?? null,
    companyExpiresAt: membership?.company.expiresAt.toISOString() ?? null,
    companyGrace: membership ? companyGate(membership.company).grace : false,
    needsCompany: !admin && !membership,
    warehouseIds: membership?.warehouses.map((row) => row.warehouseId) ?? [],
  };
}

/**
 * 读取用户和公司成员。超过宽限的公司会自动停用并拒绝登录。
 * @param prisma 数据库客户端
 * @param userId 用户主键
 */
export async function loadAuthUser(prisma: PrismaService, userId: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { membership: { include: { company: true, warehouses: true } } },
  });
  if (!user || !user.enabled) throw new UnauthorizedException("账号已停用");
  const membership = user.membership;
  if (membership && !isAdminRole(user.role)) {
    const gate = companyGate(membership.company);
    if (gate.pastGrace && membership.company.enabled) {
      await prisma.company.update({ where: { id: membership.company.id }, data: { enabled: false } });
      throw new ForbiddenException("试用已结束并超过一个月宽限，公司已停用");
    }
    if (!gate.usable) throw new ForbiddenException("公司已停用，请联系平台管理员");
  }
  return presentUser(user, membership);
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
    return this.issueAccess(user.id);
  }

  /**
   * 注册一个尚未加入公司的账号。
   * @param input 账号、密码和姓名
   * @returns 访问令牌和用户信息
   */
  async register(input: { username: string; password: string; displayName: string }) {
    const username = input.username.trim();
    const displayName = input.displayName.trim();
    if (username.length < 2 || input.password.length < 6 || !displayName) {
      throw new ForbiddenException("请填写账号、至少 6 位密码和姓名");
    }
    const existing = await this.prisma.user.findUnique({ where: { username } });
    if (existing) throw new ConflictException("账号已存在");
    const user = await this.prisma.user.create({
      data: {
        username,
        displayName,
        role: "viewer",
        enabled: true,
        canQuery: false,
        accounts: {
          create: {
            provider: CREDENTIALS_PROVIDER,
            providerAccountId: username,
            passwordHash: await bcrypt.hash(input.password, 10),
          },
        },
      },
    });
    return this.issueAccess(user.id);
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

    return this.issueAccess(result.id);
  }

  /**
   * 按用户签发访问令牌，并带上公司权限。
   * @param userId 用户主键
   */
  private async issueAccess(userId: string) {
    const user = await loadAuthUser(this.prisma, userId);
    const payload = { sub: user.id, username: user.username, role: user.role, displayName: user.displayName };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user,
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
    return loadAuthUser(this.prisma, payload.sub);
  }
}
