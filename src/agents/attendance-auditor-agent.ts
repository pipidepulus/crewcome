import { aiGatewayClient, type AiGatewayRequest } from "./client";
import {
  AttendanceAuditResult,
  AttendanceAuditResultSchema,
  type AgentConfig,
  type AgentResult,
} from "./schemas";

export interface GatewayClient {
  generate(request: AiGatewayRequest): Promise<{
    model: string;
    output: Array<{
      type: string;
      role: string;
      content: Array<{ type: string; text: string }>;
    }>;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}

/**
 * attendanceAuditorAgent audits labor reconciliation for a project and date.
 * It proposes an advisory audit result only; it never mutates allocations or
 * auto-approves attendance. Output is validated with Zod. One retry is allowed
 * before reporting failure.
 */
export function attendanceAuditorAgent(config: AgentConfig, client?: GatewayClient) {
  const gateway = client ?? aiGatewayClient(config);

  async function generateAudit(request: {
    projectId: string;
    workDate: string;
    totalApprovedHours: number;
    totalAllocatedHours: number;
    unallocatedHours: number;
  }): Promise<AgentResult<AttendanceAuditResult>> {
    const prompt = `You are an attendance audit assistant for crewcome (construction operations).\nAudit labor reconciliation for the following project and date.\n\nProject: ${request.projectId}\nDate: ${request.workDate}\nTotal approved hours: ${request.totalApprovedHours}\nTotal allocated hours: ${request.totalAllocatedHours}\nUnallocated hours: ${request.unallocatedHours}\n\nReconciliation rule: sum(approvedHours) must equal sum(allocatedPackageHours) + unallocatedHours.\nReturn ONLY a JSON object matching this schema exactly. You propose advisory flags only; you never auto-approve attendance, alter raw telemetry, or mutate allocations. If the records do not reconcile, set reconciled false and requiresHumanReview true.`;
    const aiRequest: AiGatewayRequest = {
      model: process.env.AI_MODEL ?? "openai/gpt-6-luna",
      input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }],
      reasoningEffort: "low",
      text: {
        format: {
          type: "json_schema",
          name: "attendance_audit_result",
          strict: true,
          schema: {
            type: "object",
            properties: {
              projectId: { type: "string" },
              workDate: { type: "string" },
              totalApprovedHours: { type: "number" },
              totalAllocatedHours: { type: "number" },
              unallocatedHours: { type: "number" },
              reconciled: { type: "boolean" },
              discrepancyHours: { type: "number" },
              advisoryFlags: { type: "array", items: { type: "string" } },
              requiresHumanReview: { type: "boolean" },
            },
            required: [
              "projectId",
              "workDate",
              "totalApprovedHours",
              "totalAllocatedHours",
              "unallocatedHours",
              "reconciled",
              "discrepancyHours",
              "requiresHumanReview",
            ],
            additionalProperties: false,
          },
        },
      },
    };

    let lastError: unknown = null;
    let retries = 0;
    const maxRetries = 1;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await gateway.generate(aiRequest);
        const rawText = response.output
          .map((m) => m.content.map((c) => c.text).join(""))
          .join("\n");
        const parsed = JSON.parse(rawText);
        const draft = AttendanceAuditResultSchema.parse(parsed);
        return {
          draft,
          model: response.model as "openai/gpt-6-luna",
          validated: true,
          retries,
          advisoryOnly: true,
        };
      } catch (error) {
        lastError = error;
        retries = attempt + 1;
        if (attempt === maxRetries) {
          throw new Error(
            `attendanceAuditorAgent: model output failed Zod validation after ${maxRetries + 1} attempt(s). Last error: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    throw new Error(
      `attendanceAuditorAgent: unexpected failure. Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }

  return {
    generateAudit,
  };
}
