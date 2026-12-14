import { describe, expect, it, vi } from "vitest";
import {
  fieldQuickFillAgent,
  type FieldQuickFillAgentResult,
} from "../src/agents/field-quick-fill-agent";

function modelResponse(output: string) {
  return {
    model: "gpt-6-luna",
    output: [
      {
        type: "message" as const,
        role: "assistant" as const,
        content: [{ type: "output_text" as const, text: output }],
      },
    ],
    usage: { inputTokens: 10, outputTokens: 10 },
  };
}

describe("fieldQuickFillAgent", () => {
  it("extracts only an explicit quantity and keeps worker input in user content", async () => {
    const client = {
      generate: vi.fn().mockResolvedValue(
        modelResponse(
          JSON.stringify({ completedQuantity: 12, confidence: 0.91 }),
        ),
      ),
    };
    const agent = fieldQuickFillAgent(client);

    const result = await agent.generateDraft({
      workPackageName: "Concrete placement",
      unit: "CY",
      note: "Placed 12 cubic yards in the north section.",
    });

    expect(result).toEqual<FieldQuickFillAgentResult>({
      draft: { completedQuantity: 12, confidence: 0.91 },
      model: "gpt-6-luna",
      validated: true,
      retries: 0,
    });
    const request = client.generate.mock.calls[0][0];
    expect(request.model).toBe("gpt-6-luna");
    expect(request.input[0].role).toBe("system");
    expect(request.input[1].role).toBe("user");
    expect(request.input[1].content[0].text).toContain(
      "Placed 12 cubic yards",
    );
  });

  it("returns no quantity when the note does not state one", async () => {
    const client = {
      generate: vi.fn().mockResolvedValue(
        modelResponse(
          JSON.stringify({ completedQuantity: null, confidence: 0.2 }),
        ),
      ),
    };

    const result = await fieldQuickFillAgent(client).generateDraft({
      workPackageName: "Concrete placement",
      unit: "CY",
      note: "The crew finished the north section.",
    });

    expect(result.draft.completedQuantity).toBeNull();
  });

  it("retries invalid model output once and surfaces a second failure", async () => {
    const client = {
      generate: vi
        .fn()
        .mockResolvedValueOnce(modelResponse("not-json"))
        .mockResolvedValueOnce(modelResponse("still-not-json")),
    };

    await expect(
      fieldQuickFillAgent(client).generateDraft({
        workPackageName: "Concrete placement",
        unit: "CY",
        note: "Placed 12 cubic yards.",
      }),
    ).rejects.toThrow("fieldQuickFillAgent");
    expect(client.generate).toHaveBeenCalledTimes(2);
  });
});
