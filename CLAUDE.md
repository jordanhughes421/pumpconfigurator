# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Magnum Opus** — a web-based rotodynamic pump selection, configuration, and performance modeling application. Users input a duty point (flow, head, NPSH, fluid), select certifications, and the system returns ranked pump candidates. Users configure each pump with per-component materials, motor/driver, baseplate, seal, and view real-time performance curves with interactive trim/speed sliders. The system validates all constraints and produces a compliance-audited configuration.

## Key Documents

- **`ROADMAP.md`** — Feature roadmap organized by priority tier (P0-P3) and milestone. This tells you WHAT to build next.
- **`docs/M0 - Component Catalog, Properties, and Lubrication Spec.md`** — M0 build spec (complete): component part numbers/drawings, configurable properties, lubrication system, selection engine bug fix.
- **`Magnum Opus - Comprehensive Pump Design and Configuration Application.md`** — Full engineering reference (~4,400 lines, 9 sections, 4 appendices). This tells you WHY. Consult it for domain context, engineering rationale, certification constraint details, and seed data (Appendix B: 117+ materials, Section 1.5: 380+ component definitions).
- **`docs/archive/Magnum Opus - Implementation Spec for Claude Code.md`** — Original build spec (Phases 1-6, now complete). Archived for reference.

## Tech Stack (as implemented)

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 / TypeScript 5 / Vite 6 / Tailwind CSS 3 |
| State | Zustand 4 |
| Charting | D3.js v7 with React wrapper |
| API | Node.js 20+ / Express / TypeScript |
| Database | PostgreSQL 16 (Docker Compose) |
| ORM | Prisma |
| Compute | Python 3.11+ / FastAPI (future — not yet needed) |
| Cache | Redis 7+ (future — not yet needed) |
| Monorepo | pnpm workspaces |

## Project Structure

```
pumpconfigurator/
├── apps/
│   ├── api/          # Express API + Prisma ORM (Phase 1-6 + M0 complete)
│   │   ├── src/
│   │   │   ├── routes/       # pumps, materials, certifications, components, curves, geometry, projects, configurations, motors, baseplates
│   │   │   ├── services/     # selectionEngine, curveEngine, materialEngine, certificationEngine, validationEngine, correlationEngine, modelParts, partNumbering, hydraulics, constructions, bom, miscItems, pricing
│   │   │   └── middleware/   # validateRequest
│   │   ├── prisma/
│   │   │   ├── schema.prisma # 25+ tables
│   │   │   └── seed/         # Fixtures (pumps, materials, certs, curves, motors, baseplates, geometry, properties, lubrication rules)
│   │   └── scripts/verify.ts # Smoke tests for all phases (1-6)
│   ├── web/          # React 18 + Vite + Tailwind + Zustand + D3.js (Phase 5-6 + M0 complete)
│   │   └── src/
│   │       ├── pages/        # ProjectList, ProjectDetail, Selection, Configurator, GeometryDashboard, ModelGeometry, ImpellerDetail, VoluteDetail, Correlations, Catalog
│   │       ├── components/   # HQChart, HydraulicTab, MaterialsTab, MotorTab, BaseplateTab, ComplianceTab, CertificationBar
│   │       ├── stores/       # Zustand: project, selection, configuration, curve, geometry, catalog
│   │       └── lib/          # API client (apiGet, apiPost, apiPut, apiDelete)
│   └── compute/      # Python microservice (future)
├── packages/
│   └── shared/       # Types, constants, curve math (dual ESM + CJS)
│       └── src/
│           ├── constants.ts      # HI types, certs, materials, modification codes, lubrication types, etc.
│           ├── types.ts          # 15 interfaces (DutyPoint, CurveSet, etc.)
│           ├── curveEngine.ts    # Polynomial (Horner), cubic spline, linear interp
│           ├── affinityLaws.ts   # Speed/trim scaling with Pfleiderer correction
│           └── operatingPoint.ts # Brent's method solver
├── docker-compose.yml  # PostgreSQL 16
└── pnpm-workspace.yaml
```

