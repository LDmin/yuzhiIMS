import { BadRequestException, Injectable } from "@nestjs/common";
import { AccountCategory, Prisma } from "../generated/prisma/client";
import { requireCompanyId, type TenantScope } from "../company/tenant";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { shanghaiDay } from "./dates";
import { money } from "./money";
import { nextDocNo } from "./numbering";
import { AuditService } from "./audit.service";

export const CHART = [
  { code: "1002", name: "银行存款", category: "asset" },
  { code: "1122", name: "应收账款", category: "asset" },
  { code: "1405", name: "库存商品", category: "asset" },
  { code: "2202", name: "应付账款", category: "liability" },
  { code: "2203", name: "应付暂估", category: "liability" },
  { code: "2221", name: "应交税费", category: "liability" },
  { code: "6001", name: "主营业务收入", category: "income" },
  { code: "6401", name: "主营业务成本", category: "expense" },
  { code: "6402", name: "商品成本差异", category: "expense" },
] as const;

export interface JournalLineInput {
  code: string;
  debit: number;
  credit: number;
}

export interface PostJournalInput {
  companyId: string;
  date: Date;
  sourceType: string;
  sourceId: string;
  memo: string;
  lines: JournalLineInput[];
}

/**
 * 确认目标公司在指定日期所在年月有打开的会计期间。
 */
export async function assertOpenFiscalPeriod(
  tx: Prisma.TransactionClient | PrismaService,
  companyId: string,
  date: Date = new Date(),
) {
  const day = shanghaiDay(date);
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const period = await tx.fiscalPeriod.findUnique({
    where: { companyId_year_month: { companyId, year, month } },
  });
  if (!period || period.status !== "open") throw new BadRequestException("会计期间未打开");
  return period;
}

/**
 * 科目、期间和凭证。业务事件在同一事务里调用过账。
 */
@Injectable()
export class LedgerService {
  /**
   * 注入数据库与审计。
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 补齐小企业常用科目。
   */
  async ensureAccounts(tx: Prisma.TransactionClient | PrismaService = this.prisma) {
    for (const account of CHART) {
      await tx.glAccount.upsert({
        where: { code: account.code },
        create: { code: account.code, name: account.name, category: account.category },
        update: { name: account.name, category: account.category },
      });
    }
  }

  /**
   * 打开本公司一个会计期间。已关闭的期间不能重新打开。
   */
  async openPeriod(year: number, month: number, scope?: TenantScope, actorId?: string) {
    const companyId = requireCompanyId(scope);
    const existing = await this.prisma.fiscalPeriod.findUnique({
      where: { companyId_year_month: { companyId, year, month } },
    });
    if (existing?.status === "closed") throw new BadRequestException("已关闭的期间不能重新打开");
    const row = await this.prisma.fiscalPeriod.upsert({
      where: { companyId_year_month: { companyId, year, month } },
      create: { companyId, year, month, status: "open" },
      update: {},
    });
    await this.audit.write(this.prisma, {
      companyId,
      actorId,
      action: "period.open",
      entityType: "fiscal_period",
      entityId: row.id,
      after: { year, month, status: "open" },
    });
    return row;
  }

  /**
   * 关闭本公司一个会计期间。
   */
  async closePeriod(year: number, month: number, scope?: TenantScope, actorId?: string) {
    const companyId = requireCompanyId(scope);
    const existing = await this.prisma.fiscalPeriod.findUnique({
      where: { companyId_year_month: { companyId, year, month } },
    });
    if (!existing) throw new BadRequestException("会计期间不存在");
    const row = await this.prisma.fiscalPeriod.update({
      where: { id: existing.id },
      data: { status: "closed" },
    });
    await this.audit.write(this.prisma, {
      companyId,
      actorId,
      action: "period.close",
      entityType: "fiscal_period",
      entityId: row.id,
      before: { status: "open" },
      after: { year, month, status: "closed" },
    });
    return row;
  }

  /**
   * 列出本公司会计期间。
   */
  async periods(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.fiscalPeriod.findMany({
      where: { companyId },
      orderBy: [{ year: "desc" }, { month: "desc" }],
    });
    return rows.map((row) => ({ id: row.id, year: row.year, month: row.month, status: row.status }));
  }

