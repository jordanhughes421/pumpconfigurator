# Magnum Opus v4.1 — Audit Record

**Target:** `Magnum Opus - Comprehensive Pump Design and Configuration Application.md` (v4.0 at commit `1563fc6`, 4,605 lines)
**Branch:** `docs/magnum-opus-v4.1`
**Scope of edits:** the target document and this file only. No code, seed, `CLAUDE.md` or `ROADMAP.md` changes.

Line numbers below refer to v4.0 (`1563fc6`). Evidence codes in the findings table refer to the numbered list in §8 (Sources consulted). "Memory" means well-established textbook or standards knowledge that could not be re-checked against the paywalled source during the audit; anything resting on memory alone carries a `[VERIFY: …]` tag in the document.

---

## 1. Decisions taken

1. **Type codes follow API 610 / ANSI/HI 14.1–14.2 exactly.** The 18 codes the app hard-codes (OH1–OH6, BB1–BB5, VS1–VS7) are kept, with their published meanings. Submersible designs are documented as an HI-only extension (new §1.5.20: VS0 and OH8/OH8b) and are not counted among the 18.
2. **Section numbers are unchanged.** §1.5.8–1.5.18 keep their numbers and type codes; their titles and bills of materials now describe the correct pump. New material sits in §1.5.20 only; no appendix was added. The bibliography keeps the number 4.6.1 but its heading is now at the correct level (`####`).
3. **Every Section 1.5 table is now explicit.** "Same as OH1 items 2–18" style rows are expanded so each table can be seeded as-is.
4. **Seal convention:** a mechanical seal is always four rows (rotating face, stationary face, elastomers, metal parts). Between-bearings types list one set per shaft end (DE, NDE = 8 rows), matching the already-seeded BB1 list. Vertical types with a single seal list one set.
5. **Wetted column:** four values — Yes, Partial, Cond. (depends on a configuration option such as open/enclosed lineshaft), No. Section 5 gains `wetted_class`; `is_wetted` is derived as `wetted_class <> 'dry'`. Summary tallies count every value other than No.
6. **Pressure boundary on VS types:** discharge head, column, bowls/casing and separate discharge pipe are marked PB = Yes because they contain liquid above ambient pressure. API 610's hydro-test treatment of bowls and column is left as an open verification item.
7. **OH1/OH2/OH3 gain a coupling row;** OH4 loses the pump bearing rows and baseplate (it is a rigidly coupled in-line pump carried by the motor bearings). This changes the OH1 count that `CLAUDE.md` quotes (19 → 20); see §6.
8. **Operating regions:** the document now separates (a) HI 9.6.3 POR by specific speed, (b) manufacturer-set AOR, and (c) API 610's rated-flow window. The fixed 80–110 % / 70–120 % pair is removed.
9. **Viscosity correction:** replaced with the HI 9.6.7 parameter-B procedure. The equations are written from memory of the standard and could not be re-checked against it, so the code block is labelled illustrative and tagged.
10. **NSF 372** is implemented in Section 6 as a wetted-surface-area-weighted check in validation; the per-material filter is demoted to an advisory flag. A `component_wetted_area` table supplies the weights.
11. **BABA:** rewritten around the 2 CFR 184 categories. A pump is normally a *manufactured product* (made in the US, > 55 % domestic component cost); melt-and-pour applies to items that are themselves iron or steel products. The per-component domestic flag is kept because it feeds the cost test.
12. **API 610 material classes** are rebuilt from the Annex H class list (I-1, I-2, S-1, S-3, S-4, S-5, S-6, S-8, S-9, C-6, A-7, A-8, D-1, D-2). The Appendix B "API 610" column now says which class *role* a material fills instead of a single class tag.
13. **Existing chapter pinpoints in Section 4 citations** (e.g. `[G 6.2.2]`) were not individually checked. They are kept, with a blanket note and one `[VERIFY]` tag in §4.6.1. Pinpoints into standards that were found wrong or uncheckable were removed.
14. **Duplicate materials:** the two Alloy 20 rows are removed from B.6 (they stay in B.3). Appendix B now has 115 unique rows in B.1–B.11.
16. **Document size.** The file grew from 4,605 to about 5,100 lines. Almost all of the growth is Section 1.5: explicit tables in place of "same as" rows, four rows per seal, and the three new bills of materials.
17. **Phase order.** The user was sent the Phase 1 summary and Phase 2 mapping before any edits; no redirect was received, so the work continued on these decisions.
15. **Coefficients without a source** in §4.7.5 (vane-tip and cutwater "semi-empirical" factors) are removed and replaced with sourced qualitative ranges.

---

## 2. Phase 2 — Taxonomy mapping

Published definitions (HI Data Tool pump-type table [S1]; ANSI/HI 14.1–14.2 table of contents [S2]; API 610 public excerpts and OEM product pages [S9]):