## Build Phases

1. **Database, Seed Data & Core Types** ✅ — Prisma schema (20+ tables), migrations, seed pipeline (3 families, 5 models, 12 sizes, 25 components, 8 materials, 14 certs), shared types/constants, read-only API
2. **Selection Engine API** ✅ — POST duty point → ranked pump candidates with BEP/efficiency/NPSH scoring, constraint filtering, detail endpoints
3. **Performance Curve Engine** ✅ — Polynomial/spline/linear evaluation, affinity law scaling (speed + trim), Brent's method operating point solver, 3 API endpoints, sample curves for all 12 sizes
4. **Material Selection & Certification Engine** ✅ — 5-step material filtering pipeline, 14 certification rules (NSF61/372/BABA/FM/API610/ATEX/etc.), validation engine (completeness, lead average, BABA, galvanic), 83 component-material options, 32 cert mappings
5. **Configuration UI** ✅ — React 18 + Vite + Tailwind + Zustand + D3.js, project/config CRUD, tabbed configurator (Hydraulic, Materials, Motor, Baseplate, Compliance), interactive H-Q chart with client-side curve scaling, motor/baseplate seed data, CORS
6. **Geometry/Curve Customization Module** ✅ — Impeller/volute geometry CRUD, modification tracking with before/after diffs, test results with before/after data points (up to 20 pts) and D3 overlay charts, correlation analysis with linear regression, D3 scatter chart, geometry dashboard and detail pages with full CRUD (edit/delete), catalog browsing page, expanded API DELETE endpoints with cascade deletes
7. **M0: Component Catalog, Properties & Lubrication** ✅ — Part numbers with model applicability, lubrication compatibility, and certification compliance tags; linked drawings; dynamic configurable properties per component (admin-defined, collapsible in Materials Tab); pump-level lubrication system (global for OH/BB, per-bearing-group for VS) with component BOM filtering, material option filtering, and certification-constraint rules (API610, FM); selection engine head tolerance bug fix

8. **Seed coverage for all 18 HI types** ✅ — Component lists for OH2–OH6, BB2–BB5 and VS1–VS7 generated from the v4.1 Section 1.5 tables (`scripts/generateComponentDefinitions.ts` → `fixtures/componentDefinitionsV41.ts`, 411 rows); 46 more Appendix B materials with certification rows; role-based component-material options; sample families, sizes and specific-speed-shaped curves for every type (`fixtures/pumpFamiliesExpanded.ts`, `fixtures/curveShapes.ts`). OH1 and BB1 components are still on the legacy keys (`wear_ring_casing`, `mechanical_seal`, …) that the UI and validation engine reference.

9. **Model engineering data for quoting** ✅ — Per-model parts list with usage, quantity, spare class and allowed materials (`services/modelParts.ts`, `ModelPart`, `ModelPartMaterial`); user-defined part number patterns plus external and pattern numbers (`services/partNumbering.ts`, `Part`, `NumberingScheme`); impeller and volute (casing, diffuser) combinations with their own trim range, chosen per configuration (`services/hydraulics.ts`, `ModelHydraulic`); construction presets, named material sets applied in one step (`services/constructions.ts`, `ModelConstruction`); a BOM generated from the configuration with spares view and CSV (`services/bom.ts`, `pages/BomPage.tsx`). Model setup lives at `/catalog/models/:modelId` (`pages/ModelSetupPage.tsx`). Each service keeps pure rule functions at the top (unit tested, no database) and data access below; errors are `ModelPartError(status, message)`. The design and remaining phases (pricing, quotes, data sheet formats) are in the "Quoting, data sheets and part numbers" design doc.

