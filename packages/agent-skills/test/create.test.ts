import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createSkills, peekCatalog, peekMatchedSkills } from "../src/create";
import type { SkillFilter } from "../src/types";

const fixturesRoot = join(__dirname, "fixtures");

const adminOnly: SkillFilter = (skill) => {
  const ch = skill.metadata.channel?.trim();
  if (!ch) return true;
  return ch === "admin";
};

const portalOnly: SkillFilter = (skill) => {
  const ch = skill.metadata.channel?.trim();
  if (!ch) return true;
  return ch === "portal";
};

describe("createSkills", () => {
  it("compose 始终带目录，命中触发词时再带全文", () => {
    const skills = createSkills({
      roots: fixturesRoot,
      catalogIntro: "可用技能：",
      skillHeading: (name) => `## 技能：${name}`,
    });

    const withBody = skills.compose("基础提示", "TEE 出库 3", adminOnly);
    assert.match(withBody, /基础提示/);
    assert.match(withBody, /可用技能：/);
    assert.match(withBody, /demo-outbound/);
    assert.match(withBody, /## 技能：demo-outbound/);
    assert.match(withBody, /adjust_stock/);

    const withoutBody = skills.compose("基础提示", "list orders", adminOnly);
    assert.match(withoutBody, /可用技能：/);
    assert.doesNotMatch(withoutBody, /## 技能：demo-outbound/);
  });

  it("用 filter 决定目录与命中", () => {
    const skills = createSkills({ roots: fixturesRoot, cache: false });
    assert.ok(skills.list().some((skill) => skill.name === "demo-outbound"));
    assert.equal(peekMatchedSkills(skills, "JEAN-Blue 出库 10", adminOnly).map((s) => s.name).join(), "demo-outbound");
    assert.equal(peekMatchedSkills(skills, "JEAN-Blue 出库 10", portalOnly).length, 0);
    assert.equal(peekMatchedSkills(skills, "check stock", adminOnly).length, 0);
    assert.match(peekCatalog(skills, adminOnly, "目录："), /demo-outbound/);
    assert.doesNotMatch(peekCatalog(skills, portalOnly, "目录："), /demo-outbound/);
  });

  it("reload 后重新读盘", () => {
    const skills = createSkills({ roots: fixturesRoot, cache: true });
    const first = skills.list();
    const second = skills.list();
    assert.equal(first, second);
    skills.reload();
    const third = skills.list();
    assert.notEqual(first, third);
    assert.deepEqual(
      first.map((s) => s.name),
      third.map((s) => s.name),
    );
  });
});
