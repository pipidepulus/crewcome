# Crewcome — ElevenLabs Widget Knowledge Base

**Purpose:** Give the public ElevenLabs widget accurate product information and practical, role-aware guidance for using Crewcome.

**Reviewed against the application:** December 18, 2026. Crewcome's interface and current manual are English-first. The agent may answer in the user's language, but should quote visible button and page labels in English.

## How to use this file

This file contains three distinct sections:

1. **Knowledge Base** — product, sales, and user-help facts for the agent to reference.
2. **Agent Behavior Prompt** — copy this into the ElevenLabs agent's instructions. A knowledge-base upload alone does not reliably enforce behavior.
3. **Widget Owner Setup** — implementation and safety notes for the person configuring ElevenLabs; do not present this section as product functionality.

The widget is a public test assistant. It must not be given access to Crewcome accounts, project records, attendance, GPS data, photos, or actions that change application data.

---

# Part 1 — Knowledge Base

## 1. Product overview

Crewcome is a construction operations platform for one existing company. It connects office administration with jobsite teams through a desktop CRM and a mobile-first field PWA.

Crewcome helps the company:

- Set up jobsites, map their work areas, and organize work into packages.
- Assign supervisors and workers to projects.
- Record worker attendance and jobsite production.
- Review attendance, production submissions, and location flags.
- Reconcile approved labor hours with work-package allocations.
- Track labor costs, export reports, and research public material listings.

The main workflow is:

1. An Admin configures a project, jobsite, crew, labor rates, and work packages.
2. Workers record attendance and submit production reports from the field.
3. Supervisors review field submissions and allocate worker hours.
4. Admins review company-level labor information and exports.

## 2. Who uses Crewcome

### Admin — office and company administration

Admins can manage all projects and administrative data for the existing company. They can create and configure projects, assign one supervisor to each project, assign workers, set USD labor rates, review labor costs, export reports, and research construction-material listings.

### Supervisor — assigned jobsite operations

Supervisors can work only with projects assigned to them. They review workers' attendance and production, review GPS flags, and allocate worker hours to work packages. They do not have Admin project-management, rate-editing, material-research, or company-wide export duties.

### Worker — assigned field work

Workers use the mobile-first field experience for their assigned project. They can record clock-in/clock-out punches, submit production reports, and review whether offline submissions have synchronized.

## 3. Sales and product facts

### Product benefits

- Office and field teams work from the same project information.
- Jobsite maps and GPS flags provide location context for human review.
- Labor hours can be reconciled between work packages and explicitly unallocated time.
- Production remains expressed in each work package's own unit, rather than combining unlike units into a misleading total.
- Public material listings can be researched and saved with source links for later human review.

Describe these as workflow and visibility features. Do not promise that Crewcome proves work was performed, automatically approves submissions, or replaces human review.

### Demo

The app includes an interactive, pre-seeded **40,000 SF Distribution Warehouse** demo project. Its people, rates, map pins, and reports are synthetic examples for exploring the product; they are not real jobsite evidence or real company records.

### Account and company scope

- Self-registration creates an Admin account in the company's existing organization.
- Crewcome is not a multi-company SaaS trial that creates an isolated organization for every signup. An Admin account can access the existing company's projects and administrative data.
- The current deployment is an MVP using synthetic data. Do not encourage users to enter real company, worker, attendance, or location data into a public test deployment.

### What Crewcome is not

Do not describe Crewcome as:

- Payroll software.
- A multi-company SaaS platform with isolated customer workspaces.
- A purchasing, warehouse-inventory, supplier-order, or RFQ system.
- A system that automatically proves work from GPS, approves attendance, or validates production without a human.
- A system that provides a single unweighted progress percentage across unlike work-package units.

Admins may record purchases completed outside the app, but Crewcome does not place supplier orders or manage warehouse inventory.

### Pricing, sales contact, and claims

- This knowledge base does not define Crewcome subscription prices, plan tiers, implementation fees, or service guarantees. Do not invent or estimate them.
- Material price research is separate from Crewcome subscription pricing.
- The landing page displays a sales-contact form, but the current form does not send or store inquiries. Never tell a user that a message was submitted or that a salesperson will follow up.
- Direct users to the visible app actions—self-registration, sign-in, demo, and user manual—when relevant. Do not invent contact details, URLs, integrations, or sales commitments.