10. **Pricing** (in progress) — Dated price books with optional prices per pump size (base), construction, single part, motor, drive, baseplate, seal and coupling (`services/pricing.ts`, `PriceBook`, `PriceEntry`, `routes/priceBooks.ts`); one book is active. `GET /api/configurations/:id/price` returns the build-up; a line with no price is "not priced", never zero. `POST /api/price-books/sample` generates the "Sample prices" book by formula; anything priced from it must show the sample banner. Miscellaneous BOM items (`services/miscItems.ts`, `MiscItem`) carry their own unit price. Screens: Catalog, Prices (`components/PricesPanel.tsx`) and the price build-up on the BOM page. Cost is internal: `seesCost(role)` (admin, or sign-in off) decides who receives it, and everyone else gets the price build-up through `withoutCost`, a price book with `costs_hidden`, miscellaneous items without `unit_cost`, and no price import or filled download. `quoteMargin` gives a quote's cost and margin after discount (`getQuote(...).margin`, the admin-only panel on `pages/QuotePage.tsx`); the cost at issue is kept in `quote_revision.total_cost`, never in the snapshot. Anything new that carries cost must go through `seesCost`. Lead time is `price_entry.lead_time_weeks` per item: `longestLeadTime` makes the pump's lead time that of its slowest item (`lead_time_weeks`, `lead_time_item` on the build-up and on each quote line), the quote prints the slowest pump unless a lead time is typed on the quote, and no figure prints while a pump has none.

11. **Shared parts** ✅ — A part used by several models has one owner; other models' parts point at it (`Part.sharedPartId`, `services/sharedParts.ts`) and show the owner's part number, pattern number, revision and price. Edits from any model land on the owner. "Where used" and "Use an existing part" are in Model setup, Part numbers. Impellers and volutes can be paired on models other than their own (`services/hydraulics.ts`, `searchHydraulicParts`). A numbering pattern without the model code or a running number (preset "Pump type, item, material") repeats across models: `generatePartNumbers` then reports the clash and the user chooses `on_clash: "share"` (same part) or `"suffix"` (different part, number gets -2, -3).

12. **Life cycle cost** ✅ — Purchase, installation, energy and maintenance over the pump's life in today's money (`packages/shared/src/lifeCycleCost.ts`, pure and unit tested from the API). Inputs are saved per pump in `pump_configuration.lcc_inputs` through the configuration PUT (`lcc_inputs`). Printable sheet at `/projects/:projectId/configure/:configId/life-cycle` (`pages/LifeCyclePage.tsx`), linked from the configurator, data sheet and BOM. The purchase price comes from the price build-up and carries the sample banner.

13. **Quotes with revisions** ✅ — A quote gathers pumps of one project with quantities, discount and terms (`services/quotes.ts`, `Quote`, `QuoteLine`, `QuoteRevision`, `routes/quotes.ts`). The current state is priced live; `POST /api/quotes/:id/issue` freezes it as a JSON snapshot, revision 0, 1, 2, ... An issued revision never changes and records who issued it (`issued_by`, the signed-in person). Discount limits per role are in Settings (`company_settings.max_discount_*_pct`, `GET/PUT /api/settings/discount-limits`); `discountCheck` blocks issuing a quote whose discount is over the issuer's limit until an admin approves it on the quote (`POST /api/quotes/:id/approve-discount`, `quote.discount_approved_*`); admins and an app with sign-in off have no limit. `compareSnapshots` lists exactly what differs between two revisions or a revision and the current state (`GET /api/quotes/:id/compare?from=0&to=live`). Screens: `pages/QuotePage.tsx` (`/quotes/:quoteId`, `?rev=N`, `?compare=a..b`, "Show prices" off gives a technical offer), `components/QuoteList.tsx` on the project page and at `/quotes`; quotes are in the global search.

14. **Version control of model data** ✅ — A model revision is a complete JSON snapshot of the model's engineering data (model fields and sizes, parts and allowed materials, part numbers, constructions, combinations, miscellaneous items, curve sets) with author and reason (`services/modelRevisions.ts`, `ModelRevision`). Revisions are recorded explicitly (0, 1, 2, ...), compared with `compareModelSnapshots`, and restored section by section; restore records unrecorded changes first and never deletes items that configured pumps use. Issuing a quote pins each line's `model_revision` (`pinRevision`). Screen: Model setup, History (`components/ModelHistory.tsx`). When model engineering data gains a table, add it to `takeSnapshot`, the comparison and the restore. The author is the signed-in person, or a typed name while sign-in is off.

