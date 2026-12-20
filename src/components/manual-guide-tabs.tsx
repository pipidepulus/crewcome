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
        title: "Understand account access",
        description:
          "A new user with a verified primary email can register as an admin in the existing company. Admins can access all company projects and administrative data; registration does not create a separate company. A pre-registered crew member retains their assigned role.",
      },
      {
        title: "Add crew before they register",
        description:
          "Open Crew in the Admin workspace. Add the person's name, email and role; select a trade for a worker. Ask the person to sign up using the same verified email so their account can link to the crew profile. Inactive profiles cannot complete registration.",
      },
      {
        title: "Set up a jobsite in the wizard",
        description:
          "Start a project and follow the wizard in order: project details and address; site map, perimeter and optional named sub-zones; one supervisor, assigned workers and hourly USD labor rates; work-package definitions; daily labor schedule; final review. Use Locate on map to find the site and its time zone. Finish perimeter or sub-zone drawing before continuing. Existing project settings use the same steps, show the saved boundary at its site, and only add points after you choose an edit action.",
      },
      {
        title: "Archive or restore a project",
        description:
          "From the Admin project portfolio, choose Archive to remove an outdated jobsite from active navigation without deleting its project or linked records. Use the Archived status filter to review its history and choose Restore. Newly archived projects return to their previous status; for a legacy archive without a saved status, choose planning, active, or completed. Supervisors and workers cannot access archived projects.",
      },
      {
        title: "Define work packages and schedule the crew",
        description:
          "Open project settings to resume the same wizard. Define each package's name, unit, planned quantity, target labor hours, activity window, worker type and sub-zone as applicable. Target labor hours are total person-hours, not elapsed duration. In the separate daily schedule step, assign project workers to explicit work dates and hours. Each worker's combined daily plan across packages must stay within the project limit, which defaults to 8 hours. Activity windows do not create worker assignments. Resolve missing package coverage and capacity conflicts before final review.",
      },
      {
        title: "Review attendance and labor costs",
        description:
          "Review project attendance, location flags, approved hours and cost information. Worker production reports are reviewed in the Supervisor workspace. Historical rate corrections require a reason and are audited. Rate changes apply to future shifts rather than automatically changing historical snapshots.",
      },
      {
        title: "Preview and export reports",
        description:
          "Open Reports & exports and choose attendance summary, labor cost, or package productivity. Enter the start and end dates and optionally select projects; no project selection includes all company projects. Preview the results, then download CSV or JSON.",
      },
      {
        title: "Research material prices",
        description:
          "Open a project's Construction Price Research page, name the report, select materials from the catalog and enter quantities. Run the search and inspect each source-linked listing before saving the snapshot. Verify the price on the linked source: the app does not independently confirm that the page displays the AI-returned amount.",
      },
    ],
    reminder:
      "Unallocated approved hours count toward labor cost, not package productivity. Do not combine unlike package units into one progress percentage. The app does not place orders or manage inventory.",
    faqs: [
      {
        question: "Why are actual production quantities absent from Admin reports?",
        answer:
          "Actual production quantities are not available in Admin reports yet. The assigned supervisor reviews worker production submissions in the Supervisor workspace.",
      },
      {
        question: "A crew member cannot complete registration. What should I check?",
        answer:
          "Confirm that the profile is active and that the person signed up using its same verified email. A worker profile also needs a trade. Correct the profile before the person retries registration.",
      },
      {
        question: "What if the jobsite cannot be located?",
        answer:
          "Check the street address, ZIP code and state, then retry Locate on map. Review the resulting position and perimeter before saving; the location and time zone must describe the actual jobsite. Drag to navigate the map; choose Edit perimeter or Draw sub-zone before clicking to add points.",
      },
      {
        question: "Why is a labor cost unavailable?",
        answer:
          "Check that the relevant project rate and package worker type are configured. Historical shifts use their recorded rate snapshots rather than an automatically updated current rate.",
      },
      {
        question: "Is a material research result a supplier quote?",
        answer:
          "No. It is a non-binding snapshot of public US listings. Check the source, availability, location and terms yourself; the app does not calculate totals, convert units, or submit orders.",
      },
    ],
  },
  {
    id: "jobsite-supervisor",
    label: "Jobsite Supervisor Guide",
    title: "Review the work for your assigned jobsite",
    introduction:
      "The Supervisor workspace is for field review and worker-hour allocation, not company administration.",
    steps: [
      {
        title: "Open the jobsite and select the work date",
        description:
          "Open a project assigned to your supervisor profile, then select the work date in the project time zone. Use the Map tab to inspect the site and available GPS evidence before reviewing the day's submissions.",
      },
      {
        title: "Review worker attendance",
        description:
          "Open Attendance. Check each worker's raw check-in and check-out, GPS flags and clock-review signals. Enter approved hours and a reason, then approve or adjust the record. Where multiple shifts are shown, enter shift amounts that add up exactly to the daily approved hours.",
      },
      {
        title: "Allocate approved hours",
        description:
          "Open Hours Allocation for the selected date. Enter hours against the applicable work packages and enter a reason for the change. The allocation total cannot exceed approved hours. Any remainder stays unallocated and still counts toward labor cost.",
      },
      {
        title: "Review production",
        description:
          "Open Production. Inspect the package, quantity, unit, location flags, notes and photo when available. Enter a validated quantity if needed and select Validate, or select Reject. Wait for the confirmation or address the displayed error.",
      },
      {
        title: "Check reconciliation and audit history",
        description:
          "Use the daily labor reconciliation bar to compare approved, allocated and unallocated hours. Open a worker record's audit history to see prior changes and reasons. If an allocation references an unavailable package, contact an administrator before changing it.",
      },
    ],
    reminder:
      "Approved hours = allocated hours + unallocated hours. A supervisor cannot approve or allocate their own hours. Supervisor attendance punches are not available in the current workspace. Supervisors cannot manage projects or rates, prepare material quotes, or access company-wide exports.",
    faqs: [
      {
        question: "Can I leave approved hours unallocated?",
        answer:
          "Yes. Unallocated hours remain part of the worker's approved hours and count toward labor cost, but they do not count as work-package productivity. Allocate them later when the correct package is known.",
      },
      {
        question: "What should I do with a GPS or clock-review flag?",
        answer:
          "Treat the flag as a reason to review the submission, not as proof that the worker did or did not work. Check the recorded information and follow up before approving, adjusting or rejecting the record.",
      },
      {
        question: "Why is a project or record missing?",
        answer:
          "Check the selected work date and project. Only projects assigned to your supervisor profile are available, and your own attendance is excluded. Ask an administrator to check the assignment if needed.",
      },
    ],
  },
  {
    id: "field-worker",
    label: "Field Worker Guide",
    title: "Record attendance and production on site",
    introduction:
      "Use the Field workspace for your assigned project. Location is captured only when a punch or report is submitted.",
    steps: [
      {
        title: "Choose your project",
        description:
          "Open the Field workspace and select the assigned active project. The available work packages belong to that selection. If your project is missing, ask an administrator to check your assignment and profile.",
      },
      {
        title: "Clock in and clock out",
        description:
          "Use Clock In when starting work and Clock Out when ending it. Check the project and current shift state first. Allow location access when prompted; the device captures location when the punch is submitted, not continuously.",
      },
      {
        title: "Report completed work",
        description:
          "Choose a work package and enter a non-negative completed quantity in the unit shown. Add notes and a photo if useful, then submit. Photos are compressed on the device and must be no larger than 1 MiB.",
      },
      {
        title: "Review any AI draft",
        description:
          "Quick-Fill requires an internet connection. Enter a note to request a draft, check the suggested package and quantity, and edit them before submitting. If no quantity is found, enter it manually. Quick-Fill does not submit the report for you.",
      },
      {
        title: "Confirm synchronization",
        description:
          "Check the pending count and sync status. Pending submissions retry after connectivity returns; if a sync fails, the local item remains pending. Restore connectivity, review any error and confirm synchronization before leaving. Until it is confirmed, do not clear browser data.",
      },
    ],
    reminder:
      "Browser storage can evict pending submissions. Keep another record of important work until sync is confirmed; the local queue is not a permanent backup. Your assigned supervisor reviews worker submissions.",
    faqs: [
      {
        question: "Can I submit while offline?",
        answer:
          "Punches and production reports can be kept in the browser's local queue and retried after connectivity returns. Location capture and browser storage must still work. Check the pending count and resolve sync errors before considering the submission complete.",
      },
      {
        question: "Does Quick-Fill submit my report?",
        answer:
          "No. Quick-Fill prepares a draft when online. Review the package, quantity and unit, make any corrections, and submit the report yourself.",
      },
      {
        question: "What if my location is inaccurate or outside the site?",
        answer:
          "Both conditions can be flagged for supervisor review; they do not by themselves block a submission. If location capture fails entirely, check device and browser permissions and try again.",
      },
    ],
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
          "Open the warehouse demo from the landing page or the link in this guide. View the 40,000 SF Distribution Warehouse map, synthetic site perimeter, and sample work-package zones.",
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
          "A location flag does not block a submission. If offline, restore connectivity, check the pending count and confirm that queued work has synchronized. Do not clear browser data while submissions remain pending.",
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
      {
        question: "What if the browser cannot capture my location?",
        answer:
          "Allow location access in the browser and device settings, check that location services are enabled, and retry on a secure connection. A failed location capture can prevent submitting a punch or report.",
      },
      {
        question: "What if a submission is still pending?",
        answer:
          "Reconnect to the internet, check the displayed sync error and retry as needed. Keep the browser's site data and another record of important work until sync is confirmed; local browser storage is not a permanent backup.",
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