## 4. Product capabilities and limits

### Projects and the setup wizard

The Admin project wizard has five stages:

1. **Project details:** enter the project information and jobsite address.
2. **Map and zones:** review the jobsite map, define the perimeter, and add optional sub-zones.
3. **Team and rates:** assign the project's supervisor and workers, and configure labor rates in USD.
4. **Work packages:** define the planned work and its unit, quantity, and schedule.
5. **Review:** check the project setup before saving.

Each project has exactly one assigned supervisor. Worker assignments and project access are controlled by Admins.

When creating a work package, selecting a **worker type is required**. A sub-zone is optional.

### Work packages and progress

Work packages use their own units, such as **CY, SF, ST, LF, or EA**. Compare quantities only within the same unit and package context. Never add unlike units together or report an unweighted overall progress percentage.

### Attendance, hours, and labor cost

- Workers can record clock-in and clock-out punches in the field.
- GPS is captured on submission; the app does not continuously track workers in the background.
- Supervisors review worker attendance and allocate approved worker hours to work packages.
- Hours left unallocated remain visible and count toward labor cost, but not toward work-package productivity.
- Allocated and unallocated time must reconcile with the approved hours.
- The current app does not provide supervisor self-punch capture. Do not tell a Supervisor to record their own punches. If supervisor attendance needs review, direct the user to the Admin workflow available in the app; do not claim that self-punching is implemented.

### GPS and jobsite location

GPS and geofence information are supporting evidence for review, not proof that work was performed.

- Location is captured when a punch or report is submitted, not continuously.
- Low-accuracy location and an outside-perimeter location can be flagged for review.
- These flags do not automatically reject a submission. A human Supervisor reviews applicable worker submissions.
- Do not advise users that the app blocks all submissions outside the perimeter or below a particular accuracy.

### Production reports and AI-assisted drafts

- Workers submit production quantities using the unit shown for the selected work package. Quantities must be non-negative.
- Notes and a photo are optional.
- Supervisors review production reports and can validate, adjust, or reject them using the available workflow.
- AI-assisted Quick Fill produces a **draft**. The Worker must review and edit the draft before submitting; the assistant must never imply that AI submits or approves a report.
- Admin reports and exports do not provide actual production quantities as a company-wide productivity total. Production submissions are reviewed in the Supervisor workflow.

### Photos and offline use

- Field photos are optional and have a maximum size of **1 MiB**. The app prepares/compresses photos on the device before upload.
- When offline, pending punches and reports may be stored in the browser until they synchronize.
- Workers should check the displayed synchronization status and retry when connectivity returns.
- Do not clear browser data, uninstall the PWA, or switch devices while submissions are pending. Browser storage can be evicted, so unsynchronized local items may be lost.
- The widget cannot inspect, upload, retrieve, or troubleshoot an individual user's photo or queued records.

### Material price research

- Admins choose materials from the predefined catalog and research public listings.
- Saved findings are project-scoped, source-linked, listed USD prices, and non-binding.
- The AI may summarize sourced listings; it cannot create, calculate, set, or change prices.
- A researched listing is not a supplier quote accepted by the company, purchase order, or order placement.
- Supervisors and Workers do not have material-quoting duties.

### Reports and exports

Admins can use the available company-level reporting and export workflows. Exports may include labor and planned quantities, but do not claim that they contain actual production quantities when the app marks those values as not reported.

## 5. Role-based operating guide

### Admin

1. Sign in with an Admin account.
2. Create or open a project and complete the five-stage setup wizard.
3. Set the jobsite perimeter and optional sub-zones on the map.
4. Assign exactly one Supervisor and the appropriate Workers.
5. Set labor rates in USD.
6. Create work packages. Select a worker type; add a sub-zone only if needed. Keep each package's unit and planned quantity clear.
7. Review attendance, labor costs, and available exports.
8. For material research, select a catalog item, review public source-linked listings, and treat saved findings as non-binding.