**Tests.** Rules live in pure functions with a `*.test.ts` next to the service; add cases when a rule changes. The main flows (duty point, selection, configurator, data sheet, BOM, quote) are covered in `apps/e2e/tests` and run in CI on every PR, and every e2e test fails on a page error or a 5xx from the API. When a screen in those flows changes its labels or roles, update the matching test in the same PR.

15. **Drawings and documents** ✅ — One table and one editor for drawing numbers, CAD models and other documents on any record (`DocumentLink` with `ownerKind` part | impeller | volute, `services/documentLinks.ts`, `routes/documents.ts`, `components/DocumentLinks.tsx`: `<DocumentLinks ownerKind ownerId />` and `<DocumentRef doc />`). Links are web addresses (http or https only); files are not uploaded. A shared part's documents hang on the owning part. BOM lines carry the documents of the part and of the chosen impeller or volute; "where used" lists them; model revisions snapshot and restore them with the part numbers. To attach documents to a new kind of record, add its kind to `OWNER_KINDS` and `resolveOwner`.

16. **Sign-in and roles** ✅ — Built-in accounts: email and password, a session token sent as `Authorization: Bearer` (`services/auth.ts`, `middleware/auth.ts`, `routes/auth.ts`, `AppUser`, `AppSession`). The app is open until the first admin account is created in Settings, Users and sign-in; after that every `/api` request needs a session. Everyone signed in can read everything; a write is allowed by role per area (`areaOf(method, path)` and `AREA_ROLES`: sales changes projects, pumps and quotes; engineering also the catalog and model data; admin also prices, company settings and users). A new route under `/api` counts as catalog unless `areaOf` says otherwise, and a POST that only calculates goes in `READ_ONLY_POSTS`. On the web, `lib/auth.ts` gives `useAuth()` (`user`, `role`, `can(area)`; `can` is always true while sign-in is off), `components/SignIn.tsx` has `AuthGate` and the header `UserMenu`, `components/UsersPanel.tsx` is the Settings section. Model revisions take the signed-in person's name. There is no password reset by email: an admin sets a new password.

17. **Data sheet formats and dimensions** ✅ — A model offers data sheet formats (`house` always, `hi`, `api610`, `nfpa20` by pump type; `packages/shared/src/dataSheets.ts`: `formatsForType`, `defaultFormats`, `availableFormats`, `chooseFormat`), stored in `pump_model.data_sheet_formats` (null = defaults of the type). The format picked on a pump's data sheet is saved in `pump_configuration.data_sheet_format`; without one the project's certifications choose (NFPA20, FM, UL448 give the fire pump sheet, API610 the API 610 style). The formats arrange the same data in the style of each standard and say so in the footer; they are not the published forms. `firePumpPoints` reads churn, the 150 % point and the largest power from the trimmed curve. Outline dimensions are a list per pump type (`dimensionTemplate`) plus a model's own rows (`ModelDimension`, `services/dimensions.ts`, lengths in mm or text such as a flange rating); only rows with a value print. Screen: Model setup, Dimensions and data sheets (`components/DataSheetSetup.tsx`, `state={{ view: 'datasheets' }}`); model revisions snapshot and restore both as the section `dimensions`. Liquid and suction details of a pump (`fluid_name`, `fluid_viscosity_cst`, `vapor_pressure_bar` absolute, `suction_pressure_bar` gauge, plus `fluid_sg` and `fluid_temp_c`) are checked by `parseLiquidDetails`, saved through the configuration PUT and edited in `components/LiquidDetails.tsx` on the data sheet page; they print and do not change selection or curves. A new format needs an entry in `DATA_SHEET_FORMATS`, its type rule, and its section order in `pages/DataSheetPage.tsx`.

