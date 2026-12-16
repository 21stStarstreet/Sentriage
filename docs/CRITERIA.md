# Sentriage criteria catalogue

Every rule Sentriage evaluates, with its source, page, and how it was verified. This is the reference the Confluence rule pages are built from, and the reference the eval cases are derived from.

**Verification:** each rule below was checked against the original document on 2026-12-16 (PDF text extraction plus a visual check of the page image for the TR2025 tables; NICE wording checked against nice.org.uk). Page numbers are given as the printed page number, with the PDF page index in brackets where they differ.

**Scope of the sources, stated plainly:**

- **TR2025** (Türkiye Psoriasis Tedavi Kılavuzu 2025, TDD / PSOKİD) and **EG2025** (EuroGuiDerm Guideline for the Systemic Treatment of Psoriasis Vulgaris, Sept 2023, partial update Feb 2025) are *treatment* guidelines. They define disease severity and treatment eligibility. Neither contains referral-urgency rules. EG2025's stated scope is adults with moderate-to-severe plaque psoriasis (EG2025 p.17).
- **NICE CG153** (Psoriasis: assessment and management, NICE, UK) is the source for referral and urgency rules.
- These come from different health systems (Turkey, Europe, UK). Sentriage does not hide this: every rule carries its source, and the rule set lives in Confluence so an organisation can replace it with its own pathway. EG2025 itself invites national societies to define their own severity grading (EG2025 p.24).

## Referral fields (structured input)

| Field | Type | Notes |
|---|---|---|
| `age` | years | |
| `bsa` | % body surface area (VYA) | |
| `pasi` | 0–72 | |
| `dlqi` | 0–30 (DYKİ) | |
| `pga` | 0–6 (DGD) | TR2025 uses a 0–6 scale |
| `generalisedPustular` | yes/no | |
| `erythroderma` | yes/no | |
| `visibleAreas` | yes/no | major involvement of visible areas |
| `severeScalp` | yes/no | |
| `genital` | yes/no | |
| `palmsSoles` | yes/no | |
| `nailsAffected` | count of nails with onycholysis/onychodystrophy | |
| `itchPainBurning` | yes/no | |
| `recalcitrantPlaques` | yes/no | |
| `jointSymptoms` | yes/no | arthritis / joint involvement |
| `topicalFailure` | yes/no | cannot be controlled with topical treatment |
| `conventionalSystemicFailure` | yes/no | non-response, contraindication or intolerance to conventional systemic therapy |
| `relapseWithin3Months` | yes/no | |
| `rapidWorsening` | yes/no | |
| `diagnosticUncertainty` | yes/no | |
| `nailMajorImpact` | yes/no | |
| `majorWellbeingImpact` | yes/no | |

A field left empty is **unknown**, never treated as "no". Rules that need an unknown field report it as missing instead of guessing.

## Rules

### U1: Same-day referral (generalised pustular psoriasis or erythroderma)

- **Source:** NICE CG153, recommendation 1.2.1.11.
- **Condition:** `generalisedPustular` OR `erythroderma`.
- **Outcome:** urgency `SAME_DAY`.
- **Wording (short quote):** "referred immediately for same-day specialist assessment and treatment."

### U2: Children and young people

- **Source:** NICE CG153, recommendation 1.2.1.12.
- **Condition:** `age < 18`.
- **Outcome:** referral indicated at presentation. Does not by itself raise urgency.

### R1: Routine dermatology referral indications

- **Source:** NICE CG153, recommendation 1.2.1.10.
- **Condition (any):** `diagnosticUncertainty`; `bsa > 10`; `topicalFailure`; `nailMajorImpact`; `majorWellbeingImpact`. (1.2.1.10 also covers acute guttate psoriasis needing phototherapy, which Sentriage does not model.)
- **Outcome:** referral indicated.

### S1: Mild plaque psoriasis

- **Source:** TR2025 p.5 [PDF p.11], table "Hafif Plak Psoriasisi"; EG2025 p.23 (2011 European consensus definition).
- **Condition:** `pasi ≤ 10` AND `bsa ≤ 10` AND `dlqi ≤ 10` AND no upgrade criterion (S3) present. TR2025 adds `pga ≤ 2`.
- **Outcome:** severity `MILD`.