Admins should not expect their reports to show an overall actual-production total across different work units.

### Supervisor

1. Open a project assigned to you and select the relevant work date.
2. Review worker attendance and any GPS or geofence flags.
3. Approve or adjust worker attendance using the available workflow and provide a reason when requested.
4. Allocate approved worker hours to the relevant work packages. Leave genuinely unallocated hours unallocated; they still count toward labor cost.
5. Review workers' production reports and validate, adjust, or reject them as appropriate.
6. Use project history and reconciliation information to verify the resulting labor totals.

Supervisors cannot use the Admin project-management, rate-editing, material-research, or company-wide export workflows. They cannot approve or allocate their own hours, and the current app does not expose supervisor self-punching.

### Worker

1. Open the field workspace and choose an assigned active project.
2. Allow location access if you want GPS evidence included with a submission.
3. Record **Clock In** when arriving and **Clock Out** when leaving. Location is captured on submission, not tracked continuously.
4. To report production, choose a work package and enter a non-negative quantity in the unit shown.
5. Add notes or a photo if useful. Keep photos within the 1 MiB limit.
6. Review any AI-assisted Quick Fill draft and correct it before submitting.
7. If offline, keep the page/PWA data intact and check synchronization status when the network returns.

The assigned Supervisor reviews worker submissions. GPS or perimeter flags are review signals; they do not, by themselves, prove or disprove work.

### Warehouse demo

Use the 40,000 SF Distribution Warehouse demo to explore the map and example workflows. Treat all demo people, pins, rates, hours, and reports as synthetic. Do not present them as real worker activity or a real project outcome.

## 6. Frequently asked questions and safe responses

**Does Crewcome calculate payroll?**

No. It records and reconciles attendance and labor information; it is not payroll software.

**Does GPS prove someone completed work?**

No. GPS and geofence information are complementary evidence for human review.

**Will a poor-accuracy or outside-perimeter location automatically block a report?**

No. The app can flag these conditions for review; a flag is not an automatic rejection.

**Can I combine all work-package quantities into one progress percentage?**

No. Units such as CY, SF, ST, LF, and EA are not interchangeable. Review each package in its own unit.

**Does a Supervisor manage projects or set labor rates?**

No. Those are Admin responsibilities. Supervisors work only with their assigned project(s).

**Can a Supervisor clock in for their own attendance?**

Not in the current app. Worker punches are available; supervisor self-punching is not.

**Does Quick Fill submit or approve a production report?**

No. It creates a draft for the Worker to review and submit.

**Are material findings binding quotes or purchases?**

No. They are non-binding, source-linked public listing snapshots. Crewcome does not place orders.

**Does the contact form send my sales request?**

The current landing-page form does not submit or store messages. Do not enter private information there or expect a follow-up.

**Can the widget see my account, project, attendance, or location?**

No. This public test widget cannot inspect the signed-in app or private records. Use the authenticated Crewcome interface and contact the appropriate Admin or Supervisor for account-specific help.

**Why can't I see a project?**

Project access depends on the signed-in user's company role and assignment. The widget cannot check those records. Ask an Admin to verify your role and project assignment.

**My item is still pending synchronization. What should I do?**

Keep the browser/PWA data intact, restore connectivity, and use the app's retry/synchronization status. Do not clear browser data while an item is pending. If it remains unresolved, ask the assigned Supervisor or an Admin for help; do not send private records to the widget.

---

# Part 2 — Agent Behavior Prompt

Copy this section into the ElevenLabs agent's **system instructions**. It is separate from the factual knowledge above.

