import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { ForbiddenException } from "@nestjs/common";
import { loadRootEnv } from "../common/load-env";
import { createPrismaClient } from "../prisma/create-client";
import { CompanyService } from "./company.service";

loadRootEnv();
process.env.DATABASE_URL = process.env.DATABASE_URL?.includes("yuzhi_test")
  ? process.env.DATABASE_URL
  : "postgresql://root:password@127.0.0.1:5432/yuzhi_test";

const prisma = createPrismaClient();
const companies = new CompanyService(prisma as never);

async function reset() {
  await prisma.auditLog.deleteMany();
  await prisma.pickListLine.deleteMany();
  await prisma.pickList.deleteMany();
  await prisma.stocktakeLine.deleteMany();
  await prisma.stocktake.deleteMany();
  await prisma.journalLine.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.fiscalPeriod.deleteMany();
  await prisma.glAccount.deleteMany();
  await prisma.paymentAllocation.deleteMany();
  await prisma.receiptAllocation.deleteMany();
  await prisma.supplierPayment.deleteMany();
  await prisma.customerReceipt.deleteMany();
  await prisma.purchaseInvoiceLine.deleteMany();
  await prisma.salesInvoiceLine.deleteMany();
  await prisma.purchaseInvoice.deleteMany();
  await prisma.salesInvoice.deleteMany();
  await prisma.stockReturnLine.deleteMany();
  await prisma.stockReturn.deleteMany();
  await prisma.transferOrderLine.deleteMany();
  await prisma.transferOrder.deleteMany();
  await prisma.purchaseOrderLine.deleteMany();
  await prisma.salesOrderLine.deleteMany();
  await prisma.purchaseOrder.deleteMany();
  await prisma.salesOrder.deleteMany();
  await prisma.docSequence.deleteMany();
  await prisma.inventoryTransaction.deleteMany();
  await prisma.stockDocumentLine.deleteMany();
  await prisma.stockDocument.deleteMany();
  await prisma.inventoryLocationBalance.deleteMany();
  await prisma.inventoryBalance.deleteMany();
  await prisma.demandPeriod.deleteMany();
  await prisma.planningPolicy.deleteMany();
  await prisma.itemSupplier.deleteMany();
  await prisma.item.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.warehouseLocation.deleteMany();
  await prisma.warehouseRack.deleteMany();
  await prisma.warehouseZone.deleteMany();
  await prisma.warehouseLayout.deleteMany();
  await prisma.memberWarehouse.deleteMany();
  await prisma.companyMember.deleteMany();
  await prisma.department.deleteMany();
  await prisma.warehouse.deleteMany();
  await prisma.company.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();
}

async function seedOwner(phone = "13800003333") {
  const company = await prisma.company.create({
    data: {
      code: "ORG1",
      name: "组织测试公司",
      plan: "trial",
      enabled: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    },
  });
  const owner = await prisma.user.create({
    data: {
      phone,
      displayName: "所有者",
      role: "viewer",
      canQuery: true,
      accounts: {
        create: { provider: "credentials", providerAccountId: phone, passwordHash: "x" },
      },
    },
  });
  const membership = await prisma.companyMember.create({
    data: {
      companyId: company.id,
      userId: owner.id,
      kind: "owner",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canPurchase: true,
      canSales: true,
      canFinance: true,
      canManageOrg: true,
    },
  });
  const warehouse = await prisma.warehouse.create({
    data: { companyId: company.id, code: "WH-1", name: "一号仓" },
  });
  return { company, owner, membership, warehouse };
}

describe("Company org flow", () => {
  before(async () => {
    await prisma.$connect();
  });

  after(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await reset();
  });

  it("部门树可挂上下级，禁止挂到自身下级，删除前需清空子部门与人员", async () => {
    const { owner } = await seedOwner();
    const root = await companies.createDepartment(owner.id, { code: "001", name: "总经理" });
    const child = await companies.createDepartment(owner.id, { code: "011", name: "销售部", parentId: root.id });
    assert.equal(child.parentId, root.id);

    await assert.rejects(
      () => companies.updateDepartment(owner.id, root.id, { parentId: child.id }),
      /不能将部门挂到自己的下级下/,
    );

    await assert.rejects(() => companies.deleteDepartment(owner.id, root.id), /请先删除或移走下级部门/);

    const member = await companies.createMember(owner.id, {
      phone: "13800004444",
      password: "pass1234",
      displayName: "销售员",
      kind: "member",
      departmentId: child.id,
      canQuery: true,
      canSales: true,
    });
    assert.equal(member.departmentId, child.id);
    await assert.rejects(() => companies.deleteDepartment(owner.id, child.id), /部门下还有人员/);

    await companies.updateMember(owner.id, member.id, { departmentId: "" });
    await companies.deleteDepartment(owner.id, child.id);
    await companies.deleteDepartment(owner.id, root.id);
    const rows = await companies.listDepartments(owner.id);
    assert.equal(rows.length, 0);
  });

  it("无组织权限不能管部门人员；所有者可改部门且身份保持 owner", async () => {
    const { owner, membership, warehouse } = await seedOwner("13800005555");
    const dept = await companies.createDepartment(owner.id, { code: "D1", name: "运营" });
    const staff = await companies.createMember(owner.id, {
      phone: "13800006666",
      password: "pass1234",
      displayName: "普通成员",
      kind: "member",
      canQuery: true,
    });

    await assert.rejects(() => companies.listDepartments(staff.user.id), (error: unknown) => error instanceof ForbiddenException);

    const updated = await companies.updateMember(owner.id, membership.id, {
      departmentId: dept.id,
      warehouseIds: [warehouse.id],
      kind: "member",
    });
    assert.equal(updated.kind, "owner");
    assert.equal(updated.departmentId, dept.id);
    assert.equal(updated.warehouseIds.length, 1);
    assert.equal(updated.canManageOrg, true);
  });
});