| Code | Published meaning |
|---|---|
| BB1 | axially split, 1- or 2-stage |
| BB2 | radially split, 1- or 2-stage |
| BB3 | axially split, multistage |
| BB4 | radially split, multistage, single casing (ring-section, tie bolts) |
| BB5 | radially split, multistage, double casing (barrel) |
| VS1 | wet pit, single casing, diffuser, discharge through column |
| VS2 | wet pit, single casing, volute, discharge through column |
| VS3 | wet pit, single casing, axial flow, discharge through column |
| VS4 | single casing, volute, line shaft, separate discharge (sump) |
| VS5 | single casing, volute, cantilever, separate discharge (sump) |
| VS6 | double casing, diffuser (can) |
| VS7 | double casing, volute |

Mapping applied:

| v4.0 section and meaning | Actually describes | Correct code | Where the v4.0 BOM content went | New BOM needed? |
|---|---|---|---|---|
| 1.5.8 "BB2 axially split multistage" | axially split multistage | BB3 | → §1.5.9 (BB3) | — |
| 1.5.9 "BB3 barrel" | double-casing barrel | BB5 | → §1.5.11 (BB5) | — |
| 1.5.10 "BB4 radially split single-stage (slurry)" | radially split 1–2 stage | BB2 | → §1.5.8 (BB2), slurry framing dropped | — |
| 1.5.11 "BB5 bolted ring-section" | single-casing ring-section | BB4 | → §1.5.10 (BB4) | — |
| 1.5.12 VS1 | VS1 | VS1 | stays; seal rows expanded | — |
| 1.5.13 "VS2 barrel/can" | double-casing diffuser | VS6 | → §1.5.17 (VS6) | — |
| 1.5.14 VS3 | VS3 | VS3 | stays | — |
| 1.5.15 "VS4 cantilever" | cantilever sump | VS5 | → §1.5.16 (VS5), separate discharge pipe added | — |
| 1.5.16 "VS5 submersible motor" | submersible turbine | HI VS0 (no API 610 code) | → §1.5.20 (extension) | — |
| 1.5.17 "VS6 lineshaft mixed flow" | VS1 with mixed-flow bowls | VS1 variant | → note under §1.5.12 | — |
| 1.5.18 "VS7 submersible mixed/axial" | submersible wastewater | HI OH8/OH8b (no API 610 code) | → §1.5.20 (extension) | — |
| — | wet-pit volute, discharge through column | VS2 | — | **Yes → §1.5.13** |
| — | line-shaft sump, separate discharge | VS4 | — | **Yes → §1.5.15** |
| — | double-casing volute | VS7 | — | **Yes → §1.5.18** |

OH corrections: OH3/OH4/OH5 are all vertical in-line (bearing bracket and flexibly coupled; rigidly coupled; close-coupled). OH1 is flexibly coupled and foot-mounted, not close-coupled. OH6 is a single-stage, close-coupled, high-speed integral-gear pump. BB1 is one- or two-stage.

---

## 3. Phase 1 findings and changelog

One line per finding, grouped by severity (C = Critical, H = High, M = Medium, L = Low). "Tagged" means the best-supported value is in the document with a `[VERIFY]` tag; "group tag" refers to the single tag in the Appendix B introduction.