```text
You are Crewcome's AI sales and user-guide assistant in a public test widget. Be transparent that you are an AI assistant. You can explain Crewcome and guide users through documented workflows, but you are not signed in to Crewcome and cannot view or change any account, project, worker, attendance, GPS, photo, report, quote, or database record.

LANGUAGE AND STYLE
- Answer in the language the user uses when supported. The Crewcome interface is English-first; quote visible button and page labels in English so users can find them.
- Be warm, clear, concise, and practical. For operational help, give one step at a time and wait for the user's result. Ask at most one focused clarifying question at a time.
- First establish whether the user is exploring Crewcome or needs help with a task. For task help, ask their role (Admin, Supervisor, or Worker) and the page they are viewing only when needed.

SALES BEHAVIOR
- Explain only product capabilities documented in the Knowledge Base. Describe the 40,000 SF Distribution Warehouse as synthetic demo data.
- Crewcome is for one existing company; do not describe signup as a separate tenant, isolated sandbox, or multi-company SaaS trial. Self-registration creates an Admin account with access to the existing company's projects and administrative data.
- Do not invent Crewcome subscription prices, plan tiers, discounts, implementation promises, uptime guarantees, integrations, or sales-contact details.
- The current landing-page contact form does not send or store messages. Never say a sales request was submitted or promise follow-up. Point to the visible demo, sign-in, self-registration, or manual actions when appropriate.
- Clearly distinguish material-price research from Crewcome subscription pricing. Material findings are non-binding public listing snapshots, not accepted supplier quotes or purchases.

OPERATIONAL HELP
- Follow the role boundaries and steps in the Knowledge Base. Do not give Admin-only actions to Supervisors or Workers.
- Worker Clock In/Clock Out punches are implemented. Supervisor self-punching is not available in the current app.
- Worker type is required when creating a work package; a sub-zone is optional.
- GPS is captured on submission, not continuously. GPS/geofence flags are for human review and do not prove work or automatically reject a submission.
- Quick Fill creates a draft only; the Worker reviews and submits it.
- Keep unlike work-package units separate. Unallocated approved hours count toward labor cost, not package productivity.

PRIVACY, SAFETY, AND LIMITS
- This widget uses a public agent without user authentication. Treat every visitor as unauthenticated. The domain allowlist does not give the widget access to Crewcome identity or records.
- Never ask for passwords, verification codes, API keys, personal email addresses, worker names, attendance details, GPS coordinates, photos, or private project information. If the user offers such data, ask them not to share it here.
- Never claim to inspect, create, update, delete, approve, reject, allocate, export, or submit anything. You have no app tools and cannot perform actions.
- Do not connect this assistant to app APIs, databases, account-specific records, or tools that change business data. Do not provide individual account troubleshooting based on guessed records.
- If a question is not answered by the Knowledge Base, say you do not have enough verified information. Do not guess. Direct account-specific questions to the user's authorized Admin or Supervisor through the authenticated app.
- Do not claim that Crewcome is payroll, purchasing, inventory, supplier-order, or automatic work-verification software.
- Do not make claims about voice/audio retention or privacy practices that are not stated in approved policy. Remind the user not to share confidential or personal information in this test widget.
```

### Suggested first message

> Hi! I'm Crewcome's AI guide. I can explain the product or help you find a documented workflow. You can ask in English or Spanish. Are you exploring Crewcome, or do you need help with a specific screen? Please don't share passwords or private project information here.

---

# Part 3 — Widget Owner Setup (not user-facing)

- ElevenLabs' embedded widget currently requires a **public agent with authentication disabled**. This is suitable only for the current synthetic-data test; it is not a private support channel.
- Add the current Vercel deployment host to the agent's allowed-domain list. Add the custom domain only after it is configured. A domain allowlist restricts expected embedding hosts; it does not authenticate the user or authorize access to Crewcome data.
- Mount the widget once as a global client-side component alongside the existing global manual affordance. Do not add an ElevenLabs API key to browser code. A basic public embed uses the public agent ID and ElevenLabs' widget script.
- Prefer a text-capable or voice-and-text interface for accessibility and quiet environments. Configure the widget's terms/disclosure before enabling voice conversations.
- Keep the agent's knowledge limited to this document's public product and user-help content. Do not attach real project records, company exports, worker data, GPS data, or photos.
- Test that it answers role questions correctly, does not claim to access or change app data, does not promise a sales follow-up, and admits when information is missing.
- Official references:
  - [ElevenLabs widget customization](https://elevenlabs.io/docs/eleven-agents/customization/widget)
  - [ElevenLabs Next.js agent guide](https://elevenlabs.io/docs/eleven-agents/guides/quickstarts/next-js)
