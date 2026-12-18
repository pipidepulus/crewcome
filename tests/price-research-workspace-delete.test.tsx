import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MaterialQuoteDto } from "../src/lib/material-quote-dto";

const hookHarness = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  confirm: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();

  return {
    ...actual,
    useState: <T,>(initialValue: T | (() => T)) => {
      const index = hookHarness.cursor++;
      if (index >= hookHarness.values.length) {
        hookHarness.values[index] =
          typeof initialValue === "function"
            ? (initialValue as () => T)()
            : initialValue;
      }

      const setValue = (next: T | ((previous: T) => T)) => {
        const previous = hookHarness.values[index] as T;
        hookHarness.values[index] =
          typeof next === "function"
            ? (next as (previous: T) => T)(previous)
            : next;
      };

      return [hookHarness.values[index] as T, setValue] as const;
    },
    useEffect: () => undefined,
  };
});

import { PriceResearchWorkspace } from "../src/components/price-research-workspace";

const report = {
  id: "0123456789abcdef01234567",
  projectId: "project-1",
  title: "Saved test report",
  status: "saved",
  isNonBinding: true,
  aiSummary: "A saved material-price snapshot.",
  advisoryFlags: [],
  aiModel: "gpt-6-luna",
  researchMaterials: [
    {
      materialId: "concrete-mix-80-lb-bag",
      label: "Concrete mix, 80-lb bag",
      requestedQuantity: 24,
      requestedUnit: "bag",
      status: "found",
      findings: [
        {
          item: "Concrete mix, 80-lb bag",
          priceText: "$8.99 per bag",
          sourceTitle: "Materials Supplier",
          sourceUrl: "https://materials.example/products/concrete",
        },
      ],
    },
  ],
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
} satisfies MaterialQuoteDto;

type TestElement = {
  type: unknown;
  props: Record<string, unknown>;
};

beforeEach(() => {
  hookHarness.values = [
    [report],
    report,
    "Price research",
    report.title,
    false,
    { "concrete-mix-80-lb-bag": "24" },
    false,
    null,
    null,
  ];
  hookHarness.cursor = 0;
  hookHarness.confirm.mockReset().mockReturnValue(false);
  hookHarness.fetch.mockReset();
  vi.stubGlobal("window", { confirm: hookHarness.confirm });
  vi.stubGlobal("fetch", hookHarness.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderWorkspace() {
  hookHarness.cursor = 0;
  return PriceResearchWorkspace({ projectId: "project-1" });
}

function isTestElement(value: unknown): value is TestElement {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    "props" in value
  );
}

function findElement(
  value: unknown,
  predicate: (element: TestElement) => boolean,
): TestElement | undefined {
  if (Array.isArray(value)) {
    for (const child of value) {
      const match = findElement(child, predicate);
      if (match) return match;
    }
    return undefined;
  }

  if (!isTestElement(value)) return undefined;
  if (predicate(value)) return value;
  return findElement(value.props.children, predicate);
}

function textContent(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(textContent).join("");
  }
  return isTestElement(value) ? textContent(value.props.children) : "";
}

function findDeleteButton(tree: unknown): TestElement | undefined {
  return findElement(
    tree,
    (element) =>
      element.type === "button" &&
      textContent(element.props.children).trim() === "Delete report",
  );
}

async function clickDelete(tree: unknown) {
  const onClick = findDeleteButton(tree)?.props.onClick;
  expect(typeof onClick).toBe("function");
  await (onClick as () => Promise<void>)();
}

test("canceling deletion leaves the selected report and list unchanged", async () => {
  await clickDelete(renderWorkspace());

  expect(hookHarness.confirm).toHaveBeenCalledWith(
    'Delete "Saved test report"? This action cannot be undone.',
  );
  expect(hookHarness.fetch).not.toHaveBeenCalled();
  expect(hookHarness.values[0]).toEqual([report]);
  expect(hookHarness.values[1]).toBe(report);
  expect(textContent(renderWorkspace())).toContain(report.title);
});

test("confirmed deletion removes the report and reports success", async () => {
  hookHarness.confirm.mockReturnValue(true);
  hookHarness.fetch.mockResolvedValue(
    new Response(JSON.stringify({ deleted: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );

  await clickDelete(renderWorkspace());

  expect(hookHarness.fetch).toHaveBeenCalledWith(
    `/api/admin/projects/project-1/quotes/${report.id}`,
    { method: "DELETE" },
  );
  expect(hookHarness.values[0]).toEqual([]);
  expect(hookHarness.values[1]).toBeNull();

  const updatedTree = renderWorkspace();
  expect(textContent(updatedTree)).not.toContain(report.title);
  const status = findElement(
    updatedTree,
    (element) => element.props.role === "status",
  );
  expect(textContent(status)).toBe("Price-research report deleted.");
});