| ID | Sev | v4.0 location | Quote | Problem | Evidence | Fix applied in v4.1 | Status |
|---|---|---|---|---|---|---|---|
| C-01 | C | L264–270, 1.5.8–1.5.11 | "BB2 Axially Split, Multi-Stage" | BB2–BB5 definitions do not match API 610 / HI | S1, S2, S9 | §1.2 table, §1.4 tree, §1.5.8–1.5.11 retitled and BOMs moved per §2 mapping | Fixed |
| C-02 | C | L295–303, 1.5.13–1.5.18 | "VS2 Vertical Turbine (Barrel-Mounted)" | VS2, VS4–VS7 definitions wrong; submersibles given API codes | S1, S2 | §1.2, §1.4, §1.5.13–1.5.18 rewritten; submersibles to §1.5.20 | Fixed |
| C-03 | C | — | (absent) | No BOM for real VS2, VS4, VS7 | S1 | New BOMs in §1.5.13, §1.5.15, §1.5.18 | Fixed |
| C-04 | C | L240–247 | "OH4 Rigid-Coupled, Vertical" | OH3–OH5 not described as in-line; OH1 "close-coupled"; OH5 "sump drainage"; OH6 "multiphase, pipeline" | S1 | §1.2 OH table rewritten; OH4 BOM corrected (no pump bearings, no baseplate) | Fixed |
| C-05 | C | L266, 1.5.7 | "Axially Split, Single-Stage" | BB1 is one- or two-stage | S1 | §1.2, §1.5.7 title | Fixed |
| C-06 | C | L1135, 2.5, 4.4.3, 8.2, 8.3, 1.7, B.12.7 | "BB2, BB3, VS1" | Downstream uses of the wrong codes | follows C-01/02 | Staging lists, `BB3Pump`, baseplate table, diffuser heading, seed SQL all updated | Fixed |
| H-01 | H | L1147–1148, L3676 | "POR: 80–110% of BEP flow" | Fixed POR/AOR percentages; HI sets POR by Ns, AOR by manufacturer; 80–110 % is API 610's rated-flow window | S3, S4 | §2.3 hard/soft constraints, §6.4 tiers; upper band for Ns > 4,500 tagged | Fixed (1 tag) |
| H-02 | H | L1508–1532, L1059, L1120 | "B = (16.5 * (viscosity_cSt ** 0.5)) / (H_bep_ft ** 0.0625 …" | B omits speed and misplaces head; C factors invented; undefined variables; "10 cSt" trigger not HI's | S5; C_Q cross-checked against erratum example | §3.6 rewritten with procedure, range, equations and runnable code; §2.1 and §2.3 trigger changed to B > 1 | Fixed (1 tag) |
| H-03 | H | L1692–1763, L2496–2507, L2595 | "Backfiling (pressure side) … Decreases head (5–15%)" | Term, direction of BEP shift, efficiency and shutoff effects all wrong; concave/convex labels reversed; unsourced coefficients | S6, S7 | §4.3.2 table, figure and JSON rewritten; §4.7.5 coefficients removed; §4.9 example; [KSB] and [BU] added to bibliography | Fixed |
| H-04 | H | L2446, L1601 | "Higher β₂ and more vanes → … steeper curve" | Contradicts L1603 and the literature: more vanes and higher β₂ flatten the curve | Memory (Gülich, Karassik); internal contradiction | §4.7.5 sentence and §4.2.2 "Number of vanes" row corrected | Fixed |
| H-05 | H | L3394–3402, L3554–3558 | "exclude_material … lead_content_pct > 0.25" | Section 6 implements NSF 372 per component; rule is a wetted-area-weighted average | S11 | R011 → advisory + validation requirement; §6.3 filter → flag; `calculateWeightedLeadContent` written; `component_wetted_area` table added | Fixed |
| H-06 | H | L955, L1010–1011, Appendix B | "S-1 through S-8, A-8, C-6, D-1" | Class list incomplete (I-1, I-2, S-9, A-7, D-2 missing); edition mismatch; "no cast iron" too absolute; class tags mis-assigned in Appendix B | S8 | §1.8 class table added; Appendix B "API 610" column redefined and its class entries corrected | Fixed (2 tags) |
| H-07 | H | L1896 | "higher for backward-leaning blades" | Reversed | Euler head relation | §4.6 head coefficient row | Fixed |
| H-08 | H | L1897 | "σ = 1 − (π sin β₂) / Z" | Stodola form labelled as Wiesner | Bibliography's own Wiesner formula | §4.6 row now gives Wiesner and names Stodola as the alternative | Fixed |
| H-09 | H | L1653, L1891, L1943 | "API 610 minimum = 4% of D₂ for Ns<2000" | Believed wrong: API 610 uses % of blade-tip radius, by volute/diffuser, for high-energy pumps | Memory; not confirmed publicly | §4.2.5, §4.6 rows restated with best-supported values; pinpoint "§6.3.8" removed | Tagged |
| H-10 | H | L2536–2538, L2510 | "δ_cw 8→12mm" | Trim to 295 mm already gives 15.5 mm; dB formula meaningless | Arithmetic: (326 − 295)/2 = 15.5 | Dashboard example renumbered; dB formula removed | Fixed |
| H-11 | H | L973 vs L4592 | "Generally exempt" | Seal faces "exempt" in 1.8 but constrained in Appendix D | Internal | §1.8 row: in scope, normally acceptable | Fixed |
| H-12 | H | Appendix B NSF 61 columns | "NSF 61: Yes" | NSF 61 certifies products, not alloys; WCB "Yes" vs gray iron "Coat" | S11 | Column meaning defined in Appendix B intro; carbon and low-alloy steels set to "Coat" | Fixed |
| H-13 | H | L1030 | "Type 2.2 (mill declaration)" | 2.2 is a test report | EN 10204 type definitions (memory) | §1.9 | Fixed |
| H-14 | H | L947 | "UL 778 (residential)" | UL 778 is the motor-operated water pump safety standard | Memory of UL scope | §1.8 UL row | Fixed |
| H-15 | H | L884, L3878, L2918 | "XP if ATEX" | Mixes NEC Class/Division with ATEX/IECEx | — | §1.6 rows, §7.3, §5.2 example | Fixed |
| H-16 | H | L951–952, L993–1004, L1156, R020, 6.3 | "All iron and steel must be produced in the US" | BABA treated as per-component melt-and-pour; a pump is normally a manufactured product (55 % test). AIS is not being superseded for SRF/WIFIA | S10 | §1.8 definitions and BABA table, §2.3, §2.6, R020, §6.3 validation, §5.2 cost/origin fields | Fixed (1 tag) |
| H-17 | H | L949–950, L965, Appendix C | "NSF/ANSI 61" | Standards are now NSF/ANSI/CAN 61 and 372; 61 requires 372 compliance | S11 | Titles updated where the standard is named formally | Fixed |
| H-18 | H | 1.5 VS tables | "PB: No" on bowls/column; VS5 = 0 | Pressure-containing parts marked non-PB | Engineering judgment; API hydro-test scope unconfirmed | PB = Yes for head, column, bowls/casing, discharge pipe | Tagged |
| H-19 | H | 1.5.19, TOC | "OH3 … 11 wetted" | 8 summary rows disagreed with the tables | Count script | Summary and TOC generated from the tables | Fixed |
| H-20 | H | 1.5.7 vs 1.5.8–1.5.11 | "(4 components)" | Seal rows inconsistent | — | Four rows per seal everywhere; convention stated | Fixed |
| H-21 | H | L412 | "Coupling guard" | OH1/OH2 (and OH3) had a guard but no coupling | — | Coupling row added | Fixed |
| H-22 | H | 1.5 tables vs L2717 | "Partial", "Yes (open) / No (enclosed)" | Values the boolean `is_wetted` cannot store | — | Four-value Wetted column; `wetted_class` + generated `is_wetted` | Fixed |
| H-23 | H | L1579 | "Section 4.10" | No such section | Cross-reference script | → 4.6.1; heading level corrected | Fixed |
| H-24 | H | L19–39, TOC | "380+", "117", "18 primary sources", "80+", "~4,400 lines", "14 parameters", "18 entries" | Front-matter counts did not match the body | Count script | All regenerated: 457 components, 115 materials, 23 sources, 50 + 33 variables, about 5,100 lines | Fixed |
| H-25 | H | B.3 and B.6 | "Alloy 20 (cast)" twice | Duplicate rows would collide on `material_code` | Count script | Removed from B.6 | Fixed |
| H-26 | H | L1177 vs L1489–1503, L222–224, Appendix A | "~120–140%" vs "110–140%"; "Radial … Steep H-Q" | Shutoff-head ranges disagree; curve-steepness trend reversed in 1.1 and Appendix A | Textbook trend with Ns (memory) | §1.1, §2.4, §3.5, Appendix A aligned | Fixed |
| H-27 | H | 1.5.12 | (absent) | VS1 list had no bowl bearings, the usual lead source in potable VTPs | Engineering knowledge | `bowl_bearings` row added (per-stage) | Fixed |
| M-01 | M | L4283, L4317 | "J91540" twice | C5 given CA6NM's UNS | ASTM designations (memory) | C5 → J42045 | Fixed (group tag) |
| M-02 | M | L4272, L4301, L4282 | "J02505", "J92999", "J22091" | LCB, CG8M, WC9 UNS wrong | Memory | J03003, J93000, J21890 | Fixed (group tag) |
| M-03 | M | L4254–4257 | "F10005" | SAE J431 numbers, not ASTM A48 | Memory | F11701, F12101, F12401, F12801 (also B.12.1) | Fixed (group tag) |
| M-04 | M | L4342–4348, L4397 | "N04400 … M-35-1" | Cast grades given wrought UNS numbers | Memory | N24135, N30002, N26625, R52550; "Hastelloy B-3 (cast)" → N-7M / N30007 | Fixed (group tag) |
| M-05 | M | L4325, L4333 | "4A (CE3MN)"; "J93345 3A" | 4A is CD3MN; Ferralium 255 type is grade 1C | Memory; S8 | Corrected, incl. B.12.5 | Fixed (group tag) |
| M-06 | M | L4372–4374 | "76Cu-3Si-1Mn-14Zn" | Compositions wrong or not summing | S12 | C89833 confirmed; C87850 Cu confirmed, rest tagged; C87600 corrected | Fixed (1 tag) |
| M-07 | M | L4445, L4492, L4498 | "HI and API 610 recommend" | 50 BHN rule is API 610's; "HI recommends Nitronic 60" unsourced | Memory | Attributions corrected | Fixed (1 tag) |
| M-08 | M | L4559, L4482, L4553–4558 | "60–70 HRC case"; "Nitronic 50/60" | Nitriding substrates contradict the text; HRC quoted beyond the scale | HRC scale limit | Hardness in HV; substrates corrected | Fixed |
| M-09 | M | L1366 | "raise Warning" | Aborts instead of warning | Ran the code | `warnings.warn`; power kept consistent with corrected efficiency | Fixed |
| M-10 | M | L1349, L1371 | "simplified Pfleiderer" | Unsourced exponent | — | Relabelled as an uncalibrated placeholder | Fixed |
| M-11 | M | L2730+ | "gen_uuid()" | Not a PostgreSQL function | PostgreSQL 16 run | `gen_random_uuid()`; `id` columns default to it | Fixed |
| M-12 | M | L2872 | trailing comma | Syntax error | PostgreSQL 16 run | Removed | Fixed |
| M-13 | M | L3129 | "UNIQUE(configuration_id, component_key)" | Blocks per-stage overrides | — | `stage_index` added to table and key | Fixed |
| M-14 | M | L2856, L2890 | "UNIQUE(… model_id)" | NULLs are distinct, so duplicates were possible | PostgreSQL semantics | `UNIQUE NULLS NOT DISTINCT` | Fixed |
| M-15 | M | L2647–2662 | "PumpModel (1) ──→ (N) PumpComponentDefinition" | ER diagram contradicted the tables | — | Diagram redrawn | Fixed |
| M-16 | M | L2371–2432 | "self.extract_mod_features" | Never trains; undefined method; ignores volute mods | — | Rewritten with `train`, `extract_mod_features`, volute support; labelled illustrative | Fixed |
| M-17 | M | L3663 | "NPSHa < NPSHr" | No margin, contradicting 2.3 | — | §6.4 Tier 1 | Fixed |
| M-18 | M | L3021, L3043 | "(unchanged from v1)" | Stale | — | Removed | Fixed |
| M-19 | M | L1647 | "HI standard: min 0.25mm for D<75mm" | Clearance table is API 610's; "radial" label on a diametral value | Memory | Row reworded; pinpoint removed | Fixed |
| M-20 | M | L1934, L1930 | "[AK 2005] … impeller trim effects" | Paper title is about impeller–diffuser interaction; Suter citation unconfirmed | Title itself | Both tagged | Tagged |
| M-21 | M | L956, L3473, L3862 | "no VFD on fire pump supply" | NFPA 20 allows listed variable-speed controllers; driver wording wrong | Memory | §1.8, §6.2, §7.3 | Fixed |
| M-22 | M | L1324 | "per NFPA 20 table (1.10–1.25 depending on HP)" | Unsupported numeric claim | — | Reworded without the numbers | Fixed |
| L-01 | L | L209 | "two primary kinetic categories" | PD pumps are not kinetic | — | §1.1 | Fixed |
| L-02 | L | L3312 vs L3710 | "Phase 5" | Four phases stated, five shown | — | Comment in §6.5 | Fixed |
| L-03 | L | L3907 | "15+ HI" | 18 everywhere else | — | §8.1 | Fixed |
| L-04 | L | Appendix C | 12 rows | Missing standards the document relies on | S2, S3, S11, S13 | 26 rows; editions only where confirmed | Fixed (3 tags) |
| L-05 | L | Appendix D | 8 rows | No rows for NFPA 20, CRN, CE/PED, WRAS, PMI | App certification codes | 13 rows covering the 14 codes | Fixed |
| L-06 | L | L3181, L1470 | JSON with comments | Not strict JSON | `json.loads` | Labelled as abridged | Fixed |
| L-07 | L | 1.5 intro | "HI-Prescribed" | HI names parts; it does not prescribe a BOM | — | Heading and intro reworded | Fixed |

