import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { assertTenantCompany, requireCompanyId, type TenantScope } from "../company/tenant";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { AuditService } from "./audit.service";
import { addDays, daysBetween, shanghaiDay } from "./dates";
import { LedgerService } from "./ledger.service";
import { money, movingAverage, unitCostOf } from "./money";
import { nextDocNo } from "./numbering";

/**
 * 应收应付：发票、收付款核销和账龄。
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /**
   * 采购发票：勾选已入库未开票行。
   * @param supplierCode 供应商编码
   * @param lines 入库明细与开票数量、单价
   * @param invoiceDate 发票日期
   * @returns 发票
   */
  async createPurchaseInvoice(
    supplierCode: string,
    lines: Array<{ stockLineId: string; qty: number; price?: number }>,
    invoiceDate = new Date(),
    scope?: TenantScope,
  ) {
    if (!lines.length) throw new BadRequestException("至少需要一行明细");
    const companyId = requireCompanyId(scope);
    const supplier = await this.prisma.supplier.findUnique({
      where: { companyId_code: { companyId, code: supplierCode } },
    });
    if (!supplier) throw new NotFoundException("供应商不存在");

    return this.prisma.$transaction(async (tx) => {
      let subtotal = 0;
      let tax = 0;
      const created = [];
      for (const line of lines) {
        const stockLine = await tx.stockDocumentLine.findUnique({
          where: { id: line.stockLineId },
          include: { document: true, item: true },
        });
        if (!stockLine || stockLine.document.sourceType !== "purchase_receipt") {
          throw new BadRequestException("只能对采购入库明细开票");
        }
        if (!stockLine.document.sourceId) throw new BadRequestException("入库明细不属于该供应商");
        const order = await tx.purchaseOrder.findUnique({
          where: { id: stockLine.document.sourceId },
          include: { warehouse: true },
        });
        if (!order || order.warehouse.companyId !== companyId || order.supplierId !== supplier.id) {
          throw new BadRequestException("入库明细不属于该供应商");
        }
        const open = num(stockLine.qty) - num(stockLine.invoicedQty) - num(stockLine.returnedQty);
        if (line.qty <= 0 || line.qty > open + 1e-9) throw new BadRequestException("开票数量不合法");
        const price = line.price ?? num(stockLine.price);
        const taxRate = num(stockLine.taxRate);
        const lineSub = money(line.qty * price);
        const lineTax = money(lineSub * taxRate);
        subtotal = money(subtotal + lineSub);
        tax = money(tax + lineTax);
        created.push({ stockLine, qty: line.qty, price, taxRate, lineSub });
        await tx.stockDocumentLine.update({
          where: { id: stockLine.id },
          data: { invoicedQty: num(stockLine.invoicedQty) + line.qty },
        });

        const estimate = num(stockLine.price);
        if (Math.abs(price - estimate) > 0.0001) {
          const balance = await tx.inventoryBalance.findUnique({
            where: {
              warehouseId_itemId: {
                warehouseId: stockLine.document.warehouseId,
                itemId: stockLine.itemId,
              },
            },
          });
          const onHand = num(balance?.onHand);
          const diff = money((price - estimate) * line.qty);
          if (onHand > 1e-9) {
            const next = movingAverage(onHand, num(stockLine.item.unitCost), 0, 0);
            const adjusted = unitCostOf(num(stockLine.item.unitCost) + diff / onHand);
            await tx.item.update({ where: { id: stockLine.itemId }, data: { unitCost: adjusted } });
            void next;
          }
        }
      }

      const total = money(subtotal + tax);
      const dueDate = new Date(`${addDays(shanghaiDay(invoiceDate), supplier.paymentTermDays)}T00:00:00.000Z`);
      const invoice = await tx.purchaseInvoice.create({
        data: {
          docNo: await nextDocNo(tx, "PI"),
          supplierId: supplier.id,
          invoiceDate,
          dueDate,
          subtotal,
          tax,
          total,
          status: "open",
          lines: {
            create: created.map((row) => ({
              stockLineId: row.stockLine.id,
              qty: row.qty,
              price: row.price,
              taxRate: row.taxRate,
            })),
          },
        },
      });

      await this.ledger.post(tx, {
        companyId,
        date: invoiceDate,
        sourceType: "purchase_invoice",
        sourceId: invoice.id,
        memo: `采购发票 ${invoice.docNo}`,
        lines: [
          { code: "2203", debit: subtotal, credit: 0 },
          { code: "2221", debit: tax, credit: 0 },
          { code: "2202", debit: 0, credit: total },
        ],
      });

      const full = await tx.purchaseInvoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { supplier: true, lines: true },
      });
      return {
        id: full.id,
        docNo: full.docNo,
        status: full.status,
        supplier: { code: full.supplier.code, name: full.supplier.name },
        subtotal: num(full.subtotal),
        tax: num(full.tax),
        total: num(full.total),
        paid: num(full.paid),
        invoiceDate: shanghaiDay(full.invoiceDate),
        dueDate: shanghaiDay(full.dueDate),
        lines: full.lines.map((line) => ({
          id: line.id,
          stockLineId: line.stockLineId,
          qty: num(line.qty),
          price: num(line.price),
          taxRate: num(line.taxRate),
        })),
      };
    });
  }

  /**
   * 销售发票：勾选已出库未开票行。
   * @param customerCode 客户编码
   * @param lines 出库明细与开票数量、单价
   * @param invoiceDate 发票日期
   * @returns 发票
   */
  async createSalesInvoice(
    customerCode: string,
    lines: Array<{ stockLineId: string; qty: number; price?: number }>,
    invoiceDate = new Date(),
    scope?: TenantScope,
  ) {
    if (!lines.length) throw new BadRequestException("至少需要一行明细");
    const companyId = requireCompanyId(scope);
    const customer = await this.prisma.customer.findUnique({
      where: { companyId_code: { companyId, code: customerCode } },
    });
    if (!customer) throw new NotFoundException("客户不存在");

    return this.prisma.$transaction(async (tx) => {
      let subtotal = 0;
      let tax = 0;
      const created = [];
      for (const line of lines) {
        const stockLine = await tx.stockDocumentLine.findUnique({
          where: { id: line.stockLineId },
          include: { document: true },
        });
        if (!stockLine || stockLine.document.sourceType !== "sales_delivery") {
          throw new BadRequestException("只能对销售出库明细开票");
        }
        if (!stockLine.document.sourceId) throw new BadRequestException("出库明细不属于该客户");
        const order = await tx.salesOrder.findUnique({
          where: { id: stockLine.document.sourceId },
          include: { warehouse: true },
        });
        if (!order || order.warehouse.companyId !== companyId || order.customerId !== customer.id) {
          throw new BadRequestException("出库明细不属于该客户");
        }
        const open = num(stockLine.qty) - num(stockLine.invoicedQty) - num(stockLine.returnedQty);
        if (line.qty <= 0 || line.qty > open + 1e-9) throw new BadRequestException("开票数量不合法");
        const price = line.price ?? num(stockLine.price);
        const taxRate = num(stockLine.taxRate);
        const lineSub = money(line.qty * price);
        const lineTax = money(lineSub * taxRate);
        subtotal = money(subtotal + lineSub);
        tax = money(tax + lineTax);
        created.push({ stockLine, qty: line.qty, price, taxRate });
        await tx.stockDocumentLine.update({
          where: { id: stockLine.id },
          data: { invoicedQty: num(stockLine.invoicedQty) + line.qty },
        });
      }

      const total = money(subtotal + tax);
      const dueDate = new Date(`${addDays(shanghaiDay(invoiceDate), customer.paymentTermDays)}T00:00:00.000Z`);
      const invoice = await tx.salesInvoice.create({
        data: {
          docNo: await nextDocNo(tx, "SI"),
          customerId: customer.id,
          invoiceDate,
          dueDate,
          subtotal,
          tax,
          total,
          status: "open",
          lines: {
            create: created.map((row) => ({
              stockLineId: row.stockLine.id,
              qty: row.qty,
              price: row.price,
              taxRate: row.taxRate,
            })),
          },
        },
      });

      await this.ledger.post(tx, {
        companyId,
        date: invoiceDate,
        sourceType: "sales_invoice",
        sourceId: invoice.id,
        memo: `销售发票 ${invoice.docNo}`,
        lines: [
          { code: "1122", debit: total, credit: 0 },
          { code: "6001", debit: 0, credit: subtotal },
          { code: "2221", debit: 0, credit: tax },
        ],
      });

      const full = await tx.salesInvoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { customer: true, lines: true },
      });
      return {
        id: full.id,
        docNo: full.docNo,
        status: full.status,
        customer: { code: full.customer.code, name: full.customer.name },
        subtotal: num(full.subtotal),
        tax: num(full.tax),
        total: num(full.total),
        paid: num(full.paid),
        invoiceDate: shanghaiDay(full.invoiceDate),
        dueDate: shanghaiDay(full.dueDate),
        lines: full.lines.map((line) => ({
          id: line.id,
          stockLineId: line.stockLineId,
          qty: num(line.qty),
          price: num(line.price),
          taxRate: num(line.taxRate),
        })),
      };
    });
  }

  /**
   * 付款并核销采购发票。
   * @param supplierCode 供应商编码
   * @param amount 付款金额
   * @param allocations 发票核销
   * @param payDate 付款日期
   * @returns 付款单
   */
  async paySupplier(
    supplierCode: string,
    amount: number,
    allocations: Array<{ invoiceId: string; amount: number }>,
    payDate = new Date(),
    scope?: TenantScope,
  ) {
    const companyId = requireCompanyId(scope);
    const supplier = await this.prisma.supplier.findUnique({
      where: { companyId_code: { companyId, code: supplierCode } },
    });
    if (!supplier) throw new NotFoundException("供应商不存在");
    if (amount <= 0) throw new BadRequestException("付款金额必须大于 0");
    const allocated = money(allocations.reduce((sum, row) => sum + row.amount, 0));
    if (Math.abs(allocated - amount) > 0.001) throw new BadRequestException("核销合计必须等于付款金额");

    return this.prisma.$transaction(async (tx) => {
      for (const row of allocations) {
        const invoice = await tx.purchaseInvoice.findUnique({ where: { id: row.invoiceId } });
        if (!invoice || invoice.supplierId !== supplier.id) throw new NotFoundException("应付发票不存在");
        if (invoice.status === "voided") throw new BadRequestException("已作废发票不能核销");
        const open = num(invoice.total) - num(invoice.paid);
        if (row.amount <= 0 || row.amount > open + 0.001) throw new BadRequestException("核销金额不合法");
        const paid = money(num(invoice.paid) + row.amount);
        await tx.purchaseInvoice.update({
          where: { id: invoice.id },
          data: {
            paid,
            status: paid + 0.001 >= num(invoice.total) ? "paid" : "partial",
          },
        });
      }
      const payment = await tx.supplierPayment.create({
        data: {
          docNo: await nextDocNo(tx, "SP"),
          supplierId: supplier.id,
          payDate,
          amount,
          allocations: { create: allocations },
        },
      });
      await this.ledger.post(tx, {
        companyId,
        date: payDate,
        sourceType: "supplier_payment",
        sourceId: payment.id,
        memo: `付款 ${payment.docNo}`,
        lines: [
          { code: "2202", debit: amount, credit: 0 },
          { code: "1002", debit: 0, credit: amount },
        ],
      });
      return {
        id: payment.id,
        docNo: payment.docNo,
        amount,
        allocations,
      };
    });
  }

  /**
   * 收款并核销销售发票。
   * @param customerCode 客户编码
   * @param amount 收款金额
   * @param allocations 发票核销
   * @param receiptDate 收款日期
   * @returns 收款单
   */
  async receiveCustomer(
    customerCode: string,
    amount: number,
    allocations: Array<{ invoiceId: string; amount: number }>,
    receiptDate = new Date(),
    scope?: TenantScope,
  ) {
    const companyId = requireCompanyId(scope);
    const customer = await this.prisma.customer.findUnique({
      where: { companyId_code: { companyId, code: customerCode } },
    });
    if (!customer) throw new NotFoundException("客户不存在");
    if (amount <= 0) throw new BadRequestException("收款金额必须大于 0");
    const allocated = money(allocations.reduce((sum, row) => sum + row.amount, 0));
    if (Math.abs(allocated - amount) > 0.001) throw new BadRequestException("核销合计必须等于收款金额");

    return this.prisma.$transaction(async (tx) => {
      for (const row of allocations) {
        const invoice = await tx.salesInvoice.findUnique({ where: { id: row.invoiceId } });
        if (!invoice || invoice.customerId !== customer.id) throw new NotFoundException("应收发票不存在");
        if (invoice.status === "voided") throw new BadRequestException("已作废发票不能核销");
        const open = num(invoice.total) - num(invoice.paid);
        if (row.amount <= 0 || row.amount > open + 0.001) throw new BadRequestException("核销金额不合法");
        const paid = money(num(invoice.paid) + row.amount);
        await tx.salesInvoice.update({
          where: { id: invoice.id },
          data: {
            paid,
            status: paid + 0.001 >= num(invoice.total) ? "paid" : "partial",
          },
        });
      }
      const receipt = await tx.customerReceipt.create({
        data: {
          docNo: await nextDocNo(tx, "CR"),
          customerId: customer.id,
          receiptDate,
          amount,
          allocations: { create: allocations },
        },
      });
      await this.ledger.post(tx, {
        companyId,
        date: receiptDate,
        sourceType: "customer_receipt",
        sourceId: receipt.id,
        memo: `收款 ${receipt.docNo}`,
        lines: [
          { code: "1002", debit: amount, credit: 0 },
          { code: "1122", debit: 0, credit: amount },
        ],
      });
      return {
        id: receipt.id,
        docNo: receipt.docNo,
        amount,
        allocations,
      };
    });
  }

  /**
   * 客户账龄。从发票日期起按账期计算逾期天数。
   * @returns 未核销应收
   */
  async customerAging(scope?: TenantScope, asOf = new Date()) {
    const companyId = requireCompanyId(scope);
    const today = shanghaiDay(asOf);
    const rows = await this.prisma.salesInvoice.findMany({
      where: { status: { in: ["open", "partial"] }, customer: { companyId } },
      include: { customer: true },
      orderBy: { invoiceDate: "asc" },
    });
    return rows.map((row) => {
      const open = money(num(row.total) - num(row.paid));
      const due = shanghaiDay(row.dueDate);
      const overdueDays = Math.max(0, daysBetween(today, due));
      return {
        invoiceId: row.id,
        docNo: row.docNo,
        customer: { code: row.customer.code, name: row.customer.name },
        open,
        dueDate: due,
        overdueDays,
        paymentTermDays: row.customer.paymentTermDays,
      };
    });
  }

  /**
   * 供应商账龄。
   * @returns 未核销应付
   */
  async supplierAging(scope?: TenantScope, asOf = new Date()) {
    const companyId = requireCompanyId(scope);
    const today = shanghaiDay(asOf);
    const rows = await this.prisma.purchaseInvoice.findMany({
      where: { status: { in: ["open", "partial"] }, supplier: { companyId } },
      include: { supplier: true },
      orderBy: { invoiceDate: "asc" },
    });
    return rows.map((row) => {
      const open = money(num(row.total) - num(row.paid));
      const due = shanghaiDay(row.dueDate);
      const overdueDays = Math.max(0, daysBetween(today, due));
      return {
        invoiceId: row.id,
        docNo: row.docNo,
        supplier: { code: row.supplier.code, name: row.supplier.name },
        open,
        dueDate: due,
        overdueDays,
        paymentTermDays: row.supplier.paymentTermDays,
      };
    });
  }

  /**
   * 可开采购发票的入库行：已入库未退完且未开完票。
   * @returns 待开票行
   */
  async uninvoicedPurchases(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.stockDocumentLine.findMany({
      where: { document: { sourceType: "purchase_receipt", type: "inbound", warehouse: { companyId } } },
      include: {
        item: true,
        document: { include: { warehouse: true } },
      },
      orderBy: { document: { createdAt: "desc" } },
      take: 200,
    });
    const sourceIds = [...new Set(rows.map((row) => row.document.sourceId).filter((id): id is string => Boolean(id)))];
    const orders = sourceIds.length
      ? await this.prisma.purchaseOrder.findMany({
          where: { id: { in: sourceIds }, warehouse: { companyId } },
          include: { supplier: true },
        })
      : [];
    const partnerByOrder = new Map(orders.map((order) => [order.id, order.supplier.code]));
    return rows
      .map((row) => {
        const open = num(row.qty) - num(row.invoicedQty) - num(row.returnedQty);
        return {
          stockLineId: row.id,
          docNo: row.document.docNo,
          warehouseCode: row.document.warehouse.code,
          partnerCode: partnerByOrder.get(row.document.sourceId ?? "") ?? "",
          sku: row.item.sku,
          name: row.item.name,
          openQty: open,
          price: num(row.price),
          taxRate: num(row.taxRate),
        };
      })
      .filter((row) => row.openQty > 1e-9);
  }

  /**
   * 可开销售发票的出库行。
   * @returns 待开票行
   */
  async uninvoicedSales(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.stockDocumentLine.findMany({
      where: { document: { sourceType: "sales_delivery", type: "outbound", warehouse: { companyId } } },
      include: {
        item: true,
        document: { include: { warehouse: true } },
      },
      orderBy: { document: { createdAt: "desc" } },
      take: 200,
    });
    const sourceIds = [...new Set(rows.map((row) => row.document.sourceId).filter((id): id is string => Boolean(id)))];
    const orders = sourceIds.length
      ? await this.prisma.salesOrder.findMany({
          where: { id: { in: sourceIds }, warehouse: { companyId } },
          include: { customer: true },
        })
      : [];
    const partnerByOrder = new Map(orders.map((order) => [order.id, order.customer.code]));
    return rows
      .map((row) => {
        const open = num(row.qty) - num(row.invoicedQty) - num(row.returnedQty);
        return {
          stockLineId: row.id,
          docNo: row.document.docNo,
          warehouseCode: row.document.warehouse.code,
          partnerCode: partnerByOrder.get(row.document.sourceId ?? "") ?? "",
          sku: row.item.sku,
          name: row.item.name,
          openQty: open,
          price: num(row.price),
          taxRate: num(row.taxRate),
        };
      })
      .filter((row) => row.openQty > 1e-9);
  }

  /**
   * 可退货的采购入库行。
   * @returns 可退货行
   */
  async returnablePurchases(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.stockDocumentLine.findMany({
      where: { document: { sourceType: "purchase_receipt", type: "inbound", warehouse: { companyId } } },
      include: { item: true, document: true },
      orderBy: { document: { createdAt: "desc" } },
      take: 200,
    });
    return rows
      .map((row) => {
        const open = num(row.qty) - num(row.returnedQty);
        return {
          stockLineId: row.id,
          stockDocumentId: row.documentId,
          docNo: row.document.docNo,
          createdAt: row.document.createdAt.toISOString(),
          sku: row.item.sku,
          name: row.item.name,
          openQty: open,
          price: num(row.price),
        };
      })
      .filter((row) => row.openQty > 1e-9);
  }

  /**
   * 可退货的销售出库行。
   * @returns 可退货行
   */
  async returnableSales(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.stockDocumentLine.findMany({
      where: { document: { sourceType: "sales_delivery", type: "outbound", warehouse: { companyId } } },
      include: { item: true, document: true },
      orderBy: { document: { createdAt: "desc" } },
      take: 200,
    });
    return rows
      .map((row) => {
        const open = num(row.qty) - num(row.returnedQty);
        return {
          stockLineId: row.id,
          stockDocumentId: row.documentId,
          docNo: row.document.docNo,
          createdAt: row.document.createdAt.toISOString(),
          sku: row.item.sku,
          name: row.item.name,
          openQty: open,
          price: num(row.price),
        };
      })
      .filter((row) => row.openQty > 1e-9);
  }

  /**
   * 列出采购发票。
   * @returns 发票列表
   */
  async listPurchaseInvoices(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.purchaseInvoice.findMany({
      where: { supplier: { companyId } },
      orderBy: { invoiceDate: "desc" },
      include: { supplier: true },
    });
    return rows.map((row) => ({
      id: row.id,
      docNo: row.docNo,
      status: row.status,
      supplier: { code: row.supplier.code, name: row.supplier.name },
      subtotal: num(row.subtotal),
      tax: num(row.tax),
      total: num(row.total),
      paid: num(row.paid),
      open: money(num(row.total) - num(row.paid)),
      invoiceDate: shanghaiDay(row.invoiceDate),
      dueDate: shanghaiDay(row.dueDate),
    }));
  }

  /**
   * 列出销售发票。
   * @returns 发票列表
   */
  async listSalesInvoices(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.salesInvoice.findMany({
      where: { customer: { companyId } },
      orderBy: { invoiceDate: "desc" },
      include: { customer: true },
    });
    return rows.map((row) => ({
      id: row.id,
      docNo: row.docNo,
      status: row.status,
      customer: { code: row.customer.code, name: row.customer.name },
      subtotal: num(row.subtotal),
      tax: num(row.tax),
      total: num(row.total),
      paid: num(row.paid),
      open: money(num(row.total) - num(row.paid)),
      invoiceDate: shanghaiDay(row.invoiceDate),
      dueDate: shanghaiDay(row.dueDate),
    }));
  }

  /**
   * 作废未核销的采购发票，并红冲对应凭证、回退已开票数量。
   * @param id 发票主键
   * @returns 作废后的发票摘要
   */
  async voidPurchaseInvoice(id: string, scope?: TenantScope, actorId?: string) {
    return this.voidInvoice("purchase", id, scope, actorId);
  }

  /**
   * 作废未核销的销售发票，并红冲对应凭证、回退已开票数量。
   */
  async voidSalesInvoice(id: string, scope?: TenantScope, actorId?: string) {
    return this.voidInvoice("sales", id, scope, actorId);
  }

  private async voidInvoice(kind: "purchase" | "sales", id: string, scope?: TenantScope, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      if (kind === "purchase") {
        const invoice = await tx.purchaseInvoice.findUnique({ where: { id }, include: { lines: true, supplier: true } });
        if (!invoice) throw new NotFoundException("采购发票不存在");
        assertTenantCompany(scope, invoice.supplier.companyId);
        this.assertVoidable(invoice.status, num(invoice.paid));
        await this.releaseInvoicedQty(tx, invoice.lines);
        await this.ledger.reverse(tx, invoice.supplier.companyId, "purchase_invoice", invoice.id, new Date());
        const updated = await tx.purchaseInvoice.update({ where: { id }, data: { status: "voided" } });
        await this.audit.write(tx, {
          companyId: invoice.supplier.companyId,
          actorId,
          action: "void",
          entityType: "purchase_invoice",
          entityId: id,
          before: { status: invoice.status },
          after: { status: "voided", docNo: updated.docNo },
        });
        return { id: updated.id, docNo: updated.docNo, status: updated.status };
      }
      const invoice = await tx.salesInvoice.findUnique({ where: { id }, include: { lines: true, customer: true } });
      if (!invoice) throw new NotFoundException("销售发票不存在");
      assertTenantCompany(scope, invoice.customer.companyId);
      this.assertVoidable(invoice.status, num(invoice.paid));
      await this.releaseInvoicedQty(tx, invoice.lines);
      await this.ledger.reverse(tx, invoice.customer.companyId, "sales_invoice", invoice.id, new Date());
      const updated = await tx.salesInvoice.update({ where: { id }, data: { status: "voided" } });
      await this.audit.write(tx, {
        companyId: invoice.customer.companyId,
        actorId,
        action: "void",
        entityType: "sales_invoice",
        entityId: id,
        before: { status: invoice.status },
        after: { status: "voided", docNo: updated.docNo },
      });
      return { id: updated.id, docNo: updated.docNo, status: updated.status };
    });
  }

  private assertVoidable(status: string, paid: number) {
    if (status === "voided") throw new BadRequestException("发票已作废");
    if (status !== "open" || paid > 0.001) throw new BadRequestException("只有未核销的发票可以作废");
  }

  private async releaseInvoicedQty(
    tx: Prisma.TransactionClient,
    lines: Array<{ stockLineId: string; qty: Prisma.Decimal | number }>,
  ) {
    for (const line of lines) {
      const stock = await tx.stockDocumentLine.findUnique({ where: { id: line.stockLineId } });
      if (!stock) continue;
      await tx.stockDocumentLine.update({
        where: { id: stock.id },
        data: { invoicedQty: Math.max(0, num(stock.invoicedQty) - num(line.qty)) },
      });
    }
  }

}
