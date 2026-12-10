import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PassportStrategy } from "@nestjs/passport";
import * as bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { ExtractJwt, Strategy } from "passport-jwt";
import { AppRole, isSuperAdmin, isValidPhone, normalizePhone } from "@yuzhi/shared";
import { companyGate } from "../company/tenant";
import { PrismaService } from "../prisma/prisma.module";
import { AuthUser } from "./auth.decorators";

/** 本地手机号密码登录在 accounts 表中的 provider。 */
export const CREDENTIALS_PROVIDER = "credentials";

/** 业务后台跳前台 SSO。 */
export const SSO_PURPOSE_PORTAL = "portal";
/** 平台控制台模拟登录业务后台。 */
export const SSO_PURPOSE_ADMIN = "admin";

const SSO_TTL_MS = 60_000;

type UserRecord = {
  id: string;
  phone: string;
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
  canManageItems: boolean;
  warehouses: Array<{ warehouseId: string }>;
  company: { id: string; name: string; enabled: boolean; expiresAt: Date };
};

/**
 * 把数据库用户收成接口返回的资料。超级管理员不办业务；公司所有者/管理员拥有对应权限。
 */
export function presentUser(user: UserRecord, membership?: MembershipRecord | null): AuthUser {
  const platform = isSuperAdmin(user.role);
  // 超级管理员只管租户，不办进销存；业务权限只来自公司成员身份。
  const companyAdmin = !platform && (membership?.kind === "owner" || membership?.kind === "admin");
  const allow = (flag: boolean) => companyAdmin || flag;
  const approvePurchase = allow(Boolean(membership?.canApprovePurchase));
  const approveSales = allow(Boolean(membership?.canApproveSales));
  return {
    id: user.id,
    phone: user.phone,
    role: user.role,
    displayName: user.displayName,
    enabled: user.enabled,
    canQuery: platform ? false : allow(membership ? membership.canQuery : user.canQuery),
    canInbound: platform ? false : allow(membership ? membership.canInbound : user.canInbound),
    canOutbound: platform ? false : allow(membership ? membership.canOutbound : user.canOutbound),
    canPurchase: platform ? false : allow(membership ? membership.canPurchase : user.canPurchase),
    canSales: platform ? false : allow(membership ? membership.canSales : user.canSales),
    canFinance: platform ? false : allow(membership ? membership.canFinance : user.canFinance),
    canApprove: platform ? false : companyAdmin || approvePurchase || approveSales || (!membership && user.canApprove),
    canAdjust: platform ? false : allow(Boolean(membership?.canAdjust)),
    canApprovePurchase: platform ? false : approvePurchase,
    canApproveSales: platform ? false : approveSales,
    canStocktake: platform ? false : allow(Boolean(membership?.canStocktake)),
    canTransfer: platform ? false : allow(Boolean(membership?.canTransfer)),
    canManageOrg: platform ? false : companyAdmin || Boolean(membership?.canManageOrg),
    canManageItems: platform ? false : companyAdmin || Boolean(membership?.canManageItems),
    companyId: membership?.company.id ?? null,
    companyName: membership?.company.name ?? null,
    companyExpiresAt: membership?.company.expiresAt.toISOString() ?? null,
    companyGrace: membership ? companyGate(membership.company).grace : false,
    needsCompany: !platform && !membership,
    warehouseIds: membership?.warehouses.map((row) => row.warehouseId) ?? [],
  };
}

/**
 * 读取用户和公司成员。超过宽限的公司会自动停用并拒绝登录。
 */