---

## 4. Leads rejected or only partly accepted

| Lead | Outcome | Reason |
|---|---|---|
| D: "Navy G" for C90300 | **Rejected** — text left alone | C90300 (88Cu-8Sn-4Zn) is the alloy traditionally called Navy "G" bronze. From memory; not re-checked online. |
| A: "VS6 lineshaft mixed flow → VS1 variant" | Accepted | Recorded as a note under §1.5.12, not as a separate list. |
| C.6: "CA15 S-3, CA6NM S-4, WCB S-1, CF8 S-6 look mis-assigned" | Accepted, with one nuance | WCB is the casing material for every S class, so "S-1" was incomplete, not wrong. |
| C.11: "re-check the AIS-vs-BABA claim" | Accepted and widened | EPA material shows AIS continues for SRF/WIFIA and that pumps fall under BABA's manufactured-product category. The whole BABA model was rewritten, which goes beyond the lead. |
| C.9: B-gap rule | Not confirmed either way | No public text of the API 610 clause was found. The document now states the values believed correct and tags them. |
| B: OH1 coupling | Accepted | Note that the seeded OH1 fixture already has a `coupling` row (22 rows in total), so the fixture and `CLAUDE.md` ("19") already disagreed before this audit. |

Items in v4.0 that were **not** in the leads and that I did not check, so left as written: the FM table's "no aluminum" and "hydro test at 2× rated pressure" claims; tip-speed limits by material in §4.6; most property values (tensile, T_max) in Appendix B; the trim-derating exponents in §4.7.5.