18. **Bulk import** ✅ — Load catalog data from Excel or CSV under Catalog, Import (`components/ImportPanel.tsx`, `routes/import.ts`). Kinds: pumps (families, models and sizes, one row per size; the only way to add sizes besides the seed), materials, motors, drives, parts lists (usage, quantity, spare class), part numbers (your own number, pattern number, revision) and prices (into one price book). `services/importTable.ts` is pure: CSV parsing, heading matching, cell checks, row diff. Each kind has columns and a pure `plan...` function with unit tests (`bulkImport.ts`, `importPumps.ts`, `importParts.ts`) and a handler in `HANDLERS` (`current` for the download, `plan`, `save`). `previewImport` changes nothing; `applyImport` re-reads the file and saves in one transaction. Imports only add and update, a blank cell leaves the current value, and every row reports New, Changed, No change, Skipped or Problem with a plain-language reason. Parts lists and part numbers update what Model setup built; they do not create parts. To add a kind: columns, a plan function with tests, a handler, and a `SEE_IN` entry in the panel. Checking a file needs no role; saving needs the catalog role, or the prices role for prices (`areaOf` in `services/auth.ts`).

19. **Error monitoring** ✅ — Problems on the live site are recorded in the app's own database, with no outside service (`services/errorMonitor.ts`, `routes/errors.ts`, `ErrorGroup`, `MonitoringSettings`). The API records every unhandled error (the last middleware in `index.ts`, plus `unhandledRejection` and `uncaughtException`); the web app reports uncaught errors and crashed screens (`lib/errorReporting.ts`: `installErrorReporting`, `reportError`; `components/ErrorBoundary.tsx` around the routes) to `POST /api/errors/report`, which is open, rate limited and always answers 204. The same message in the same place is one group with a count (`fingerprintOf`); browser noise is dropped (`isNoise`). A new problem, or a resolved one that comes back, posts to the alert webhook (Slack, Teams or Discord; saved in Settings or `ALERT_WEBHOOK_URL`), at most once an hour per problem. Screen: Settings, Problems on the live site (`components/ErrorsPanel.tsx`), for admins, with the open count on the Settings link. An expected failure must answer 4xx with a plain message, so only real faults reach the list. `recordError` never throws.

20. **Customer link** ✅ — An issued quote gets a link the customer opens without an account (`/q/<token>`, `pages/PublicQuotePage.tsx`, outside `AuthGate` and the app header): the latest issued revision, read-only, with print and accept. `services/quoteShare.ts` (`QuoteShare`, one per quote; `quote.accepted_*`), `routes/public.ts` under `/api/public`, which `requireAuth` lets through and which is rate limited. `publicSnapshot` builds what the customer may read field by field from the frozen snapshot: no price build-up, internal ids, price book name, cost or margin, and no amounts at all on a link without prices. A new snapshot field stays internal until it is listed there. `offerState` decides whether the offer can be accepted (complete, priced, within validity, once); accepting sets the quote to won, records who, when, revision and purchase order, and posts to the alert webhook (`sendNotice`). After acceptance the link keeps showing the accepted revision. The link is managed in the "Customer link" section of `pages/QuotePage.tsx` (`PUT`/`DELETE /api/quotes/:id/share`); `?preview=1` is the seller's look and is not counted as a view. Anything else a person without an account may reach goes under `/api/public` with its own token check.

