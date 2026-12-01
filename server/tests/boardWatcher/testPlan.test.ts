import assert from "node:assert/strict";
import { test } from "node:test";
import { isTestPlan, testPlanStatus } from "../../services/boardWatcher/testPlan.js";

const SCENARIOS = `**Test URLs**

http://preview.example.com/

**Cenários de teste**

1. Renewal line on the home cards
Passos: open the home page at 1440 px.
Esperado: the three cards show the renewal line.

2. Mobile
Passos: open the home page at 360 px.`;

void test("a bold 'Cenários de teste' heading followed by numbered scenarios is a plan", () => {
  assert.equal(isTestPlan(SCENARIOS), true);
});

void test("headings ignore case and accents", () => {
  assert.equal(isTestPlan("## CENARIOS DE TESTE\n- open the page"), true);
});

void test("each heading word also matches its plural", () => {
  assert.equal(isTestPlan("Cenários de testes:\n1. Em todas as páginas\n- O H1 bate"), true);
  assert.equal(isTestPlan("Cenário de teste\n- open the page"), true);
});

void test("a heading only counts at the start of a line", () => {
  assert.equal(isTestPlan("We still need cenários de teste here.\n- something else"), false);
});

void test("custom headings replace the default ones", () => {
  assert.equal(isTestPlan(SCENARIOS, ["QA steps"]), false);
  assert.equal(isTestPlan("QA steps:\n1. open the page", ["QA steps"]), true);
});

void test("a report after the plan marks it tested", () => {
  const status = testPlanStatus([
    { id: "1", authorId: "a", body: SCENARIOS, created: "2026-01-01T10:00:00Z" },
    { id: "2", authorId: "b", body: "Resultado: aprovado", created: "2026-01-02T10:00:00Z" },
  ]);
  assert.equal(status.state, "tested");
});