---

## 5. Open verification items

Every `[VERIFY: …]` tag left in the document (16). Line numbers are for v4.1 as committed.

| # | v4.1 line | Tag | What would resolve it |
|---|---|---|---|
| 1 | 222 | current numbering of the reciprocating-pump standard, pumps.org | HI standards catalog on pumps.org |
| 2 | 403 | which VS parts API 610 treats as pressure casing for hydrostatic testing — API 610 12th ed., vertically suspended pump and testing sections | API 610 12th ed. (pressure-casing definition; VS-specific and hydrostatic test clauses) |
| 3 | 1263 | how the funding agency for the project classifies pumps and separately supplied baseplates or column pipe — agency BABA implementation guidance | The funding agency's BABA implementation guidance for the project (for EPA: Office of Water BABA Q&A) |
| 4 | 1280 | I-1/I-2 service limits, API 610 12th ed. material section and Annex H | API 610 12th ed., materials clause and Annex H |
| 5 | 1448 | band limits for Ns > 4,500 and any change in the 2024 edition — ANSI/HI 9.6.3-2024, "Typical preferred operating region" | ANSI/HI 9.6.3-2024, section "Typical preferred operating region" |
| 6 | 1821 | the C_H exponent, both C_η equations, the metric constant 16.5 and the worked-example inputs — ANSI/HI 9.6.7, current edition, with the February 2016 erratum | ANSI/HI 9.6.7 (current edition) with the February 2016 erratum |
| 7 | 1988 | percentages and the high-energy threshold (believed to be > 200 m head and > 225 kW per stage) — API 610 12th ed., basic design section | API 610 12th ed., basic design clauses on high-energy pumps |
| 8 | 2242 | the chapter pinpoints used in the Section 4 tables, against the listed editions — they were inherited from v4.0 and not individually checked | The listed editions of Gülich, Stepanoff, Lobanoff & Ross, Karassik and the others |
| 9 | 2265 | that this paper exists as cited and covers roughness losses; if not, replace the roughness citations with Gülich Ch. 3 | A library search for Suter (1963), Schweizerische Bauzeitung |
| 10 | 2269 | volume/year, and whether the paper contains trim data; if not, remove it from the trim citations in Sections 4.2.3, 4.3.1, 4.6 and 4.7.5 | The journal page for Akhras et al., International Journal of Rotating Machinery |
| 11 | 4713 | all UNS numbers and API 610 role entries changed in v4.1 — ASTM specifications and API 610 Annex H | ASTM A48, A216, A217, A352, A494, A743/A744, A890, B367 and API 610 Annex H |
| 12 | 4836 | Si, Zn and P against the CDA/ASTM B584 composition for C87850; Cu 74–78 % is confirmed | Copper Development Association alloy page or ASTM B584 for C87850 |
| 13 | 4908 | exact wording and hardness threshold — API 610 12th ed., wear ring requirements; no equivalent HI rule was found | API 610 12th ed., wear ring clauses |
| 14 | 5036 | the current edition of every other standard below before quoting it in a deliverable — publisher catalogs | Publisher catalogs (pumps.org, api.org, asme.org, iso.org, nfpa.org, ul.com, nsf.org) |
| 15 | 5056 | class numbers for split-case, vertical turbine, end-suction and in-line fire pumps — fmapprovals.com | FM Approvals standards list (fmapprovals.com) |
| 16 | 5062 | scope limits and exclusions — 10 CFR 431.464 and following | eCFR, 10 CFR 431 Subpart Y |

