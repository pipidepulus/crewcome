"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type ManualGuideId =
  | "office-admin"
  | "jobsite-supervisor"
  | "field-worker"
  | "warehouse-demo"
  | "gps-faq";

type ManualStep = {
  title: string;
  description: string;
};

type ManualGuide = {
  id: ManualGuideId;
  label: string;
  title: string;
  introduction: string;
  steps: ManualStep[];
  reminder: string;
  faqs?: Array<{ question: string; answer: ReactNode }>;
};

const guides: ManualGuide[] = [
  {
    id: "office-admin",
    label: "Office Admin Guide",
    title: "Set up projects and review the work",
    introduction:
      "Use the Admin workspace to coordinate projects, crews, costs, and reporting across the existing company.",
    steps: [
      {
        title: "Set up the project",
        description:
          "Confirm the jobsite address and time zone, perimeter and zones, one supervisor, assigned workers, work packages, and labor rates.",
      },
      {
        title: "Review submitted work",
        description:
          "Check attendance and supporting location flags for the projects your company manages. Worker production reports are reviewed in the Supervisor workspace. Historical rate corrections require a reason and are audited.",
      },
      {
        title: "Use reports and material research",
        description:
          "Review labor-cost data and planned package quantities. Actual production quantities are not available in Admin reports yet. Export reports or save non-binding, project-scoped material research.",
      },
    ],
    reminder:
      "Unallocated approved hours count toward labor cost, not package productivity. Do not combine unlike package units into one progress percentage. The app does not place orders or manage inventory.",
  },
  {
    id: "jobsite-supervisor",
    label: "Jobsite Supervisor Guide",
    title: "Review the work for your assigned jobsite",
    introduction:
      "The Supervisor workspace is for field review and worker-hour allocation, not company administration.",
    steps: [
      {
        title: "Open an assigned project",
        description:
          "Use only the project or projects where your profile is assigned as supervisor.",
      },
      {
        title: "Review worker attendance",
        description:
          "Check submitted hours and location flags. Approve or adjust worker hours with a reason, then allocate approved hours to work packages.",
      },
      {
        title: "Review production",
        description:
          "Check worker production reports and follow up on items needing review.",
      },
    ],
    reminder:
      "Approved hours = allocated hours + unallocated hours. A supervisor cannot approve or allocate their own hours. Supervisor attendance punches are not available in the current workspace. Supervisors cannot manage projects or rates, prepare material quotes, or access company-wide exports.",
  },
  {
    id: "field-worker",
    label: "Field Worker Guide",
    title: "Record attendance and production on site",
    introduction:
      "Use the Field workspace for your assigned project. Location is captured only when a punch or report is submitted.",
    steps: [
      {
        title: "Submit a punch",
        description:
          "Use Clock In or Clock Out when starting or ending work. Check the project and shift before submitting.",
      },
      {
        title: "Report completed work",
        description:
          "Choose the work package and enter the completed quantity in that package's unit. Add an optional compressed photo no larger than 1 MiB.",
      },
      {
        title: "Review any AI draft",
        description:
          "Quick-Fill can suggest a production report from your note. Edit and confirm the draft yourself before submitting it.",
      },
      {
        title: "Confirm synchronization",
        description:
          "Pending submissions retry after connectivity returns. Check the sync status before leaving the page or clearing site data.",
      },
    ],
    reminder:
      "Browser storage can evict pending submissions. Keep another record of important work until sync is confirmed; the local queue is not a permanent backup. Your assigned supervisor reviews worker submissions.",
  },
  {
    id: "warehouse-demo",
    label: "Warehouse Demo Walkthrough",
    title: "Explore a synthetic 40,000 SF jobsite",
    introduction:
      "The demo shows how a sample project can connect a map, work-package zones, and GPS review examples.",
    steps: [
      {
        title: "Open the sample site",
        description:
          "View the 40,000 SF Distribution Warehouse map, synthetic site perimeter, and sample work-package zones.",
      },
      {
        title: "Inspect location examples",
        description:
          "Compare sample GPS results marked in-zone, low accuracy, or outside the perimeter.",
      },
      {
        title: "Treat every value as illustrative",
        description:
          "The project, people, hours, rates, pins, and boundaries are synthetic; they are not a survey or real-world evidence.",
      },
    ],
    reminder:
      "Use the demo to understand the workflow, not to make project or safety decisions. Sample locations and measurements are illustrative only.",
    faqs: [
      {
        question: "Where do I open the demo?",
        answer: (
          <Link
            href="/demo"
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            Open the warehouse demo
          </Link>
        ),
      },
    ],
  },
  {
    id: "gps-faq",
    label: "GPS & Troubleshooting FAQ",
    title: "Understand location flags and sync issues",
    introduction:
      "Location supports review of a submitted punch or report. It is not proof that work was completed.",
    steps: [
      {
        title: "Allow location access",
        description:
          "Check the device and browser location permissions and use a secure connection if the browser cannot get a location.",
      },
      {
        title: "Submit when ready",
        description:
          "Location is captured only when a punch or report is submitted; continuous background tracking is not used.",
      },
      {
        title: "Check review and sync status",
        description:
          "A location flag does not block a submission. If offline, restore connectivity and confirm that queued work has synchronized.",
      },
    ],
    reminder:
      "The assigned supervisor reviews worker submissions. Raw punch and GPS telemetry are preserved for review. Supervisor attendance punches are not available in the current workspace.",
    faqs: [
      {
        question: "What if the location is inaccurate or outside the site?",
        answer:
          "Low-accuracy or outside-perimeter submissions are flagged, not blocked; both flags are retained when both conditions apply. The accuracy threshold is at most 50 meters.",
      },
      {
        question: "Does GPS prove that work was completed?",
        answer:
          "No. Location is supporting evidence for review, not proof that work was completed.",
      },
      {
        question: "Who reviews a worker's location flags?",
        answer:
          "The assigned supervisor reviews worker submissions. Supervisor self-attendance capture is not available in the current workspace.",
      },
    ],
  },
];

