// Realistic, synthetic psoriasis referral vignettes for clinician review.
//
// These are NOT labelled with an expected answer. run-eval.mjs writes them
// to eval/clinician-review.csv with Sentriage's output and an empty
// clinician_urgency column. A dermatologist fills that column in with the
// urgency they would assign (SAME_DAY, PRIORITY, ROUTINE, NOT_INDICATED,
// CLINICIAN_REVIEW or INCOMPLETE), and the next eval run reports agreement.
//
// The structured `referral` is what a triager would enter in the panel
// from the text; fields the text doesn't mention are left unknown.
// Several vignettes are deliberately hard (borderline scores, conflicting
// signals, missing information), because easy cases say little about
// whether the rules hold up.

export const VIGNETTES = [
  {
    id: 'v01',
    text: '52-year-old man, plaque psoriasis for 20 years, now red and scaling over almost the whole body for 5 days, shivering, feels unwell. GP unable to estimate PASI.',
    referral: { age: 52, erythroderma: true, generalisedPustular: false },
  },
  {
    id: 'v02',
    text: '29-year-old woman, sudden widespread sterile pustules on erythematous skin, fever 38.6 C. Previously stable plaque psoriasis; recently stopped oral steroids prescribed elsewhere.',
    referral: { age: 29, generalisedPustular: true, erythroderma: false, rapidWorsening: true },
  },
  {
    id: 'v03',
    text: '41-year-old man, PASI 16, BSA 18%, DLQI 19. Three topical regimens over a year without control. No pustules, no erythroderma. Morning stiffness in fingers for 45 minutes.',
    referral: { age: 41, pasi: 16, bsa: 18, dlqi: 19, generalisedPustular: false, erythroderma: false, topicalFailure: true, jointSymptoms: true },
  },
  {
    id: 'v04',
    text: '35-year-old woman, PASI 6, BSA 4%, DLQI 14. Plaques on the scalp (severe, extending to forehead) and genital area. Avoiding intimacy and swimming.',
    referral: {
      age: 35, pasi: 6, bsa: 4, dlqi: 14, generalisedPustular: false, erythroderma: false,
      severeScalp: true, genital: true, visibleAreas: true, majorWellbeingImpact: true,
    },
  },
  {
    id: 'v05',
    text: '63-year-old man, PASI 3, BSA 2%, DLQI 2, PGA 1. Elbows and knees only, well controlled with calcipotriol/betamethasone. Asks for a dermatology check-up.',
    referral: {
      age: 63, pasi: 3, bsa: 2, dlqi: 2, pga: 1, nailsAffected: 0, generalisedPustular: false, erythroderma: false,
      visibleAreas: false, severeScalp: false, genital: false, palmsSoles: false, itchPainBurning: false,
      recalcitrantPlaques: false, jointSymptoms: false, topicalFailure: false, conventionalSystemicFailure: false,
      relapseWithin3Months: false, rapidWorsening: false, diagnosticUncertainty: false, nailMajorImpact: false, majorWellbeingImpact: false,
    },
  },
  {
    id: 'v06',
    text: '15-year-old girl, new scaly plaques on trunk after a sore throat 2 weeks ago, small drop-like lesions. No systemic symptoms.',
    referral: { age: 15, generalisedPustular: false, erythroderma: false },
  },
  {
    id: 'v07',
    text: '47-year-old woman, PASI 12, BSA 11%, DLQI 7. Works outdoors, says the plaques bother her little. No special sites, no joint symptoms.',
    referral: {
      age: 47, pasi: 12, bsa: 11, dlqi: 7, generalisedPustular: false, erythroderma: false, visibleAreas: false,
      severeScalp: false, genital: false, palmsSoles: false, itchPainBurning: false, recalcitrantPlaques: false,
      jointSymptoms: false, nailsAffected: 0, topicalFailure: false, diagnosticUncertainty: false,
      nailMajorImpact: false, majorWellbeingImpact: false, conventionalSystemicFailure: false, relapseWithin3Months: false, rapidWorsening: false,
    },
  },
  {
    id: 'v08',
    text: '38-year-old man on methotrexate 15 mg weekly for 6 months, PASI 14, DLQI 16, painful fissured palms and soles; methotrexate stopped once for raised liver enzymes.',
    referral: {
      age: 38, pasi: 14, dlqi: 16, generalisedPustular: false, erythroderma: false, palmsSoles: true,
      itchPainBurning: true, conventionalSystemicFailure: true,
    },
  },
  {
    id: 'v09',
    text: 'Referral letter: "Psoriasis, please see." No further details. Age 30.',
    referral: { age: 30 },
  },
  {
    id: 'v10',
    text: '55-year-old woman, PASI 5, BSA 10%, DLQI 6. Onycholysis in one toenail, no other special sites. Topicals partly effective.',
    referral: {
      age: 55, pasi: 5, bsa: 10, dlqi: 6, nailsAffected: 1, generalisedPustular: false, erythroderma: false,
      visibleAreas: false, severeScalp: false, genital: false, palmsSoles: false, itchPainBurning: false,
      recalcitrantPlaques: false, jointSymptoms: false, topicalFailure: false, diagnosticUncertainty: false,
      nailMajorImpact: false, majorWellbeingImpact: false, conventionalSystemicFailure: false, relapseWithin3Months: false, rapidWorsening: false,
    },
  },
  {
    id: 'v11',
    text: '44-year-old man, PASI 8, BSA 7%, DLQI 13. Intensely itchy plaques keeping him awake. GP unsure whether this is psoriasis or eczema.',
    referral: { age: 44, pasi: 8, bsa: 7, dlqi: 13, generalisedPustular: false, erythroderma: false, itchPainBurning: true, diagnosticUncertainty: true },
  },
  {
    id: 'v12',
    text: '26-year-old woman, psoriasis cleared on adalimumab, stopped 2 months ago for pregnancy planning, now PASI 18 and DLQI 21 with rapid spread.',
    referral: {
      age: 26, pasi: 18, dlqi: 21, generalisedPustular: false, erythroderma: false,
      rapidWorsening: true, relapseWithin3Months: true,
    },
  },
];
