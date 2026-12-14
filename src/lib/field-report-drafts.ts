import type { FieldProductionReportPayload } from "./field-offline-queue";

export interface FieldReportDraft {
  notes: string;
  photoFile: File | null;
  aiAssisted?: FieldProductionReportPayload["aiAssisted"];
}

export type FieldReportDrafts = Record<string, FieldReportDraft>;

const EMPTY_DRAFT: FieldReportDraft = {
  notes: "",
  photoFile: null,
};

export function getFieldReportDraft(
  drafts: Readonly<FieldReportDrafts>,
  projectId: string,
): FieldReportDraft {
  return drafts[projectId] ?? EMPTY_DRAFT;
}

export function updateFieldReportDraft(
  drafts: Readonly<FieldReportDrafts>,
  projectId: string,
  update: Partial<FieldReportDraft>,
): FieldReportDrafts {
  return {
    ...drafts,
    [projectId]: {
      ...getFieldReportDraft(drafts, projectId),
      ...update,
    },
  };
}