export function ManualGuideTabs({
  defaultGuide,
}: {
  defaultGuide: ManualGuideId;
}) {
  const [activeGuide, setActiveGuide] = useState(defaultGuide);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) {
    let nextIndex: number | null = null;

    switch (event.key) {
      case "ArrowRight":
        nextIndex = (currentIndex + 1) % guides.length;
        break;
      case "ArrowLeft":
        nextIndex = (currentIndex - 1 + guides.length) % guides.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = guides.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    setActiveGuide(guides[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label="Manual guides"
        aria-orientation="horizontal"
        className="flex gap-2 overflow-x-auto rounded-lg border border-border bg-muted p-2"
      >
        {guides.map((guide, index) => {
          const isActive = activeGuide === guide.id;
          return (
            <button
              key={guide.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              id={`manual-tab-${guide.id}`}
              role="tab"
              aria-selected={isActive}
              aria-controls={`manual-panel-${guide.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveGuide(guide.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`min-h-10 shrink-0 rounded-md border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                isActive
                  ? "border-primary bg-card text-foreground shadow-sm"
                  : "border-transparent text-muted-foreground hover:bg-card hover:text-foreground"
              }`}
            >
              {guide.label}
            </button>
          );
        })}
      </div>

      <div className="mt-5 space-y-4">
        {guides.map((guide) => {
          const isActive = activeGuide === guide.id;
          return (
            <section
              key={guide.id}
              id={`manual-panel-${guide.id}`}
              role="tabpanel"
              aria-labelledby={`manual-tab-${guide.id}`}
              tabIndex={isActive ? 0 : -1}
              hidden={!isActive}
              className="rounded-lg border border-border bg-card shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="border-b border-border p-5 sm:p-7">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
                  Role guide
                </p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight">
                  {guide.title}
                </h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                  {guide.introduction}
                </p>
              </div>

              <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.65fr)]">
                <section className="rounded-md border border-border bg-background p-4 sm:p-5">
                  <h3 className="font-semibold">Quick path</h3>
                  <ol className="mt-4 space-y-4">
                    {guide.steps.map((step, index) => (
                      <li key={step.title} className="flex gap-3">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-card font-mono text-xs font-semibold tabular-nums text-primary">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <h4 className="text-sm font-semibold">{step.title}</h4>
                          <p className="mt-1 text-sm leading-6 text-muted-foreground">
                            {step.description}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>

                <aside className="rounded-md border border-border bg-muted p-4 sm:p-5">
                  <h3 className="font-semibold">Keep in mind</h3>
                  <p className="mt-3 text-sm leading-6 text-muted-foreground">
                    {guide.reminder}
                  </p>
                  {guide.faqs ? (
                    <div className="mt-4 space-y-2">
                      {guide.faqs.map((faq) => (
                        <details
                          key={faq.question}
                          className="rounded-md border border-border bg-card px-3 py-2"
                        >
                          <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                            {faq.question}
                          </summary>
                          <div className="pt-2 text-sm leading-6 text-muted-foreground">
                            {faq.answer}
                          </div>
                        </details>
                      ))}
                    </div>
                  ) : null}
                </aside>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