### S2: Moderate-to-severe by scores

- **Source:** EG2025 p.23: "(PASI > 10 or BSA > 10) AND DLQI > 10". TR2025 p.5 [PDF p.11] table: VYA >10 / PAŞİ >10 / DGD >2 and DYKİ >10.
- **Condition:** (`pasi > 10` OR `bsa > 10`) AND `dlqi > 10`.
- **Outcome:** severity `MODERATE_TO_SEVERE`.

### S3: Upgrade criteria (mild scores, but moderate-to-severe disease)

- **Source:** TR2025 p.5 [PDF p.11], list under "Bu özellikler"; EG2025 p.23.
- **Condition (any):** `visibleAreas`; `severeScalp`; `genital`; `palmsSoles`; `nailsAffected ≥ 2`; `itchPainBurning`; `recalcitrantPlaques`; `jointSymptoms`.
- **Outcome:** severity `MODERATE_TO_SEVERE`.
- **Source difference:** EG2025's list (from the 2011 consensus) has six items and does not include palms/soles or arthritis; TR2025 has eight. Sentriage uses the TR2025 list and reports which source each matched item comes from.

### S4: Severity gap (scores fit neither definition)

- **Source:** derived from S1 and S2 above, not a rule stated in any guideline.
- **Condition:** (`pasi > 10` OR `bsa > 10`) AND `dlqi ≤ 10` AND no S3 criterion.
- **Outcome:** severity `UNCLASSIFIED`, flagged for clinician review. Both definitions require DLQI > 10 for moderate-to-severe and PASI ≤ 10 AND BSA ≤ 10 for mild, so a patient with high PASI and low DLQI is not covered by either. Sentriage says so rather than picking one.

### I1: Systemic therapy candidate (IPC)

- **Source:** TR2025 p.5 [PDF p.11] (IPC 2019 Delphi); EG2025 p.23–24 (same IPC statement).
- **Condition (any):** BSA threshold (see conflict below); any special site (`visibleAreas` for face, `palmsSoles`, `severeScalp`, `nailsAffected ≥ 1`, `genital`); `topicalFailure`.
- **Outcome:** systemic therapy candidate.
- **Source conflict:** TR2025 states the BSA criterion as **VYA ≥ 10**; EG2025 quotes the IPC statement as **body surface area > 10%**. NICE 1.2.1.10 also uses "more than 10%". At exactly `bsa = 10` the sources disagree. Sentriage reports this as a guideline conflict instead of silently picking one.

### B1: Biologic pathway assessment

- **Source:** TR2025 p.42 [PDF p.48], "Biyolojik ajan için uygunluk ölçütleri".
- **Condition:** (A) any of `rapidWorsening`, `visibleAreas`, `palmsSoles`, `genital`, `erythroderma`, `generalisedPustular`, `jointSymptoms`; AND (B) any of `conventionalSystemicFailure`, `relapseWithin3Months`.
- **Outcome:** biologic eligibility assessment indicated.

### P1: Psoriatic arthritis assessment

- **Source:** NICE CG153 recommendation 1.2.2.1 (offer annual psoriatic arthritis assessment); TR2025 p.5 lists arthritis as an upgrade criterion.
- **Condition:** `jointSymptoms`.
- **Outcome:** psoriatic arthritis assessment flag. NICE does not state "refer to rheumatology" here, so Sentriage does not claim it does.

## Urgency mapping (Sentriage's own decision, not from a guideline)

The guidelines define severity and eligibility. Turning those into a queue priority is a design decision made by Sentriage, and it is configurable in Confluence:

| Result | Urgency |
|---|---|
| U1 matched | `SAME_DAY` |
| S2 or S3 (moderate-to-severe), or B1 | `PRIORITY` |
| Referral indicated (R1 or U2) and not above | `ROUTINE` |
| S1 mild and no referral indication | `NOT_INDICATED` (suitable for primary care management) |
| Required fields unknown, so none of the above can be decided | `INCOMPLETE` (lists the missing fields) |
| S4 gap or I1 conflict | shown alongside the urgency as a flag for clinician review |

Sentriage never issues a diagnosis. Every result is a prioritisation suggestion for the reviewing clinician, with the rules that produced it.
