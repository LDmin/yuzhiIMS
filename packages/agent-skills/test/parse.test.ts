import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSkillMarkdown } from "../src/parse";

describe("parseSkillMarkdown", () => {
  it("parses Agent Skills frontmatter", () => {
    const raw = `---
name: demo-outbound
description: >
  Demo outbound skill.
metadata:
  channel: admin
  triggers: 出库,outbound
allowed-tools: search_items create_outbound
---

# Body

Call create_outbound.
`;
    const skill = parseSkillMarkdown(raw, "demo-outbound", "/tmp/demo-outbound");
    assert.ok(skill);
    assert.equal(skill.name, "demo-outbound");
    assert.match(skill.description, /Demo outbound/);
    assert.equal(skill.metadata.channel, "admin");
    assert.deepEqual(skill.triggers, ["出库", "outbound"]);
    assert.deepEqual(skill.allowedTools, ["search_items", "create_outbound"]);
    assert.equal(skill.dirPath, "/tmp/demo-outbound");
    assert.match(skill.body, /create_outbound/);
  });

  it("omits channel in metadata when frontmatter has none", () => {
    const raw = `---
name: plain
description: A plain skill
---

Body only.
`;
    const skill = parseSkillMarkdown(raw, "plain");
    assert.ok(skill);
    assert.equal(skill.metadata.channel, undefined);
    assert.deepEqual(skill.triggers, []);
  });

  it("rejects name mismatch with directory", () => {
    const raw = `---
name: other
description: x
---

y
`;
    assert.equal(parseSkillMarkdown(raw, "plain"), null);
  });
});
