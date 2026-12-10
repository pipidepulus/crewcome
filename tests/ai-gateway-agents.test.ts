import { expect, test, vi } from "vitest";
import { materialQuoteAgent } from "../src/agents/material-quote-agent";
import { attendanceAuditorAgent } from "../src/agents/attendance-auditor-agent";
import { fieldTriageAgent } from "../src/agents/field-triage-agent";
import type { GatewayClient } from "../src/agents/material-quote-agent";
import type {
  AgentResult,
  MaterialQuoteDraft,
  AttendanceAuditResult,
  FieldTriageResult,
} from "../src/agents/schemas";

type MockGenerate = ReturnType<typeof vi.fn>;

function makeMockClient(impl: MockGenerate extends (...args: infer A) => infer R ? (args: A) => R : never) {
  const generate = vi.fn(impl);
  return { generate };
}

test("materialQuoteAgent returns validated draft on first attempt", async () => {
  const { generate } = makeMockClient(async () => ({
    model: "openai/gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              workPackageId: "wp-1",
              completedQuantity: 10,
              unit: "CY",
              supplierSource: "estimation-pro",
              priceUsd: 1250.0,
              isNonBinding: true,
              advisoryFlags: [],
            }),
          },
        ],
      },
    ],
    usage: { inputTokens: 50, outputTokens: 30 },
  }));

  const agent = materialQuoteAgent(
    { baseUrl: "https://ai-gateway.vercel.sh/v1/responses" },
    { generate: generate as unknown as GatewayClient["generate"] },
  );

  const result = (await agent.generateDraft({
    workPackageId: "wp-1",
    completedQuantity: 10,
    unit: "CY",
    supplierSource: "estimation-pro",
  })) as AgentResult<MaterialQuoteDraft>;

  expect(result.validated).toBe(true);
  expect(result.advisoryOnly).toBe(true);
  expect(result.draft.workPackageId).toBe("wp-1");
  expect(result.draft.unit).toBe("CY");
  expect(result.draft.isNonBinding).toBe(true);
  expect(generate).toHaveBeenCalledTimes(1);
});

test("materialQuoteAgent retries once and then throws on invalid output", async () => {
  const { generate } = makeMockClient(async () => {
    throw new Error("invalid json");
  });

  const agent = materialQuoteAgent(
    { baseUrl: "https://ai-gateway.vercel.sh/v1/responses" },
    { generate: generate as unknown as GatewayClient["generate"] },
  );

  await expect(
    agent.generateDraft({
      workPackageId: "wp-1",
      completedQuantity: 10,
      unit: "CY",
      supplierSource: "estimation-pro",
    }),
  ).rejects.toThrow(/failed Zod validation/);

  expect(generate).toHaveBeenCalledTimes(2);
});

test("materialQuoteAgent throws when API key is not configured", async () => {
  const agent = materialQuoteAgent({
    baseUrl: "https://ai-gateway.vercel.sh/v1/responses",
  });

  await expect(
    agent.generateDraft({
      workPackageId: "wp-1",
      completedQuantity: 10,
      unit: "CY",
      supplierSource: "estimation-pro",
    }),
  ).rejects.toThrow(/OPENAI_API_KEY|not configured/i);
});

test("attendanceAuditorAgent returns validated draft on first attempt", async () => {
  const { generate } = makeMockClient(async () => ({
    model: "openai/gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              projectId: "proj-1",
              workDate: "2026-12-10",
              totalApprovedHours: 8,
              totalAllocatedHours: 6,
              unallocatedHours: 2,
              reconciled: true,
              discrepancyHours: 0,
              advisoryFlags: [],
              requiresHumanReview: false,
            }),
          },
        ],
      },
    ],
    usage: { inputTokens: 50, outputTokens: 30 },
  }));

  const agent = attendanceAuditorAgent(
    { baseUrl: "https://ai-gateway.vercel.sh/v1/responses" },
    { generate: generate as unknown as GatewayClient["generate"] },
  );

  const result = (await agent.generateAudit({
    projectId: "proj-1",
    workDate: "2026-12-10",
    totalApprovedHours: 8,
    totalAllocatedHours: 6,
    unallocatedHours: 2,
  })) as AgentResult<AttendanceAuditResult>;

  expect(result.validated).toBe(true);
  expect(result.draft.reconciled).toBe(true);
  expect(result.draft.requiresHumanReview).toBe(false);
  expect(generate).toHaveBeenCalledTimes(1);
});

test("attendanceAuditorAgent retries once and then throws on invalid output", async () => {
  const { generate } = makeMockClient(async () => {
    throw new Error("invalid json");
  });

  const agent = attendanceAuditorAgent(
    { baseUrl: "https://ai-gateway.vercel.sh/v1/responses" },
    { generate: generate as unknown as GatewayClient["generate"] },
  );

  await expect(
    agent.generateAudit({
      projectId: "proj-1",
      workDate: "2026-12-10",
      totalApprovedHours: 8,
      totalAllocatedHours: 6,
      unallocatedHours: 2,
    }),
  ).rejects.toThrow(/failed Zod validation/);

  expect(generate).toHaveBeenCalledTimes(2);
});

test("fieldTriageAgent returns validated draft on first attempt", async () => {
  const { generate } = makeMockClient(async () => ({
    model: "openai/gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              reportId: "rep-1",
              projectId: "proj-1",
              severity: "medium",
              category: "attendance",
              summary: "Worker clocked in late.",
              recommendedAction: "Supervisor to review punch times.",
              requiresSupervisorReview: true,
              advisoryFlags: ["late-punch"],
            }),
          },
        ],
      },
    ],
    usage: { inputTokens: 50, outputTokens: 30 },
  }));

  const agent = fieldTriageAgent(
    { baseUrl: "https://ai-gateway.vercel.sh/v1/responses" },
    { generate: generate as unknown as GatewayClient["generate"] },
  );

  const result = (await agent.generateTriage({
    reportId: "rep-1",
    projectId: "proj-1",
    rawReport: "Worker clocked in late today.",
  })) as AgentResult<FieldTriageResult>;

  expect(result.validated).toBe(true);
  expect(result.draft.severity).toBe("medium");
  expect(result.draft.category).toBe("attendance");
  expect(result.draft.requiresSupervisorReview).toBe(true);
  expect(generate).toHaveBeenCalledTimes(1);
});

test("fieldTriageAgent retries once and then throws on invalid output", async () => {
  const { generate } = makeMockClient(async () => {
    throw new Error("invalid json");
  });

  const agent = fieldTriageAgent(
    { baseUrl: "https://ai-gateway.vercel.sh/v1/responses" },
    { generate: generate as unknown as GatewayClient["generate"] },
  );

  await expect(
    agent.generateTriage({
      reportId: "rep-1",
      projectId: "proj-1",
      rawReport: "Worker clocked in late today.",
    }),
  ).rejects.toThrow(/failed Zod validation/);

  expect(generate).toHaveBeenCalledTimes(2);
});