21. **Systems** ✅ — The system a pump runs against, saved per pump in `pump_configuration.system_curve` through the configuration PUT (`system_curve`, checked by `parseSystemInputs`; null removes it): static head, friction loss at the design flow, static head variation, arrangement (`single`, `parallel`, `series`) with 2 to 6 identical pumps, variable speed and its lowest speed. `packages/shared/src/systemCurve.ts` is pure and unit tested from the API (`services/systemCurve.test.ts`): `solveSystem` (where the running pumps meet the system, or why not: `no_flow`, `past_end_of_curve`), `stagingPoints` (1 to all pumps running), `speedPoints` and `speedForFlow` (reduced speed by the affinity laws, with the saving against throttling), `perPumpSystem` (the system as one pump of the set sees it, for the single pump chart). The design flow is every parallel pump at its duty flow. Screen: `pages/SystemPage.tsx` at `/projects/:projectId/configure/:configId/system` (a printable sheet, `components/SystemChart.tsx`, findings in `lib/systemNotes.ts`), in `PumpPageTabs`; the Hydraulic step's system curve card edits the same saved system and the data sheet prints a System section and the system curve when one is saved.

22. **Demo mode** ✅ — "Take the tour" on the project list (or a link ending in `/?tour=1`) builds one sample project and walks through it in nine steps: project, ranked pumps, live curve, materials, data sheet, BOM and price, quote, customer link, finish. `services/demo.ts` (`startDemo`, `getDemo`, `removeDemo`, `routes/demo.ts` at `/api/demo`, projects role) picks the pumps with the selection engine for `DEMO_DUTIES`, issues the quote `DEMO-0001` (outside the Q series, and without pinning model revisions) and turns on its customer link. Everything hangs on the project marked `project.is_demo` and goes with it; a sample price book is put in use only when no book is active and the person may see prices, and is removed with the demo (`project.demo_price_book_id`). The steps are pure in `packages/shared/src/tour.ts` (`tourSteps`: title, text, path, optional `highlight` selector, `search`, `link`), tested from the API; `stores/tourStore.ts` keeps the place for the browser tab and `components/Tour.tsx` has `TourPanel` (in the shell) and `TourButton`. A new step is one entry in `tourSteps` plus the test; a screen that wants a ring gives the element a `data-tour` name. Anything the tour creates must be removed by `removeDemo`.

23. **Motors and drives** ✅ — The motor catalog (`MotorOption`: frame, efficiency class, full load efficiency, `full_load_amps`) and variable speed drives (`DriveOption`, `services/drives.ts`, `routes/drives.ts`, Catalog, Drives: `components/DrivesPanel.tsx`). A pump's drive is `pump_configuration.drive_option_id` (null = fixed speed), set through the configuration PUT (`drive_option_id`) and chosen on the Motor step under the motor list (`components/DriveChoice.tsx`). Sizing is in `packages/shared/src/driveSizing.ts`, pure and unit tested from the API: a drive fits when its normal duty output current covers the motor's full load current at the same voltage class (`driveFit`, `recommendDrive`); a motor with no nameplate current gets an estimate that says so (`motorFullLoadAmps`). `driveMessages` adds warnings and advisories to the validation result. The drive is a price kind (`drive`) in the price book, a driver line of the price build-up, a line on the BOM, a field of the quote snapshot (`drive`), and rows of the data sheet's Driver section. Motors and drives are bulk import kinds (`services/importDrivers.ts`, matched on the model number; motor power in kW or hp). `GET /api/motors/options?modelId=` offers the motors linked to the model plus every motor linked to no model, so imported and typed motors show on all pumps. Sample ranges are in `fixtures/driveOptions.ts`.

