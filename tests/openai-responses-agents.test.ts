import { expect, test, vi } from "vitest";
import { materialQuoteAgent } from "../src/agents/material-quote-agent";
import { attendanceAuditorAgent } from "../src/agents/attendance-auditor-agent";
import { fieldTriageAgent } from "../src/agents/field-triage-agent";
import type { OpenAIResponsesClient } from "../src/agents/client";
import type {
  AgentResult,
  MaterialWebResearchResult,
  AttendanceAuditResult,
  FieldTriageResult,
} from "../src/agents/schemas";

type MockGenerate = ReturnType<typeof vi.fn>;

function makeMockClient(impl: MockGenerate extends (...args: infer A) => infer R ? (args: A) => R : never) {
  const generate = vi.fn(impl);
  return { generate };
}

function makeResponse(payload: Record<string, unknown>) {
  return {
    model: "gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: JSON.stringify(payload),
          },
        ],
      },
    ],
    usage: { inputTokens: 50, outputTokens: 30 },
    webSearchUsed: true,
    webSearchSources: [
      {
        title: "Materials Supplier",
        url: "https://materials.example/products/concrete",
      },
    ],
  };
}

const materialResearchRequest = {
  materials: [
    {
      materialId: "ready-mix-concrete-4000-psi" as const,
      label: "Ready-mix concrete, 4,000 PSI",
      quantity: 24,
      unit: "CY",
    },
  ],
};

test("all workflow agents use the configured model and strict schemas", async () => {
  const originalModel = process.env.AI_MODEL;
  const payloads: Record<string, unknown>[] = [
    {
      summary: "The report contains sourced public listings.",
      advisoryFlags: [],
      materials: [
        {
          materialId: "ready-mix-concrete-4000-psi",
          findings: [],
        },
      ],
    },
    {
      projectId: "proj-1",
      workDate: "2026-12-10",
      totalApprovedHours: 8,
      totalAllocatedHours: 6,
      unallocatedHours: 2,
      reconciled: true,
      discrepancyHours: 0,
      advisoryFlags: [],
      requiresHumanReview: false,
    },
    {
      reportId: "rep-1",
      projectId: "proj-1",
      severity: "medium",
      category: "attendance",
      summary: "Worker clocked in late.",
      recommendedAction: "Supervisor to review punch times.",
      requiresSupervisorReview: true,
      advisoryFlags: ["late-punch"],
    },
  ];
  const responses = [...payloads, ...payloads].map(makeResponse);
  let responseIndex = 0;
  const { generate } = makeMockClient(async () => {
    const response = responses[responseIndex];
    responseIndex += 1;
    if (!response) {
      throw new Error("Unexpected OpenAI mock request");
    }
    return response;
  });
  const client = {
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  };
  const materialAgent = materialQuoteAgent(client);
  const attendanceAgent = attendanceAuditorAgent(client);
  const fieldAgent = fieldTriageAgent(client);

  try {
    process.env.AI_MODEL = "configured-test-model";
    await materialAgent.generateResearch(materialResearchRequest);
    await attendanceAgent.generateAudit({
      projectId: "proj-1",
      workDate: "2026-12-10",
      totalApprovedHours: 8,
      totalAllocatedHours: 6,
      unallocatedHours: 2,
    });
    await fieldAgent.generateTriage({
      reportId: "rep-1",
      projectId: "proj-1",
      rawReport: "Worker clocked in late today.",
    });

    delete process.env.AI_MODEL;
    await materialAgent.generateResearch(materialResearchRequest);
    await attendanceAgent.generateAudit({
      projectId: "proj-1",
      workDate: "2026-12-10",
      totalApprovedHours: 8,
      totalAllocatedHours: 6,
      unallocatedHours: 2,
    });
    await fieldAgent.generateTriage({
      reportId: "rep-1",
      projectId: "proj-1",
      rawReport: "Worker clocked in late today.",
    });
  } finally {
    if (originalModel === undefined) {
      delete process.env.AI_MODEL;
    } else {
      process.env.AI_MODEL = originalModel;
    }
  }

  expect(generate).toHaveBeenCalledTimes(6);
  const expectedRequests = [
    ["configured-test-model", "material_web_price_research"],
    ["configured-test-model", "attendance_audit_result"],
    ["configured-test-model", "field_triage_result"],
    ["gpt-6-luna", "material_web_price_research"],
    ["gpt-6-luna", "attendance_audit_result"],
    ["gpt-6-luna", "field_triage_result"],
  ] as const;

  for (const [index, [model, schemaName]] of expectedRequests.entries()) {
    expect(generate).toHaveBeenNthCalledWith(
      index + 1,
      expect.objectContaining({
        model,
        text: expect.objectContaining({
          format: expect.objectContaining({
            type: "json_schema",
            name: schemaName,
            strict: true,
          }),
        }),
      }),
    );
  }
});

test("materialQuoteAgent returns a validated sourced report on first attempt", async () => {
  const { generate } = makeMockClient(async () =>
    makeResponse({
      summary: "The report contains sourced public listings.",
      advisoryFlags: [],
      materials: [
        {
          materialId: "ready-mix-concrete-4000-psi",
          findings: [
            {
              item: "Ready-mix concrete, 4,000 PSI",
              priceText: "$165.00 per cubic yard",
              sourceUrl: "https://materials.example/products/concrete",
            },
          ],
        },
      ],
    }),
  );

  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  const result = (await agent.generateResearch(
    materialResearchRequest,
  )) as AgentResult<MaterialWebResearchResult>;

  expect(result.validated).toBe(true);
  expect(result.advisoryOnly).toBe(true);
  expect(result.draft.summary).toBe(
    "The report contains sourced public listings.",
  );
  expect(result.draft.materials[0]?.findings[0]).toMatchObject({
    priceText: "$165.00 per cubic yard",
    sourceTitle: "Materials Supplier",
  });
  expect(generate).toHaveBeenCalledTimes(1);
});

test("materialQuoteAgent retries once and then throws on invalid output", async () => {
  const { generate } = makeMockClient(async () => {
    throw new Error("invalid json");
  });

  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(
    agent.generateResearch(materialResearchRequest),
  ).rejects.toThrow(/failed validation/);

  expect(generate).toHaveBeenCalledTimes(2);
});

test("materialQuoteAgent throws when API key is not configured", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const agent = materialQuoteAgent();
    await expect(
      agent.generateResearch(materialResearchRequest),
    ).rejects.toThrow(/OPENAI_API_KEY|not configured/i);
  } finally {
    if (originalKey !== undefined) {
      process.env.OPENAI_API_KEY = originalKey;
    } else {
      delete process.env.OPENAI_API_KEY;
    }
  }
});

test("attendanceAuditorAgent returns validated draft on first attempt", async () => {
  const { generate } = makeMockClient(async () => ({
    model: "gpt-6-luna",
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

  const agent = attendanceAuditorAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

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

  const agent = attendanceAuditorAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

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
    model: "gpt-6-luna",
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

  const agent = fieldTriageAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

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

  const agent = fieldTriageAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(
    agent.generateTriage({
      reportId: "rep-1",
      projectId: "proj-1",
      rawReport: "Worker clocked in late today.",
    }),
  ).rejects.toThrow(/failed Zod validation/);

  expect(generate).toHaveBeenCalledTimes(2);
});
