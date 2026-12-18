import { materialQuoteAgent } from "@/agents/material-quote-agent";
import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import { MaterialQuote, serializeMaterialQuote } from "@/lib/models/material-quote";
import { MATERIAL_RESEARCH_CATALOG } from "@/lib/material-research";
import { priceResearchApiError } from "@/lib/price-research-api";
import { NextResponse } from "next/server";
import { z } from "zod";

const ResearchRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    materials: z
      .array(
        z
          .object({
            materialId: z.string().trim().min(1),
            quantity: z.number().finite().positive(),
          })
          .strict(),
      )
      .min(1)
      .max(MATERIAL_RESEARCH_CATALOG.length),
  })
  .strict()
  .superRefine((request, context) => {
    const seenMaterialIds = new Set<string>();
    for (const [index, selected] of request.materials.entries()) {
      if (
        !MATERIAL_RESEARCH_CATALOG.some(
          (material) => material.id === selected.materialId,
        )
      ) {
        context.addIssue({
          code: "custom",
          message: "Select a material from the predefined catalog.",
          path: ["materials", index, "materialId"],
        });
      }
      if (seenMaterialIds.has(selected.materialId)) {
        context.addIssue({
          code: "custom",
          message: "Each material may be selected only once.",
          path: ["materials", index, "materialId"],
        });
      }
      seenMaterialIds.add(selected.materialId);
    }
  });

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: projectId } = await context.params;
    const access = await requireProjectAccess(
      projectId,
      ["admin"],
      projectAccessRepository,
    );
    const input = ResearchRequestSchema.parse(await request.json());

    if (!process.env.OPENAI_API_KEY?.trim()) {
      return NextResponse.json(
        { error: "OPENAI_API_KEY is required to prepare the price-research report." },
        { status: 503 },
      );
    }

    const selectedMaterials = input.materials.map((selected) => {
      const catalogMaterial = MATERIAL_RESEARCH_CATALOG.find(
        (material) => material.id === selected.materialId,
      );
      if (!catalogMaterial) {
        throw new Error("A selected material is not in the predefined catalog.");
      }
      return {
        materialId: catalogMaterial.id,
        label: catalogMaterial.label,
        quantity: selected.quantity,
        unit: catalogMaterial.unit,
      };
    });

    await connectToDatabase();
    const research = await materialQuoteAgent().generateResearch({
      materials: selectedMaterials,
    });
    const generatedMaterials = new Map(
      research.draft.materials.map((material) => [
        material.materialId,
        material,
      ]),
    );
    const researchMaterials = selectedMaterials.map((material) => {
      const generated = generatedMaterials.get(material.materialId);
      if (!generated) {
        throw new Error(
          `Price research did not return a result for ${material.materialId}.`,
        );
      }
      return {
        materialId: material.materialId,
        label: material.label,
        requestedQuantity: material.quantity,
        requestedUnit: material.unit,
        status: generated.findings.length > 0 ? "found" as const : "no-results" as const,
        findings: generated.findings,
      };
    });

    if (researchMaterials.every((material) => material.findings.length === 0)) {
      return NextResponse.json(
        {
          error:
            "No source-verified price findings were found. No research snapshot was saved. Try searching again with fewer materials.",
        },
        { status: 502 },
      );
    }

    const quote = await MaterialQuote.create({
      companyId: access.companyId,
      projectId: access.projectId,
      createdByUserId: access.userId,
      title: input.title,
      status: "draft",
      isNonBinding: true,
      aiSummary: research.draft.summary,
      advisoryFlags: research.draft.advisoryFlags,
      aiModel: research.model,
      researchMaterials,
    });

    return NextResponse.json(
      { quote: serializeMaterialQuote(quote) },
      { status: 201 },
    );
  } catch (cause) {
    return priceResearchApiError(
      cause,
      "Unable to prepare the price-research report.",
    );
  }
}