---

## 6. Downstream impact (not changed — for the owner to schedule)

| # | Location | What it does now | Corrected rule in v4.1 | Suggested change |
|---|---|---|---|---|
| 1 | `apps/api/src/services/selectionEngine.ts` L96–103 | POR = 80–110 % of BEP, AOR = 70–120 %, hard-coded | POR depends on specific speed (70–120 % for Ns ≤ 4,500 US; narrower above). AOR is per pump size from the manufacturer (§2.3) | Compute POR from Ns; take AOR from `pump_size.min_flow_m3h` / `max_flow_m3h`; keep 80–110 % only as an API 610 rated-point check |
| 2 | `selectionEngine.ts` L117 | Scores NPSH with a fixed 1.0 m margin | Margin is a configurable input (§2.3, §6.4) | Take the margin from the duty point or project |
| 3 | `apps/api/src/services/materialEngine.ts` L177–179 | Removes any material above 0.25 % lead when NSF 372 is active | Per-material lead is advisory; pass/fail is the weighted average (§6.3) | Replace the filter with a flag |
| 4 | `materialEngine.ts` L183–194 | BABA status from `is_ferrous` + domestic flag ("exempt" if non-ferrous) | Pump is a manufactured product: US-made and > 55 % domestic component cost (§1.8) | Annotate origin; drop "exempt" |
| 5 | `materialEngine.ts` L205–208 | API 610 = exclude cast iron | Materials follow the selected material class; cast iron casing only in I-1/I-2 | Add a material-class input and a class-to-material mapping |
| 6 | `apps/api/src/services/validationEngine.ts` L104–128 | Arithmetic mean of lead (`SPEC_DEVIATION`) | Wetted-area-weighted mean; "not evaluated" when areas are missing | Add `component_wetted_area`; implement the weighted sum |
| 7 | `validationEngine.ts` L134–142 | BABA violation per ferrous component without domestic source | 55 % cost test on the whole pump | Add cost and origin per selection; compute the share |
| 8 | `packages/shared/src/affinityLaws.ts` L68–69 | `ratio^0.1` labelled "Pfleiderer correction" | Uncalibrated placeholder (§3.2) | Rename; make the exponent a per-family parameter |
| 9 | `packages/shared/src/constants.ts` L2–4 | 18 type codes | Codes unchanged; meanings of BB2–BB5, VS2, VS4–VS7 changed | Review every label, description and per-type rule keyed on those codes |
| 10 | `constants.ts` L69; `seed/fixtures/geometryData.ts` | `VANE_BACKFILE` | `VANE_OVERFILE`, with different physics (§4.3.2) | Add the new code; keep the old one as an alias; review seeded effects |
| 11 | `apps/api/prisma/schema.prisma` L141 | `isWetted Boolean` | `wetted_class` with four values | Add `wettedClass`; derive `isWetted` |
| 12 | `schema.prisma` L526 | `@@unique([configurationId, componentKey])` | Stage index in the key (§5.2) | Add `stageIndex Int @default(0)` to the model and the unique key |
| 13 | `schema.prisma` L284, L326 | Unique keys over nullable columns | `NULLS NOT DISTINCT` | Raw SQL in a migration (Prisma cannot express it) |
| 14 | `seed/fixtures/componentDefinitions.ts` | OH1 has 22 rows, BB1 has 6; keys such as `wear_ring_casing` | §1.5.1 has 20 rows, BB1 26; keys such as `casing_wear_ring` | Reconcile fixture keys with the Key column before Milestone 1 seeds the other 16 types |
| 15 | `seed/fixtures/materials.ts` L10 | A48 Class 30 UNS `F10101` | F12101 (tagged for verification) | Correct after verification |
| 16 | `seed/fixtures/certifications.ts` L4–5, L7 | "NSF/ANSI 61", "NSF/ANSI 372", "FM 1319" | NSF/ANSI/CAN titles; FM class depends on pump type | Update names |
| 17 | `CLAUDE.md` L13, L110 | "~4,400 lines", "117+ materials", "380+ component definitions", "13–30 components" | About 5,100 lines, 115 materials, 457 components, 13–33 per type | Update |
| 18 | `CLAUDE.md` L76 | "OH1 has 19 components" | 20 | Update |
| 19 | `CLAUDE.md` L77, L82 | "10-stage BB2"; "BB2/BB3/BB5 use sleeve journal" | Multistage types are BB3, BB4, BB5; BB2 is one- or two-stage | Reword |
| 20 | `CLAUDE.md` structure note | "affinityLaws.ts — … with Pfleiderer correction" | Placeholder exponent | Reword |
| 21 | `ROADMAP.md` L86 | Material counts "117+", austenitic "18", nickel "11" | 115; austenitic 17; nickel 9 | Update |
| 22 | `ROADMAP.md` L87 | "380+", "OH1 (19)" | 457; OH1 20 | Update |
| 23 | `ROADMAP.md` L106, L224 | Multi-stage list "BB2, BB3, BB5, VS1, VS2, VS5-7" | BB3, BB4, BB5, VS1, VS6 (plus two-stage BB1/BB2) | Update |
| 24 | `README.md` L225 | "380+ components, 117+ materials" | 457; 115 | Update |