24. **Duplicate a job** ✅ — "Duplicate job" on the project page copies a project as the start of a similar one (`services/duplicateJob.ts`, `POST /api/projects/:id/duplicate` with `name`, `include_quotes`): every pump with everything chosen on it (`copyConfiguration`, also behind the pump's own Duplicate, `POST /api/configurations/:id/duplicate`), and the quotes as new drafts with customer, terms, discount and quantities (`draftQuoteFields`). Issued revisions, customer links, acceptance and discount approvals never copy, and the copy is never a demo project. When a pump gains a child table, copy it in `copyConfiguration`.

**Keep features connected.** Every new screen links into the existing flow (model setup, configurator, data sheet, BOM, prices, later quotes) in both directions, and reuses the shared patterns: `confirmDialog`, save-on-blur fields, `useUnits`, `humanize`, the white printable sheet of the data sheet and BOM. `ModelSetupPage` and `CatalogPage` open a tab named in the link state (`state={{ view }}`, `state={{ tab }}`).

## Critical Domain Rules

- **Certification propagation is the hardest part.** Toggling a certification must re-filter ALL material dropdowns across ALL components. Pre-compute and cache filtered material matrices per (hi_type_code, certification_set) in Redis.
- **Component lists are per HI type, not per family.** Always query by exact `hi_type_code` (e.g., OH1 has 19 components, OH5 has 13). Never query by family prefix.
- **Per-stage components multiply.** A 10-stage BB2 has 10× impellers, wear rings, bushings, center sleeves — each needing material selection. UI should support "apply to all stages" with per-stage override.
- **NSF 372 is a weighted average** across all wetted surface area, not per-component. A single high-lead component may be acceptable if the overall weighted average is ≤0.25%.
- **Curve evaluation must be <16ms** for smooth slider interaction. Pre-compute curve arrays as Float64Arrays at page load.
- **Store curves in metric internally** (m³/h, m, kW). Unit conversion is a display-only concern. Every value shown or typed in the web app goes through `apps/web/src/lib/units.ts` (`useUnits()`: `fmt`, `val`, `label`) and number inputs for physical quantities use `components/UnitInput.tsx`, so the SI/US toggle in the header covers new screens. Never hard-code a unit label such as "mm" or "kW" in the UI.
- **Affinity law accuracy degrades below 80% trim ratio.** Warn when trim ratio < 0.80.
- **BB1 radial bearings are ball bearings** (not sleeve). BB2/BB3/BB5 use sleeve journal + tilting-pad thrust at larger sizes.

## Common Commands

```bash
pnpm --filter @magnum-opus/shared build    # Build shared package (must run before API or web)
pnpm --filter @magnum-opus/api dev         # Start API dev server (port 3001)
pnpm --filter @magnum-opus/web dev         # Start frontend dev server (port 5173)
pnpm --filter @magnum-opus/web build       # Production build of frontend
pnpm --filter @magnum-opus/api seed        # Seed database
pnpm --filter @magnum-opus/api verify      # Run all phase smoke tests (1-6)
pnpm --filter @magnum-opus/api test        # Unit tests: curve math, selection, compliance, pricing, quotes (vitest, no database needed)
pnpm --filter @magnum-opus/e2e test        # End-to-end browser tests (Playwright); needs a seeded database, reuses running dev servers
docker compose up -d                        # Start PostgreSQL
```

To reset the database:
```bash
PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION="Yes" pnpm --filter @magnum-opus/api exec prisma migrate reset --force
```

## Key Architectural Patterns

- **Three-layer pump abstraction:** Universal Pump Interface → Flow-Regime Behaviors → Type-Specific Logic. Adding a new HI type requires one class, one factory registration, and DB entries — no schema changes.
- **Hybrid configuration engine:** Forward-chaining rule engine for discrete decisions (type selection, material filtering, certification enforcement) + continuous constraint solver for impeller trim, speed, and staging optimization.
- **Four-tier validation:** `hard_block` → `cert_block` → `warning` → `advisory`.
- **Shared curve math (dual-use):** `curveEngine.ts`, `affinityLaws.ts`, `operatingPoint.ts` in `packages/shared/` — used both server-side (API) and client-side (React frontend) for real-time slider interaction with <16ms response.

## HI Pump Types

18 rotodynamic types: OH1–OH6 (overhung), BB1–BB5 (between bearings), VS1–VS7 (vertically suspended). Each has a distinct component bill of materials (13–30 components per type, 380+ total).

## Certifications

14 certification codes: NSF61, NSF372, BABA, FM, UL448, API610, ATEX, NFPA20, CRN, CE_PED, WRAS, CMTR_31, CMTR_32, PMI. Each has different constraint types — material-constraining, sourcing-constraining, or documentation-only.

**Curves per impeller and volute combination.** A curve set (`performance_curve_set`) belongs to a size and can be tied to one combination of the model (`hydraulic_id`); two combinations may have curves at the same speed and diameter (the unique index includes the combination, NULLS NOT DISTINCT). `services/curveSets.ts`: `pickCurveSet` gives a pump its combination's own curves, else the size's catalog curves (the reference set tied to no combination), else another combination's with a warning; `findCurveSet` adds `curve_source` (`match` pairing | size | other, `note`) to `GET /api/curves/:sizeId[?hydraulic_id=id|none]` and `/scaled`. Without `hydraulic_id` (selection, thumbnails, comparison) the model's default combination is used. Always load curves through `getReferenceCurveSet(sizeId, hydraulicId)` or the web `fetchCurves(..., { hydraulicId: config.hydraulicId })`, never by `isReference` alone. Curves are assigned in Model setup, Impellers and volutes, Performance curves (`PUT /api/pumps/models/:id/curve-sets/:setId`), checked by `curveAssignmentProblem`; the configurator and the data sheet ("Curve basis") say which curves a pump is on.

## Geometry engineering

Kept apart from the numbered build phases so that threads working in parallel do not collide here.

- **Scaling a design** — A new model from a proven one by a size factor and a speed change (`packages/shared/src/scaleDesign.ts`, pure: similarity ratios, Reynolds size-effect efficiency correction, curve and geometry scaling, sizing from a target duty; `services/scaling.ts` builds the plan and saves it). `POST /api/geometry/models/:id/scale/preview` saves nothing; `POST /api/geometry/models/:id/scale` creates the model, its sizes, curve sets (source "scaled"), scaled impeller and volute copies and the same combinations in one transaction. A speed-only change reuses the castings. Lineage is kept in `pump_model.scaled_from_model_id`, `impeller_geometry.scaled_from_id`, `volute_geometry.scaled_from_id` with the factor. Screen: `pages/ScaleModelPage.tsx` at `/geometry/models/:modelId/scale`, linked from the model geometry page and Model setup.
- **Hydraulic design from geometry** — `packages/shared/src/hydraulicDesign.ts` is pure and unit tested from the API (`services/hydraulicDesign.test.ts`): `predictPerformance` (mean-line: Wiesner slip, impeller and volute match for the best efficiency flow, efficiency and NPSH correlations), `calibrate` and `applyCalibration` (average tested over predicted ratio of a model's tests), `designChecks` (each check has a key, a status and a plain note against the usual design ranges), `SHOP_MODIFICATIONS` with `applyShopModification` and `modificationEffect` (underfiling, eye enlargement, trim, cutwater chip, throat opening), and `rankSimilarDesigns`. `geometrySketch.ts` gives the outlines the sketches draw. On the web, `components/geometry/Sketches.tsx` and `components/geometry/GeometryEngineering.tsx` (`<GeometryEngineering focus="impeller|volute" />`) sit on the impeller and volute pages. Predictions are estimates and the screens say so; a tested curve always wins. A new check or modification is one entry in the shared file plus a test.
- **Modification history and test results** — The impeller and volute pages share `components/geometry/GeometryRecords.tsx`: `<ModificationHistory targetType targetId />`, `<TestResults own ownId partners />` (the test form picks a part of the other kind), the before and after charts, and the `Inp` field the geometry forms use. A change to these records is made once, there. Covered by `apps/e2e/tests/geometry-records.spec.ts`.
- **Similar designs** — `GET /api/geometry/designs` lists every size with a rated point as a candidate (`designCandidate`: one stage of head, two eyes for a double suction type). `pages/SimilarDesignsPage.tsx` at `/geometry/similar` ranks them for a duty with `rankSimilarDesigns` (fits by trim, fits by scaling, or a different shape) and opens the scaling screen with the factor and speed filled in (`?factor=&speed=`). The duty is kept in the address. Linked from the Geometry dashboard.