export async function loadAuthUser(prisma: PrismaService, userId: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { membership: { include: { company: true, warehouses: true } } },
  });
  if (!user || !user.enabled) throw new UnauthorizedException("账号已停用");
  const membership = user.membership;
  if (membership && !isSuperAdmin(user.role)) {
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
 * 能否从业务后台发起前台 SSO。
 */
function canIssuePortalSso(user: AuthUser) {
  return !isSuperAdmin(user.role) && (user.canInbound || user.canOutbound || user.canQuery);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /**
   * 用手机号和密码登录。
   */
  async login(phoneRaw: string, password: string) {
    const phone = normalizePhone(phoneRaw);
    if (!isValidPhone(phone)) throw new UnauthorizedException("手机号或密码不正确");
    const account = await this.prisma.account.findUnique({
      where: {
        provider_providerAccountId: {
          provider: CREDENTIALS_PROVIDER,
          providerAccountId: phone,
        },
      },
      include: { user: true },
    });
    if (!account?.passwordHash || !(await bcrypt.compare(password, account.passwordHash))) {
      throw new UnauthorizedException("手机号或密码不正确");
    }
    if (!account.user.enabled) throw new UnauthorizedException("账号已停用");
    return this.issueAccess(account.user.id);
  }

  /**
   * 用手机号注册；注册后需再创建公司，创建者即为公司管理员。
   */
  async register(input: { phone: string; password: string; displayName: string }) {
    const phone = normalizePhone(input.phone);
    const displayName = input.displayName.trim();
    if (!isValidPhone(phone)) throw new BadRequestException("请填写正确的手机号");
    if (input.password.length < 6 || !displayName) throw new BadRequestException("请填写至少 6 位密码和姓名");
    const existing = await this.prisma.user.findUnique({ where: { phone } });
    if (existing) throw new ConflictException("该手机号已注册");
    const user = await this.prisma.user.create({
      data: {
        phone,
        displayName,
        role: "viewer",
        enabled: true,
        canQuery: false,
        accounts: {
          create: {
            provider: CREDENTIALS_PROVIDER,
            providerAccountId: phone,
            passwordHash: await bcrypt.hash(input.password, 10),
          },
        },
      },
    });
    return this.issueAccess(user.id);
  }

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
   * 超级管理员签发一次性票据，以目标业务人员身份打开业务后台。
   */
  async issueAdminSso(_actor: AuthUser, targetUserId: string) {
    const userId = targetUserId.trim();
    if (!userId) throw new BadRequestException("请指定要登录的人员");
    const target = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw new BadRequestException("用户不存在");
    if (!target.enabled) throw new BadRequestException("账号已停用");
    if (isSuperAdmin(target.role)) throw new ForbiddenException("不能模拟超级管理员登录业务后台");

    const code = randomBytes(24).toString("hex");
    await this.prisma.ssoTicket.create({
      data: {
        code,
        userId: target.id,
        purpose: SSO_PURPOSE_ADMIN,
        expiresAt: new Date(Date.now() + SSO_TTL_MS),
      },
    });
    const adminUrl = new URL("/sso", this.adminOrigin());
    adminUrl.searchParams.set("ticket", code);
    return { ticket: code, adminUrl: adminUrl.toString() };
  }

  /**
   * 兑换一次性 SSO 票据（前台 portal 或业务后台 admin）。
   */
  async exchangePortalSso(ticket: string) {
    const code = ticket.trim();
    if (!code) throw new UnauthorizedException("单点登录票据无效");

    const result = await this.prisma.$transaction(async (tx) => {
      const row = await tx.ssoTicket.findUnique({
        where: { code },
        include: { user: true },
      });
      const purposeOk = row?.purpose === SSO_PURPOSE_PORTAL || row?.purpose === SSO_PURPOSE_ADMIN;
      if (!row || !purposeOk || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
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

  private async issueAccess(userId: string) {
    const user = await loadAuthUser(this.prisma, userId);
    const payload = { sub: user.id, phone: user.phone, role: user.role, displayName: user.displayName };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user,
    };
  }

  private portalOrigin() {
    const configured = this.config.get<string>("WEB_ORIGIN")?.trim();
    if (configured) return configured.replace(/\/$/, "");
    const port = this.config.get<string>("WEB_PORT")?.trim() || "5174";
    return `http://127.0.0.1:${port}`;
  }

  private adminOrigin() {
    const configured = this.config.get<string>("ADMIN_ORIGIN")?.trim();
    if (configured) return configured.replace(/\/$/, "");
    const port = this.config.get<string>("ADMIN_PORT")?.trim() || "5173";
    return `http://127.0.0.1:${port}`;
  }
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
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

  async validate(payload: { sub: string }): Promise<AuthUser> {
    return loadAuthUser(this.prisma, payload.sub);
  }
}