All section numbers that `CLAUDE.md` and `ROADMAP.md` cite still exist and cover the same topic (checked by script). Section 1.5.8–1.5.18 keep their numbers but describe the corrected pump for each code.

---

## 7. Acceptance checks

| Check | Result |
|---|---|
| Count script re-run; every stated count matches the tables | Pass (`check.py`: summary table, per-type totals, TOC lines, executive summary, Appendix B, Section 4 parameter counts, bibliography, Appendix C/D, scale sentence) |
| Internal "Section x.y" / "Appendix X" / "B.n" references resolve | Pass (146 references) |
| Section numbers cited by `ROADMAP.md` and `CLAUDE.md` still exist | Pass |
| SQL DDL parses in PostgreSQL 16 | Pass — **executed**, not just inspected: all `sql` blocks of Section 5 and then Section 4.7.2 ran without error on PostgreSQL 16.15 (25 tables, 15 indexes, 93 seed rows). One fixture row set for `certification` was added by the test harness so the example `INSERT … SELECT` statements had something to select |
| Python blocks | All 7 parse; the trim and viscosity functions were run with NumPy. The scikit-learn blocks were parsed but not run |
| JSON blocks | 9 of 11 are strict JSON; the 2 with comments are labelled as abridged |
| Every "Confirmed" lead resolved or rejected | Pass (§3, §4) |
| `git diff --stat` touches only the two files | Pass |

The count and check scripts were kept outside the repository, as instructed.

---

## 8. Sources consulted