  /**
   * 写一张借贷平衡的凭证。期间未打开时拒绝。
   */
  async post(tx: Prisma.TransactionClient, input: PostJournalInput) {
    await this.ensureAccounts(tx);
    const period = await assertOpenFiscalPeriod(tx, input.companyId, input.date);
    const lines = input.lines
      .map((line) => ({ code: line.code, debit: money(line.debit), credit: money(line.credit) }))
      .filter((line) => line.debit !== 0 || line.credit !== 0);
    const debit = money(lines.reduce((sum, line) => sum + line.debit, 0));
    const credit = money(lines.reduce((sum, line) => sum + line.credit, 0));
    if (Math.abs(debit - credit) > 0.001) throw new BadRequestException("凭证借贷不平衡");
    const accounts = await tx.glAccount.findMany({ where: { code: { in: lines.map((line) => line.code) } } });
    const byCode = new Map(accounts.map((account) => [account.code, account.id]));
    for (const line of lines) {
      if (!byCode.has(line.code)) throw new BadRequestException(`科目不存在：${line.code}`);
    }
    return tx.journalEntry.create({
      data: {
        docNo: await nextDocNo(tx, "JV", input.date),
        entryDate: input.date,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        memo: input.memo,
        periodId: period.id,
        lines: {
          create: lines.map((line) => ({
            accountId: byCode.get(line.code)!,
            debit: line.debit,
            credit: line.credit,
          })),
        },
      },
    });
  }

  /**
   * 按原凭证写一张红字凭证。
   */
  async reverse(tx: Prisma.TransactionClient, companyId: string, sourceType: string, sourceId: string, date: Date) {
    const entry = await tx.journalEntry.findUnique({
      where: { sourceType_sourceId: { sourceType, sourceId } },
      include: { lines: { include: { account: true } } },
    });
    if (!entry) return null;
    return this.post(tx, {
      companyId,
      date,
      sourceType: `${sourceType}_reverse`,
      sourceId,
      memo: `红冲 ${entry.docNo}`,
      lines: entry.lines.map((line) => ({
        code: line.account.code,
        debit: num(line.credit),
        credit: num(line.debit),
      })),
    });
  }

  /**
   * 科目余额表。
   */
  async trialBalance() {
    const accounts = await this.prisma.glAccount.findMany({
      orderBy: { code: "asc" },
      include: { lines: true },
    });
    return accounts.map((account) => {
      const debit = money(account.lines.reduce((sum, line) => sum + num(line.debit), 0));
      const credit = money(account.lines.reduce((sum, line) => sum + num(line.credit), 0));
      return { code: account.code, name: account.name, category: account.category, debit, credit };
    });
  }

  /**
   * 资产负债表。利润作为权益，使资产等于负债加权益。
   */
  async balanceSheet() {
    const rows = await this.trialBalance();
    const signed = (category: AccountCategory, debit: number, credit: number) =>
      category === "asset" || category === "expense" ? money(debit - credit) : money(credit - debit);
    const assets = rows
      .filter((row) => row.category === "asset")
      .map((row) => ({ ...row, balance: signed(row.category, row.debit, row.credit) }));
    const liabilities = rows
      .filter((row) => row.category === "liability")
      .map((row) => ({ ...row, balance: signed(row.category, row.debit, row.credit) }));
    const income = rows
      .filter((row) => row.category === "income")
      .reduce((sum, row) => sum + signed(row.category, row.debit, row.credit), 0);
    const expense = rows
      .filter((row) => row.category === "expense")
      .reduce((sum, row) => sum + signed(row.category, row.debit, row.credit), 0);
    const profit = money(income - expense);
    const assetTotal = money(assets.reduce((sum, row) => sum + row.balance, 0));
    const liabilityTotal = money(liabilities.reduce((sum, row) => sum + row.balance, 0));
    return {
      assets,
      liabilities,
      profit,
      assetTotal,
      liabilityTotal,
      balanced: Math.abs(money(assetTotal - liabilityTotal - profit)) < 0.02,
    };
  }

  /**
   * 利润表。
   */
  async incomeStatement() {
    const rows = await this.trialBalance();
    const income = rows
      .filter((row) => row.category === "income")
      .map((row) => ({ code: row.code, name: row.name, amount: money(row.credit - row.debit) }));
    const expense = rows
      .filter((row) => row.category === "expense")
      .map((row) => ({ code: row.code, name: row.name, amount: money(row.debit - row.credit) }));
    const incomeTotal = money(income.reduce((sum, row) => sum + row.amount, 0));
    const expenseTotal = money(expense.reduce((sum, row) => sum + row.amount, 0));
    return { income, expense, incomeTotal, expenseTotal, profit: money(incomeTotal - expenseTotal) };
  }

  /**
   * 最近凭证，只读。
   */
  async journals() {
    const rows = await this.prisma.journalEntry.findMany({
      orderBy: { entryDate: "desc" },
      take: 80,
      include: { lines: { include: { account: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      docNo: row.docNo,
      entryDate: shanghaiDay(row.entryDate),
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      memo: row.memo,
      lines: row.lines.map((line) => ({
        code: line.account.code,
        name: line.account.name,
        debit: num(line.debit),
        credit: num(line.credit),
      })),
    }));
  }
}