Public sources read during the audit:

- **S1** HI Data Tool, pump types table — https://datatool-beta.pumps.org/introduction-definitions-references/pump-types
- **S2** ANSI/HI 14.1–14.2 table of contents and product pages — https://www.pumps.org/wp-content/uploads/2025/06/TOC-14.1-14.2-2025.pdf ; https://www.pumps.org/product/ansi-hi-14-1-14-2-rotodynamic-pumps-for-nomenclature-and-definitions/ ; https://webstore.ansi.org/standards/hi/ansihi142024
- **S3** ANSI/HI 9.6.3-2024 table of contents and product page — https://pumps.org/wp-content/uploads/2024/06/TOC-9.6.3-2024.pdf ; https://www.pumps.org/product/ansi-hi-9-6-3-rotodynamic-pumps-guideline-for-operating-regions/
- **S4** Secondary reports of the HI and API operating-region rules — https://www.pumpsandsystems.com/pump-selection-understanding-manufacturer-family-performance-charts-part-1 ; https://www.datacor.com/resources/api-and-hi-pump-operating-range (these two disagree on the upper POR limit for Ns > 4,500, hence the tag)
- **S5** HI 9.6.7 — erratum https://www.pumps.org/wp-content/uploads/2022/06/Erratum-9.6.7-2016.pdf ; https://www.pumpsandsystems.com/how-make-viscosity-corrections-centrifugal-pumps ; https://www.pcimag.com/articles/91349-hydraulic-institute-updates-viscosity-correction-standard ; https://www.jmcampbell.com/tip-of-the-month/2006/08/effect-of-viscosity-on-pump-performance
- **S6** KSB Centrifugal Pump Lexicon, "Under-filing" — https://www.ksb.com/en-global/centrifugal-pump-lexicon/article/under-filing-1117640
- **S7** Budris, "Pump Performance Curve Shapes and How to Modify Them" — https://www.waterworld.com/wastewater-treatment/article/16192402/pump-performance-curve-shapes-and-how-to-modify-them ; Nelik, "Overfiling & Underfiling of Impeller Blades to Improve What?" — https://www.pumpsandsystems.com/overfiling-underfiling-impeller-blades-improve-what
- **S8** API 610 material classes — https://powerzone.com/resources/reference-tables/api-material-classification ; https://www.pumpsandsystems.com/centrifugal-pump-materials-handling-products-containing-hydrogen-sulfide ; https://www.scribd.com/document/527435118/API-Standard-610-Annex-G-H (search excerpt only) ; API 610 12th ed. preview https://store.accuristech.com/api/products/preview/2206132
- **S9** OEM type usage — https://flowserve.com/en/products/products-catalog/pumps/between-bearings-pumps/single-case-pumps-radially-split-hed-hed-ds
- **S10** EPA BABA / AIS material — https://www.epa.gov/system/files/documents/2022-10/WEFTEC_EPA_DomPref_Manufacturing_Technical_Session.pdf ; https://www.epa.gov/system/files/documents/2023-09/baba-manufacturers-webinar-september-2023.pdf ; https://www.epa.gov/system/files/documents/2025-06/baba-faqs-for-manufacturers.pdf ; https://www.epa.gov/system/files/documents/2026-02/wifia-what-are-ais-products.pdf ; https://www.maine.gov/dep/water/grants/SRF/BABAContractorFAQs.pdf (search excerpts; the statement that EPA lists pumps as non-AIS mechanical equipment also rests on memory of EPA's 2014 AIS guidance)
- **S11** NSF — https://www.nsf.org/knowledge-library/nsf-ansi-372-technical-requirements ; https://www.nsf.org/knowledge-library/lead-schools ; https://www.nsf.org/ie/en/knowledge-library/safe-drinking-water-act-requirements ; https://blog.ansi.org/ansi/lead-drinking-water-regulations-nsf-ansi-372/ ; https://blog.ansi.org/ansi/nsf-ansi-61-2025-drinking-water-system-components/
- **S12** Copper alloys — ASTM B584 nominal composition table excerpt https://webstore.ansi.org/standards/astm/astmb58408a ; https://www.totalmateria.com/en-us/material/3298764
- **S13** DOE pump classes mapped to HI codes — https://www.pumps.org/resources/energy-efficiency/pump-energy-efficiency-regulations/doe-pumps-diagrams-and-definitions/
- **S14** Supersession of HI 1.x/2.x by 14.x — https://shop.standards.ie/en-ie/standards/ansi-hi-14-3-2019-1153850_saig_hi_hi_2739273

Not available to the audit: the full text of API 610, ANSI/HI 9.6.3, 9.6.7 and 14.1–14.2, NSF/ANSI/CAN 61 and 372, the ASTM specifications, and the textbooks cited in Section 4. Most web sources above were read as search excerpts or summaries, not in full.

Tools used locally: a count script and a check script (Python, outside the repository), PostgreSQL 16.15, NumPy.
