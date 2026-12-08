# Men's Dressing Rules & Styling Ground-Truth Research

**Document ID**: `docs/research/mens_dressing_rules_ground_truth.md`  
**Date**: `2026-12-05`  
**Target Engine**: `DressApp AI Stylist RAG` (`backend/app/services/fashion_rules_rag.py` & `backend/app/data/fashion_rules_seed.json`)  
**Companion Document**: `docs/research/womens_dressing_rules_ground_truth.md` (`rule_women_*`)  
**Status**: Research & RAG Ingestion Specification (Research-Only; Seed & Engine Unmodified)  
**Scope**: Authoritative, RAG-ready ground-truth rules for men's dressing across fit & structural tailoring checkpoints, 5-body-type + height/face-shape proportions, casual/smart-casual capsule formulas, complexion contrast & suit-to-shoe/neckwear color logic, Western dress codes & style psychology, footwear/watches/jewelry/hats/accessories, and hot-weather tailoring, wardrobe maintenance, and grooming finish.

---

## 1. Executive Summary & Overlap / Gap Matrix

DressApp's existing `fashion_rules_seed.json` (99 canonical rules) provides baseline axioms for color composition (`rule_color_*`), thermodynamics (`rule_weather_*`), cultural/religious modesty (`rule_cultural_*`), geopolitical safety (`rule_geopolitical_*`), and a handful of general tailoring rules (`rule_tailoring_proportions_collar_button`, `rule_formal_black_tie_waistband`, `rule_accessories_leather_hardware_sync`, `rule_occasion_business_formal`, `rule_occasion_smart_casual`). However, it lacks comprehensive, operational menswear ground truth across 8-point dress-shirt fit diagnostics, trouser rise/break geometry, 5 male body builds + short/tall/face-shape optical balancing, odd-jacket separates rules, suit-to-shoe darkness & "no near-miss" matrices, 7-tier shoe formality ladders, watch/jewelry/hat scaling, hot-weather weave diagnostics, and cedar/garment/grooming finish standards.

This document defines **36 atomic, non-redundant men's styling rules** (`rule_men_*`) engineered as the exact architectural twin of `docs/research/womens_dressing_rules_ground_truth.md` so both catalogs can be ingested together into `backend/app/data/fashion_rules_seed.json` and gated via `is_male` / `is_female` in `backend/app/services/fashion_rules_rag.py`. Every `Compact RAG Statement` is strictly `<= 240` characters so `format_rules_for_prompt(max_chars_per_rule=240)` never truncates mid-axiom.

### Overlap & Gap Matrix Against Existing `fashion_rules_seed.json` (99 Rules)

| Existing Seed Rule ID | Existing Scope | Relationship to Men's Ground Truth | Classification | New / Extending `rule_men_*` ID(s) |
| :--- | :--- | :--- | :--- | :--- |
| `rule_tailoring_proportions_collar_button` | Basic collar reveal, jacket bottom button, no-to-half break | Expands into full 8-point dress-shirt checklist, jacket acromion/collar-gap/chest-X/vent/seat checkpoints, Pinch Test, and casual tee/stretch specs | **Refinement / Men's Extension** | `rule_men_fit_over_brand_golden_rule`, `rule_men_fit_dress_shirt_checklist`, `rule_men_fit_jacket_buttoning_checkpoints`, `rule_men_fit_trouser_rise_taper_break`, `rule_men_fit_casual_tees_knits_stretch` |
| `rule_proportion_rule_of_thirds`, `rule_proportion_volume_counterbalance` | Generic 1/3:2/3 ratio and loose/slim contrast | Specializes into 5 male builds (Trapezoid, Inverted Triangle, Rectangle, Triangle, Oval), short/tall height adjustments, and face-shape collar/eyewear/hat geometry | **Refinement / Men's Extension** | `rule_men_shape_trapezoid_athletic`, `rule_men_shape_inverted_triangle_muscular`, `rule_men_shape_rectangle_slim`, `rule_men_shape_triangle_wider_hips`, `rule_men_shape_oval_stocky`, `rule_men_proportion_short_tall_verticality`, `rule_men_proportion_face_collar_eyewear_hats` |
| `rule_color_60_30_10`, `rule_color_neutral_anchor`, `rule_color_12_season_flow` | Generic color wheel & 12-season flow | Adds 3:1 neutral capsule formula, odd-jacket separates contrast, Navy/Charcoal first-suit hierarchy, Flusser complexion contrast, and suit-to-shoe darkness | **Refinement / Men's Extension** | `rule_men_style_neutral_capsule_3_to_1`, `rule_men_style_odd_jacket_separates_contrast`, `rule_men_color_first_suit_hierarchy`, `rule_men_color_complexion_contrast`, `rule_men_color_suit_to_shoe_darkness` |
| `rule_pattern_scale_contrast`, `rule_pattern_geometric_contrast` | Flusser pattern scale & geometric contrast | Adds tie-to-shirt darkness, complementary non-matching pocket squares, trouser-matched OTC socks, and tie-blade-to-lapel width parity | **Refinement / Men's Extension** | `rule_men_color_tie_pocket_square_socks`, `rule_men_proportion_tie_lapel_pattern_scale` |
| `rule_occasion_smart_casual`, `rule_capsule_versatility_density` | Basic smart casual & capsule density | Adds Fit->Footwear->Simplicity upgrade ladder, "more details = more casual" rule, thin-to-thick layering hierarchy, Rule of Seven, and signature uniform | **Refinement / Men's Extension** | `rule_men_style_casual_elevation_ladder`, `rule_men_style_layering_hierarchy`, `rule_men_style_signature_uniform_investment`, `rule_men_dresscode_casual_weekend`, `rule_men_dresscode_smart_business_casual` |
| `rule_occasion_business_formal`, `rule_psychology_warmth_competence_navy`, `rule_psychology_enclothed_cognition_formal` | Dark suit + navy warmth/competence + enclothed focus | Adds interview (+1 tier) rule, Cocktail/Black Tie Optional tiers, Halo/symmetry research, and RMRS 7 Deadly Style Sins | **Refinement / Men's Extension** | `rule_men_dresscode_business_formal_interview`, `rule_men_dresscode_cocktail_black_tie_opt`, `rule_men_psychology_halo_seven_sins` |
| `rule_cultural_western_black_tie`, `rule_cultural_western_white_tie`, `rule_formal_black_tie_waistband` | Tuxedo & tailcoat specs + waistband rule | Consolidates full men's Black/White Tie dress-code specifics (no vents, no belt, OTC black silk socks, patent/mirror shoes, watch omission) | **Refinement / Men's Extension** | `rule_men_dresscode_black_white_tie` |
| `rule_accessories_leather_hardware_sync` | Match leather & metal tones | Expands into 7-level dress shoe formality ladder, no-belt tuxedo/braces rule, watch case/wrist/cuff sizing, jewelry cap, and hat/sunglasses/bag etiquette | **Refinement / Men's Extension** | `rule_men_footwear_formality_ladder`, `rule_men_accessories_belt_leather_metal_sync`, `rule_men_accessories_watch_scale_formality`, `rule_men_accessories_jewelry_restraint`, `rule_men_accessories_hats_sunglasses_bags` |
| `rule_weather_summer_breathability` | General >25°C breathability | Adds menswear breath/light weave tests, 6–9.5 oz fresco wool, seersucker, <12 oz denim, guayaberas, unlined summer jackets, and global city shorts taboo | **New Men-Specific Rule** | `rule_men_weather_hot_breathable_tailoring` |
| *(No existing equivalent)* | Shoe trees, 2:1 vinegar salt removal, wool dry-clean restraint, iron order, Safety Zone hair & beard neckline | Completely absent from existing 99 rules | **New Men-Specific Rule** | `rule_men_maintenance_garment_shoe_care`, `rule_men_grooming_hair_beard_skin_finish` |

> **Composition with `cultural_modesty` Rules**: All 36 `rule_men_*` axioms defer to Priority-10 `cultural_modesty` and `geopolitical` rules whenever a user has `modesty_level` set or requests a religious/restricted venue (e.g., kippah in synagogue, Ihram in Makkah, no camo in Barbados, no Western ties in restricted state venues).

---

## 2. Master Ground-Truth Rules Catalog

### Group A: Fit, Tailoring & Structural Checkpoints

#### Rule 1: `rule_men_fit_over_brand_golden_rule`
- **Title**: Fit-Over-Price Golden Rule & Tailor Baseline
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Prioritize tailored fit over brand logos or price: a well-fitted budget garment outperforms an ill-fitting luxury piece. Use comfort during movement as the baseline—no pinching/bunching (too small) and no billowing/sagging (too large).
- **Detailed Stylist Guidance**: Fit accounts for roughly 90% of visual polish. When advising purchases or closet audits, evaluate drape across hang points (shoulders and waist) first rather than label prestige. Use the "Pull 3" dressing-room method (target size, one up, one down), budget for simple tailor adjustments (sleeve length, trouser hem, waist suppression) even on affordable off-the-rack items, and pace custom/MTM orders starting with 1–3 versatile staples before building a full wardrobe.
- **Negative Constraint**: Never recommend buying off-the-rack suits or shirts 1–2 sizes too large, prioritizing a designer label over shoulder/chest fit, or front-loading an entire custom wardrobe in exotic fabrics before validating fit.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["top", "bottom", "outerwear"]`, `tags: ["fit", "tailoring", "alterations", "mtm", "bespoke", "halo_effect"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white cotton poplin dress shirt tailored cleanly at the waist.
  - *Bottom*: Dark navy tailored worsted-wool trousers hemmed cleanly to shoe height.
  - *Layer/Outerwear*: Half-canvassed navy 2-button suit jacket with shoulder-hugging fit.
  - *Footwear*: Black box-calf cap-toe Oxfords.
  - *Accessories*: Black calfskin belt and slim silver dress watch.
- **Sources**: [S1], [S2], [S13], [S14], [S15]

#### Rule 2: `rule_men_fit_dress_shirt_checklist`
- **Title**: Dress Shirt 8-Point Fit & Collar Checklist
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Verify 8 shirt-fit points: 2 fingers inside buttoned collar, shoulder seam on bone edge, tapered torso without waist billowing, high tapered armholes, cuffs to thumb base (½" past jacket), and tucked hem to fly bottom.
- **Detailed Stylist Guidance**: Under the RMRS 8-point checklist, a properly fitted dress shirt hugs torso contours cleanly when tucked without "muffin-top" billowing. Sleeves taper along the arm and cuffs fit comfortably over a wristwatch without slipping over the hand unfastened. Dress shirt tails end near the bottom of the trouser fly so they stay tucked all day (conversely, casual untucked shirts should end mid-fly). Prefer collar-stay slots, mother-of-pearl buttons, 8–12 stitches/inch, and pocketless fronts for formal wear.
- **Negative Constraint**: Strictly forbid wearing long-tailed dress shirts untucked, wearing shirts with overhanging shoulder seams, or pairing buttoned collars that gap or strangle the neck.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["top"]`, `tags: ["dress_shirt", "collar", "cuffs", "sleeve_length", "untucked", "rmrs"]`
- **Example Look Composition**:
  - *Top/Shirt*: Light-blue poplin pocketless dress shirt with collar stays, tapered waist, and ½" cuff reveal.
  - *Bottom*: Mid-rise charcoal flannel trousers at the natural waist.
  - *Layer/Outerwear*: Charcoal worsted suit jacket.
  - *Footwear*: Black cap-toe Oxford balmorals.
  - *Accessories*: Conservative burgundy grenadine tie and black leather dress belt.
- **Sources**: [S2], [S12], [S15]

#### Rule 3: `rule_men_fit_jacket_buttoning_checkpoints`
- **Title**: Suit Jacket & Blazer Structural Checkpoints & Buttoning Rules
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Jacket shoulder seams must end on the natural shoulder bone, collar hug shirt cleanly, chest close with zero "X" crease, and rear hem cover the seat. Leave bottom button undone on single-breasted jackets; keep double-breasted buttoned.
- **Detailed Stylist Guidance**: Shoulders cannot be cheaply altered off-the-rack, making acromion alignment non-negotiable. Ensure the jacket remains stationary during arm movement, displays ~0.5" of shirt cuff, and covers the bottom curve of the buttocks in back (more reliable than the thumb-knuckle heuristic). Use the buttoning hierarchy: 2-button = always top, never bottom; 3-button = sometimes top, always middle, never bottom; double-breasted = always buttoned (and never single-vented). Favor double side vents for seated ease and half/full horsehair canvassing for natural chest drape.
- **Negative Constraint**: Never button the bottom button of a single-breasted jacket or waistcoat, never tolerate a visible shirt-to-jacket collar gap, and avoid single-vented double-breasted jackets or fused boxy shoulders.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["outerwear"]`, `tags: ["suit_jacket", "blazer", "buttoning", "collar_gap", "shoulders", "vents", "canvassed"]`
- **Example Look Composition**:
  - *Top/Shirt*: White spread-collar barrel-cuff dress shirt showing ½" cuff.
  - *Bottom*: Navy worsted trousers with double side-vent matching jacket.
  - *Layer/Outerwear*: Half-canvassed 2-button navy suit jacket (top button fastened, bottom unbuttoned).
  - *Footwear*: Dark brown leather Oxfords or Derbies.
  - *Accessories*: Patterned silk pocket square and dark brown belt.
- **Sources**: [S2], [S15], [S17]

#### Rule 4: `rule_men_fit_trouser_rise_taper_break`
- **Title**: Trouser Rise, Pinch-Test Taper & Hem Break Calibration
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: Wear dress trousers at the natural waist (mid/high rise) and casual jeans/chinos at the hip with 0.5"–1" thigh slack (Pinch Test); taper cleanly to the ankle with no break or a slight break covering 50–75% of shoe length—never pooling.
- **Detailed Stylist Guidance**: Wearing dress trousers low on the hips forces belt cinching, creates stomach bulge, and makes tucked shirts billow. Match cut to leg build: tapered for average builds, straight for muscular legs, athletic-taper for thick thighs/seat. Apply Peter Nguyen's Pinch Test (0.5"–1" horizontal fabric slack at thigh/calf). Calibrate break to aesthetic and height: "no break" (just kissing shoe top) elongates shorter legs sharply; "slight break" is modern and ideal for jeans/chinos; "medium/full break" suits tall men and traditional fuller cuts.
- **Negative Constraint**: Forbid drop-crotch pants, heavy fabric stacking/puddling over shoes, "painted-on" skintight denim ("yoga tights"), and wearing dress slacks low beneath a protruding belly.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["bottom"]`, `tags: ["trousers", "jeans", "rise", "trouser_break", "pinch_test", "taper", "hemming"]`
- **Example Look Composition**:
  - *Top/Shirt*: Fine-gauge navy merino crewneck over white tee.
  - *Bottom*: Medium-rise slim-tapered dark indigo jeans with 0.75" thigh slack and slight break.
  - *Layer/Outerwear*: Unstructured camel hopsack blazer.
  - *Footwear*: Espresso suede Chelsea boots.
  - *Accessories*: Espresso suede belt.
- **Sources**: [S2], [S13], [S14], [S16]

#### Rule 5: `rule_men_fit_casual_tees_knits_stretch`
- **Title**: T-Shirt, Polo & Casual Stretch-Fabric Fit Standards
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: Casual T-shirts and polos must hit the shoulder bone, hug the upper bicep cleanly, follow torso lines without billowing, and terminate around mid-fly; cap elastane in everyday jeans and chinos at <=1% stretch for crisp shape retention.
- **Detailed Stylist Guidance**: An elevated casual silhouette starts with plain heavyweight cotton crewnecks (collar resting cleanly at the collarbone; reserve V-necks for hidden undershirts or muscular frames). Sleeves should end mid-bicep without flaring like wings, and hems must fall between the beltline and mid-fly so raising arms doesn't expose skin while avoiding leg-shortening longline droop. Keep casual denim/chinos at 99–100% cotton (<=1% stretch) so knees don't bag out after two wears.
- **Negative Constraint**: Avoid stretched bacon-neck collars, wide flaring tee sleeves, overly long tees hanging below the crotch, and high-spandex "jeggings" denim with artificial sheen.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual"]`, `primary_roles: ["top", "bottom"]`, `tags: ["tshirt", "polo", "bicep_fit", "stretch_limit", "denim", "casual_fit"]`
- **Example Look Composition**:
  - *Top/Shirt*: Heavyweight 100% combed-cotton white crewneck tee (shoulder seams on bone, mid-bicep sleeves, mid-fly hem).
  - *Bottom*: 99% cotton / 1% elastane dark-indigo tapered jeans.
  - *Layer/Outerwear*: Olive cotton Harrington jacket.
  - *Footwear*: Clean minimalist white leather low-top sneakers.
  - *Accessories*: Steel field watch on nylon or brown leather strap.
- **Sources**: [S13], [S14], [S16]

---

### Group B: Men's Body Types, Height & Face-Shape Proportions

#### Rule 6: `rule_men_shape_trapezoid_athletic`
- **Title**: Trapezoid / Balanced Athletic Frame Styling
- **Category**: `silhouette_proportion`
- **Priority**: `7`
- **Compact RAG Statement**: For Trapezoid frames (broad shoulders tapering naturally to a trim waist), emphasize natural symmetry with tailored slim/close-fit trousers, gently waist-suppressed blazers, and distinctive subtle accents so the look never reads generic.
- **Detailed Stylist Guidance**: Because the trapezoid frame already mirrors the classic tailored ideal, most classic cuts fit effortlessly as long as excess bagginess is removed. Use single-button waist closure on tailored blazers, close-fitting flat-front trousers, properly proportioned 3–3.5" ties hitting the belt buckle, and vertical stripes to add height or subtle checks/plaids for horizontal breadth. Differentiate with intentional focal details—a contrasting pocket square, quality timepiece, or sharp leather shoes.
- **Negative Constraint**: Avoid boxy untailored sack cuts that erase waist taper, overly skinny/short novelty ties, and bland monotonous pairings lacking any personal accent.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["top", "bottom", "outerwear"]`, `tags: ["trapezoid", "athletic", "body_shape", "tailored", "waist_taper"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp light-blue pinpoint Oxford shirt.
  - *Bottom*: Slim-tailored medium-grey wool trousers.
  - *Layer/Outerwear*: Navy hopsack blazer with natural waist suppression.
  - *Footwear*: Oxblood leather penny loafers or brogues.
  - *Accessories*: Navy-and-burgundy patterned silk pocket square and brown leather dress watch.
- **Sources**: [S1]

#### Rule 7: `rule_men_shape_inverted_triangle_muscular`
- **Title**: Inverted Triangle / Broad-Chest Frame Balancing
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Inverted Triangle frames (broad chest/shoulders, narrow hips), soften upper bulk using unstructured/unpadded jackets, regular V-neck tees, and slim shirts sized for chest room, balanced by straight or athletic-taper trousers.
- **Detailed Stylist Guidance**: Athletic, broad-shouldered men risk looking top-heavy ("ice-cream cone") if they add shoulder pads or wear skin-tight tapered jeans. Keep upper layers soft and unpadded (Neapolitan/unstructured shoulders, narrower notch lapels), pair with V-neck tees that guide eyes downward, and add subtle visual mass below the waist via straight-leg or athletic-tapered jeans, patterned/checked trousers, or horizontal stripes below the chest.
- **Negative Constraint**: Strictly avoid padded jacket shoulders, wide sweeping peak lapels, boat/scoop necklines, skintight "costume" tees, and skinny jeans creating a "chicken-leg" silhouette.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "bottom", "outerwear"]`, `tags: ["inverted_triangle", "muscular", "broad_shoulders", "body_shape", "athletic_taper", "unstructured"]`
- **Example Look Composition**:
  - *Top/Shirt*: Soft grey cotton-spandex V-neck tee or slim-fit shirt sized for chest ease.
  - *Bottom*: Straight-leg dark charcoal chinos or windowpane-check wool trousers.
  - *Layer/Outerwear*: Unstructured navy cotton-wool blazer with zero shoulder padding.
  - *Footwear*: Substantial brown suede chukka or wingtip boots.
  - *Accessories*: Brown leather belt and medium-weight diver or chronograph watch.
- **Sources**: [S1], [S13]

#### Rule 8: `rule_men_shape_rectangle_slim`
- **Title**: Rectangle / Slim Frame: Shoulder Width & Dimensional Layering
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Rectangle/thin frames (even shoulder-to-hip width), build a trapezoid line using lightly structured jackets with back waist taper, horizontal chest stripes, layered knits, trouser pleats/cuffs, and flapped pockets.
- **Detailed Stylist Guidance**: Build upper-torso breadth and tactile depth without drowning in oversized fabric. Add visual structure at the shoulders via lightly roped/padded single-breasted blazers, shoulder epaulets on outerwear, horizontal Breton stripes across the upper chest, scarf drapes, and layered button-downs under fine-gauge crewnecks or contrasting cardigans. On trousers, cuffs, pleats, and flapped jacket pockets add welcome fabric substance; ensure shirt collars and cuffs hug wrists and neck snugly.
- **Negative Constraint**: Avoid boxy double-breasted jackets on very thin frames (which accentuate squareness and bulk), narrow jetted pockets that flatten thin hips, and baggy oversized hoodies.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["outerwear", "top", "bottom"]`, `tags: ["rectangle", "slim", "thin", "body_shape", "breton", "structured_shoulders", "cuffs"]`
- **Example Look Composition**:
  - *Top/Shirt*: Navy-and-white horizontal Breton striped long-sleeve tee or OCBD under fine-gauge oatmeal crewneck.
  - *Bottom*: Olive pleated cotton chinos with 1.5" trouser cuffs.
  - *Layer/Outerwear*: Structured camel single-breasted sport coat lightly suppressed at the back waist.
  - *Footwear*: Chestnut leather brogue Derbies.
  - *Accessories*: Slim 38–40 mm leather-strap watch and woven belt.
- **Sources**: [S1], [S2]

#### Rule 9: `rule_men_shape_triangle_wider_hips`
- **Title**: Triangle Frame: Shoulder Broadening & Dark Midsection Grounding
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Triangle frames (waist/hips wider than shoulders), square shoulders with structured-shoulder single-breasted jackets and bright upper chest panels while keeping the midsection in slimming dark solids and straight trousers.
- **Detailed Stylist Guidance**: Counteract sloped or narrow shoulders and fuller lower torso by directing attention upward to the collarbone and shoulder line. Use structured topcoats, crisp blazers with subtle shoulder structure and extra waist ease, fitted waistcoats layered under checked blazers, and dark solid charcoal/navy bottoms in straight or slightly fuller cuts that hang vertically past the hip. Shift bright accent colors up to pocket squares, eyewear, or down to footwear/socks—never the beltline.
- **Negative Constraint**: Avoid slouchy raglan/bomber shoulders that round the upper torso, double-breasted jackets, tight clingy polos, roll-necks, bold waist belts, and skinny tapered trousers.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["outerwear", "top", "bottom"]`, `tags: ["triangle", "pear_male", "body_shape", "structured_shoulders", "straight_leg"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crewneck knit with lighter/brighter upper chest panel fading into dark navy midsection (or crisp white shirt + waistcoat).
  - *Bottom*: Straight-leg dark charcoal wool or dark indigo trousers.
  - *Layer/Outerwear*: Single-breasted navy overcoat or structured blazer with clean shoulder line.
  - *Footwear*: Dark oxblood leather Derbies.
  - *Accessories*: Subtle bright silk pocket square drawing focus near the chest/face.
- **Sources**: [S1]

#### Rule 10: `rule_men_shape_oval_stocky`
- **Title**: Oval / Stocky Build: Vertical Framing & Suspenders Over Tight Belts
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Oval/stocky builds, wear dark solid single-breasted jackets forming a clean central "V", natural-waist trousers held by suspenders/braces instead of tight belts, wider shirt collars, and substantial shoes.
- **Detailed Stylist Guidance**: Avoid cutting a fuller midsection in half horizontally. Wearing high/natural-waist trousers over the fuller waist with internal button braces lets fabric drape vertically without squeezing or causing shirt billowing. Keep jackets single-breasted with only a gentle waist curve (twin vertical lines framing the torso) and avoid heavy belly patterns or horizontal stripes that curve around contours. Pair with decently wide ties reaching the waistband and substantial footwear (never ultra-dainty thin soles with heavy jeans).
- **Negative Constraint**: Strictly avoid tight belts cutting beneath the belly, sharp aggressive jacket waist suppression, vertical stripes that warp visibly over the stomach, and flashy midsection buckles or patterns.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["outerwear", "bottom", "accessory"]`, `tags: ["oval", "big_and_tall", "stocky", "body_shape", "suspenders", "braces", "natural_waist"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp light-blue dress shirt with semi-spread collar and full-length 3.5" silk tie reaching trouser waistband.
  - *Bottom*: High-rise dark charcoal wool trousers held by hidden button-in suspenders (zero belt).
  - *Layer/Outerwear*: Dark charcoal single-breasted 2-button suit jacket with deep front V.
  - *Footwear*: Substantial black or deep burgundy Goodyear-welted leather Derbies/Chelsea boots.
  - *Accessories*: 42–45 mm structured steel dress watch proportioned to wrist/frame.
- **Sources**: [S1], [S2], [S5]

#### Rule 11: `rule_men_proportion_short_tall_verticality`
- **Title**: Short (<5'8") Vertical Elongation vs. Tall (>6'3") Horizontal Breaks
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Short men (<5'8") elongate legs via matched suits/tonal columns, high gorges, peak lapels, no-break high-rise trousers, Rule of Thirds, and 7" shorts; tall men (>6'3") balance stature with pocket flaps, cuffs, belts, and full breaks.
- **Detailed Stylist Guidance**: Standard RTW fit models average ~6'2", meaning unmodified off-the-rack pieces often swallow shorter frames. Shorter men maintain unbroken vertical continuity by choosing high-crotch/natural-waist trousers with no break, braces over contrast belts, high jacket gorges, slanted hacking pockets, four-in-hand knots, pointed/split-toe shoes, and shorts ending 1–3" above the knee (5"–7" inseam). Tall men intentionally break verticality horizontally using belts, flapped pockets, fuller trouser breaks/cuffs, slightly wider lapels, and Pratt-Shelby tie knots (saving tie length).
- **Negative Constraint**: Forbid short men from wearing shorts past the knee, chunky thick-heeled shoes, unmatched high-contrast jacket/pant splits when aiming for height, or long pooling pants/tees; forbid very narrow vertical stripes on men >6'3".
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["outerwear", "bottom", "footwear"]`, `tags: ["short_men", "tall_men", "petite_male", "rule_of_thirds", "no_break", "shorts_inseam"]`
- **Example Look Composition**:
  - *Top/Shirt*: *(Short frame)* Tucked crisp white shirt (1/3 upper zone) with four-in-hand navy tie.
  - *Bottom*: Matched navy high-waisted trousers (2/3 lower zone) tailored to clean no-break.
  - *Layer/Outerwear*: Matched navy blazer with slightly higher gorge and trim waist.
  - *Footwear*: Sleek split-toe or almond-toe dark brown leather shoes (low-profile heel).
  - *Accessories*: Hidden suspenders or low-contrast tonal belt.
- **Sources**: [S2], [S5], [S13], [S14], [S16]

#### Rule 12: `rule_men_proportion_face_collar_eyewear_hats`
- **Title**: Face-Shape Geometry for Collars, Ties, Sunglasses & Hats
- **Category**: `silhouette_proportion`
- **Priority**: `7`
- **Compact RAG Statement**: Counterbalance face geometry: pair thin/long faces with spread/cutaway collars, round/oval sunglasses, and low-crown porkpies; pair round/square faces with point/tab collars, rectangular/square/browline frames, and angled fedoras.
- **Detailed Stylist Guidance**: Facial framing relies on opposite geometry. Thin/oblong faces benefit from horizontal breadth via English spread/cutaway collars, round/oval sunglasses, and flatter porkpie crowns (never tall narrow peaks). Round or square faces elongate via downward straight point/tab collars, full/half Windsor or proportionally anchored knots, tapered fedora/trilby crowns, and angular Rectangle/Square/Wayfarer/Browline frames. Universal sunglasses winners across all 9 RMRS face shapes are **Aviators** and **Wraps**, while **Oversized** frames fail across all 9 shapes.
- **Negative Constraint**: Avoid cutaway collars, club collars, and rounded bowler hats on round faces; avoid pointed collars and tall narrow hats on long thin faces; never recommend oversized sunglasses.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["top", "accessory"]`, `tags: ["face_shape", "collar_style", "spread_collar", "point_collar", "sunglasses", "hats"]`
- **Example Look Composition**:
  - *Top/Shirt*: *(Round face)* Crisp white straight-point collar dress shirt creating vertical lines.
  - *Bottom*: Tailored navy wool trousers.
  - *Layer/Outerwear*: Charcoal blazer.
  - *Footwear*: Dark brown cap-toe Derbies.
  - *Accessories*: Medium-fit tortoise Wayfarer or Browline sunglasses (48–52 mm lens) and angled grey fur-felt fedora (for formal outerwear only).
- **Sources**: [S2], [S8], [S9], [S12], [S15]

---

### Group C: Outfit Composition, Casual & Smart-Casual Formulas

#### Rule 13: `rule_men_style_neutral_capsule_3_to_1`
- **Title**: Men's Neutral Capsule Foundation & 3:1 Ratio
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Build a high-combinatorial menswear capsule around universal neutrals (navy, charcoal, grey, white, black, olive, khaki/camel, brown) at a 3:1 ratio of solid neutrals to accent colors or patterns so almost every top pairs with every bottom.
- **Detailed Stylist Guidance**: Following *The Essential Man*'s 20-piece capsule and RMRS's Interchangeable Wardrobe (14 pieces yielding 120 combinations), anchor ~75% of the closet in versatile neutrals and blues—dark wash jeans, grey flannel/chinos, olive chinos, crisp white/light-blue OCBDs, plain white/black/navy/grey tees, navy blazer, camel/grey knitwear, and classic leather footwear. Maintaining 3:1 neutral-to-accent density eliminates "nothing to wear" friction and prevents loud clashing.
- **Negative Constraint**: Avoid accumulating isolated novelty colors, bright statement pants, or busy patterned shirts before core neutral staples (navy blazer, white/light-blue shirts, dark jeans, grey trousers) are covered.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["capsule", "neutrals", "3_to_1", "interchangeable", "minimalist", "staples"]`
- **Example Look Composition**:
  - *Top/Shirt*: Light-blue Oxford cloth button-down (OCBD).
  - *Bottom*: Olive green straight-tapered cotton chinos.
  - *Layer/Outerwear*: Navy unstructured wool-hopsack blazer.
  - *Footwear*: Medium-brown suede loafers or minimalist white leather sneakers.
  - *Accessories*: Brown braided or smooth leather belt and steel field watch.
- **Sources**: [S2], [S13], [S14], [S19]

#### Rule 14: `rule_men_style_casual_elevation_ladder`
- **Title**: Casual Upgrade Ladder (Fit -> Footwear -> Simplicity) & Detail Heuristic
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Upgrade casual outfits in strict order: (1) dial in fit, (2) swap worn gym trainers for minimalist sneakers, boots, or loafers, (3) strip loud graphics for clean solids. Remember: more pockets, seams, color, and texture = more casual.
- **Detailed Stylist Guidance**: Under Jose Zuniga's TMF progression and Peter Nguyen's "more means more casual" heuristic, replacing frayed trainers and graphic hoodies immediately elevates everyday presence without dressing stiffly. Step up systematically: light baggy distressed jeans -> slim-tapered dark indigo jeans, grey wool flannels, or earth-tone corduroys; graphic tees -> solid fitted tees, polos, Henleys, or OCBDs; hoodies -> quarter-zips, cardigans, flannel overshirts, or unstructured blazers. Remember button-**down** collars are inherently more casual than button-**ups**.
- **Negative Constraint**: Strictly avoid graphic/slogan tees, distressed/ripped jeans, baggy boot-cut denim, oversized athletic sneakers, and corporate logo polos in elevated casual or date settings.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual"]`, `primary_roles: ["top", "bottom", "footwear", "outerwear"]`, `tags: ["casual_upgrade", "dark_denim", "minimalist_sneakers", "ocbd", "tmf", "simplicity"]`
- **Example Look Composition**:
  - *Top/Shirt*: Fitted charcoal merino polo or solid white OCBD (sleeves neatly rolled mid-forearm).
  - *Bottom*: Clean dark-indigo unripped tapered denim.
  - *Layer/Outerwear*: Dark brown suede trucker jacket or olive overshirt.
  - *Footwear*: Crisp white leather minimalist sneakers (zero loud logos).
  - *Accessories*: Brushed steel chronograph watch and dark brown leather belt.
- **Sources**: [S4], [S13], [S16], [S20]

#### Rule 15: `rule_men_style_odd_jacket_separates_contrast`
- **Title**: Odd Jacket & Trousers Separates Contrast Rule
- **Category**: `color_harmony`
- **Priority**: `9`
- **Compact RAG Statement**: When pairing an odd blazer or sport coat with non-matching trousers, enforce clear contrast in both color and fabric weave (e.g., textured navy hopsack blazer + medium-grey flannel pants); never wear an orphaned smooth worsted suit jacket.
- **Detailed Stylist Guidance**: Per Permanent Style and Gentleman's Gazette tailoring rules, pairing trousers that are only slightly different in shade or formality from a jacket looks like an accidental mismatched suit. Odd jackets (navy blazer, tweed, flannel, corduroy, hopsack, linen-silk-wool) feature looser textured weaves, patch pockets, or horn/brass buttons that bridge cleanly with contrasting cavalry twill, grey wool flannel, or cotton chinos. Reserve smooth, tightly woven pinstripe or worsted suit jackets strictly for their matching suit trousers.
- **Negative Constraint**: Never pair a smooth worsted charcoal or pinstripe suit jacket with jeans or near-matching dark trousers; avoid wearing navy jackets with nearly identical dark-navy chinos unless clearly separated in texture.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business"]`, `primary_roles: ["outerwear", "bottom"]`, `tags: ["odd_jacket", "separates", "blazer", "sport_coat", "contrast", "orphaned_suit"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white and light-blue bengal-stripe dress shirt.
  - *Bottom*: Medium-grey worsted flannel trousers (clear light/texture contrast against jacket).
  - *Layer/Outerwear*: Textured navy hopsack blazer with patch pockets and horn buttons.
  - *Footwear*: Dark brown suede penny loafers or brogue Derbies.
  - *Accessories*: Burgundy/cream printed silk pocket square and dark brown leather belt.
- **Sources**: [S4], [S17], [S18]

#### Rule 16: `rule_men_style_layering_hierarchy`
- **Title**: Men's Thin-to-Thick & Smooth-to-Textured Layering Hierarchy
- **Category**: `texture_material`
- **Priority**: `8`
- **Compact RAG Statement**: Layer inside-out, thin-to-thick, smooth-to-textured: (1) fitted tee/OCBD/chambray, (2) cardigan, V-neck, or overshirt, (3) unstructured blazer, field/leather jacket, or tailored wool overcoat—never puffy coats over suits.
- **Detailed Stylist Guidance**: Effective menswear layering creates depth without bulkiness or collar collisions. Tuck or neatly frame collars cleanly beneath crewnecks, V-necks, or cardigans (keep collar points inside sweater openings). Ensure outer layers exceed mid-layer length cleanly (e.g., overcoat below blazer hem) and add textural contrast (smooth poplin -> brushed merino -> structured wool tweed). For denim jackets, contrast against chinos, corduroys, or off-tone trousers to avoid the "Canadian tuxedo."
- **Negative Constraint**: Strictly forbid puffy down ski jackets or technical nylon shells over tailored suits/blazers, matching blue denim jackets with identical blue jeans, and bulky hoodies bunched under slim blazers.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `requires_layering: true`, `primary_roles: ["top", "outerwear"]`, `tags: ["layering", "cardigan", "overshirt", "overcoat", "canadian_tuxedo", "winter"]`
- **Example Look Composition**:
  - *Top/Shirt*: Light-blue brushed Oxford button-down shirt (collar points tucked cleanly).
  - *Bottom*: Charcoal wool flannel tailored trousers.
  - *Layer/Outerwear*: Fine-gauge navy merino V-neck sweater under a tailored camel wool Chesterfield overcoat.
  - *Footwear*: Espresso leather Goodyear-welted Chelsea boots.
  - *Accessories*: Dark cashmere scarf and espresso leather gloves.
- **Sources**: [S4], [S13], [S20]

#### Rule 17: `rule_men_style_signature_uniform_investment`
- **Title**: Signature Uniform, Rule of Seven & Smart Investment Allocation
- **Category**: `occasion_dress_code`
- **Priority**: `7`
- **Compact RAG Statement**: Adopt a repeatable signature uniform to cut decision fatigue, keep visible focal elements <=7 points of interest (Rule of Seven), and invest budget in durable shoes, leather jackets, and cashmere—never buying fake-sale items.
- **Detailed Stylist Guidance**: Count points of interest (buttons, pockets, belt buckle, tie, pocket square, watch, lapel pin, pattern accents); staying at or below 7 keeps outfits refined rather than cluttered. Allocate funds where craftsmanship compounds longevity (Goodyear-welted dress shoes, full-grain leather outerwear, genuine cashmere, tailored suiting) while capping spend on consumables like basic tees, and buy sale items only if you would happily pay full price. Test-wear important date/event outfits beforehand ("break in" rule).
- **Negative Constraint**: Never wear >7 competing focal details simultaneously, never buy discounted ill-fitting items solely for the markdown, and avoid keeping a plastic Bic pen clipped in a suit pocket (use metal-barrelled or hidden).
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "outerwear", "footwear", "accessory"]`, `tags: ["rule_of_seven", "signature_uniform", "investment", "cost_per_wear", "decision_fatigue"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white dress shirt (1).
  - *Bottom*: Navy tailored trousers (2).
  - *Layer/Outerwear*: Charcoal textured blazer (3).
  - *Footwear*: Dark brown Goodyear-welted cap-toe Derbies (4).
  - *Accessories*: Subtle silk pocket square (5), brown belt (6), steel dress watch (7) — exact 7-point visual harmony.
- **Sources**: [S4], [S13], [S19]

---

### Group D: Men's Color, Complexion Contrast & Neckwear Coordination

#### Rule 18: `rule_men_color_first_suit_hierarchy`
- **Title**: First-Suit Navy & Charcoal Priority (Fluorescent Black Warning)
- **Category**: `color_harmony`
- **Priority**: `9`
- **Compact RAG Statement**: Build formal tailoring around Navy Blue first (versatile, warm, authoritative) and Charcoal Grey second (formal, crisp); avoid solid Black suits for daytime office or fluorescent lighting unless for funerals or Black Tie.
- **Detailed Stylist Guidance**: Navy Blue and Charcoal Grey are the twin pillars of menswear tailoring: Navy flatters virtually all ages and skin tones while doubling easily as smart-casual separates, and Charcoal commands executive gravity in business and formal events. Solid black suits appear overly harsh under fluorescent office lights on light-to-medium complexions (casting greenish/purple shadows) and restrict shoe/shirt pairings, making them best reserved for evening galas (tuxedos) or solemn bereavement.
- **Negative Constraint**: Never recommend a solid black suit as a man's first everyday business/interview suit or pair a black business suit with brown or oxblood shoes.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["business", "formal", "cocktail"]`, `primary_roles: ["outerwear", "bottom"]`, `tags: ["first_suit", "navy_suit", "charcoal_suit", "black_suit", "interview", "office"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white spread-collar cotton dress shirt.
  - *Bottom*: Matched mid-weight solid navy worsted-wool trousers.
  - *Layer/Outerwear*: Matched solid navy 2-button notch-lapel suit jacket.
  - *Footwear*: Black or rich dark brown leather cap-toe Oxfords.
  - *Accessories*: Deep burgundy silk grenadine tie and crisp white linen pocket square.
- **Sources**: [S2], [S15], [S17]

#### Rule 19: `rule_men_color_complexion_contrast`
- **Title**: Personal Complexion Contrast Matching (Flusser Contrast Axiom)
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Match contrast near the face to hair-skin-eye contrast: high-contrast men suit crisp white shirts + dark suits + bold ties; low-contrast men look sharpest in softer tonal shades and textured weaves rather than stark black-white.
- **Detailed Stylist Guidance**: Drawing from Alan Flusser and RMRS color-contrast theory: (1) **High contrast** (fair skin + dark hair, or very dark complexion + bright eyes) looks sharpest echoing stark value differences (dark navy/charcoal suit + crisp white shirt + saturated tie); (2) **Low contrast** (fair skin + blond/red/light-brown hair, or silver-gray/bald) gets overwhelmed by black-and-white extremes and thrives in tonal analogous layers (medium-blue chambray, oatmeal, soft grey, herringbone/hopsack texture); (3) **Medium contrast** bridges with balanced triads without jarring neon extremes.
- **Negative Constraint**: Avoid putting low-contrast blond/silver-haired men into stark jet-black suits with optic-white shirts and loud primary ties without softening mid-tone bridges; avoid washed-out monochrome beige on medium-contrast skin.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["top", "outerwear", "accessory"]`, `tags: ["complexion_contrast", "alan_flusser", "high_contrast", "low_contrast", "color_harmony"]`
- **Example Look Composition**:
  - *Top/Shirt*: *(Low contrast)* Soft sky-blue end-on-end cotton dress shirt.
  - *Bottom*: Medium-grey brushed wool flannel trousers.
  - *Layer/Outerwear*: Soft slate-navy textured hopsack blazer.
  - *Footwear*: Espresso suede loafers or brown leather Derbies.
  - *Accessories*: Muted rust-and-navy wool-silk tie and soft cream pocket square.
- **Sources**: [S2], [S18]

#### Rule 20: `rule_men_color_suit_to_shoe_darkness`
- **Title**: Suit-to-Shoe Darkness Matrix & "No Near-Miss" Rule
- **Category**: `color_harmony`
- **Priority**: `9`
- **Compact RAG Statement**: Footwear must be as dark as or darker than trousers with clear shade separation (no "near-miss" look-alikes): Black suit -> ONLY black shoes; Charcoal -> black or deep burgundy (NO brown); Brown suit -> darker brown/burgundy (NO black).
- **Detailed Stylist Guidance**: Enforce the strict RMRS Suit-to-Shoe Matrix to ground visual gravity at the feet: **Black suits** allow *strictly* black shoes; **Charcoal Grey** pairs with black or deep oxblood/burgundy (*firm NO* on brown, because dark brown looks like an accidental mismatch and tan pulls eyes downward); **Navy Blue** welcomes black (formal), rich brown (business/smart-casual), or oxblood/burgundy (social); **Medium/Light Grey** pairs with black, dark brown, or burgundy; **Brown suits** pair with distinctly darker brown or burgundy (*NO* black shoes). Never wear navy shoes with a navy suit.
- **Negative Constraint**: Strictly forbid brown or burgundy shoes with black suits, brown shoes with charcoal suits, black shoes with brown suits, or "almost-matching" near-miss shades.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal", "cocktail"]`, `primary_roles: ["footwear", "bottom", "outerwear"]`, `tags: ["suit_shoes", "shoe_color", "charcoal", "navy", "oxblood", "no_near_miss"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white cotton poplin dress shirt.
  - *Bottom*: Charcoal grey tailored suit trousers.
  - *Layer/Outerwear*: Matched charcoal grey suit jacket.
  - *Footwear*: Mirror-shined black calfskin Oxfords (or deep oxblood dress shoes—never brown).
  - *Accessories*: Black leather dress belt (matching black shoes) and silver-case dress watch.
- **Sources**: [S5], [S12], [S15]

#### Rule 21: `rule_men_color_tie_pocket_square_socks`
- **Title**: Tie Darkness, Non-Matching Pocket Square & Trouser-Matched OTC Socks
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Keep neckties darker than the dress shirt, choose pocket squares that complement rather than match the tie identically (vary texture/pattern), and match over-the-calf (OTC) dress socks to the trousers—never the shoes.
- **Detailed Stylist Guidance**: Visual cohesion depends on deliberate variation rather than boxed-set uniformity. A tie darker than the shirt frames the face cleanly (e.g., navy or burgundy tie over light-blue or white shirt). Never pair an identically patterned tie-and-pocket-square combo; instead, echo a secondary color from the tie or shirt in a different material (e.g., matte silk knit tie + crisp white linen presidential-fold or printed silk square). Extend the leg line visually by matching OTC dress socks to trousers (or one shade darker), ensuring zero bare calf shows when seated.
- **Negative Constraint**: Strictly forbid pre-packaged identical tie + pocket square sets, white/athletic gym socks with dress trousers, ankle-length socks exposing bare shin under suits, and clip-on neckties.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal", "cocktail"]`, `primary_roles: ["accessory", "top", "bottom"]`, `tags: ["necktie", "pocket_square", "dress_socks", "otc_socks", "coordination"]`
- **Example Look Composition**:
  - *Top/Shirt*: Pale sky-blue herringbone dress shirt.
  - *Bottom*: Medium-grey wool suit trousers.
  - *Layer/Outerwear*: Medium-grey tailored suit jacket.
  - *Footwear*: Dark burgundy leather Oxfords with **charcoal/grey OTC wool dress socks**.
  - *Accessories*: Deep navy matte grenadine tie + white linen pocket square edged in navy (complementing without matching).
- **Sources**: [S2], [S4], [S17]

#### Rule 22: `rule_men_proportion_tie_lapel_pattern_scale`
- **Title**: Tie-to-Lapel Width, Tie Length & Pattern-Scale Separation
- **Category**: `texture_material`
- **Priority**: `8`
- **Compact RAG Statement**: Match necktie blade width to jacket lapel width (~3"–3.5" classic), end the tie tip mid-belt-buckle with a crisp dimple below the knot, and never pair two adjacent garments sharing the exact same pattern scale.
- **Detailed Stylist Guidance**: Maintain proportional "V" symmetry by matching widest tie blade width within ~¼" of the jacket lapel width (typically 3"–3.5" / 7.5–9 cm), and align knot bulk to collar spread (Four-in-Hand for narrow/point collars; Half/Full Windsor for wider spreads—skipping Full Windsor at conservative job interviews). On pattern mixing, follow the formality ladder (Solids > Textured solids > Narrow pinstripes > Small checks > Glen plaid > Loud plaids/dots) and vary motif scale across adjacent pieces (e.g., wide chalk-stripe suit + micro-check shirt + solid/polka-dot tie).
- **Negative Constraint**: Never wear skinny 1.5" ties with wide peak lapels or wide 4" ties with skinny lapels; never let a tie dangle past the belt or float inches above it; never stack identical stripe widths on shirt and tie.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["accessory", "top", "outerwear"]`, `tags: ["tie_width", "lapel_width", "tie_length", "pattern_mixing", "pattern_scale", "dimple"]`
- **Example Look Composition**:
  - *Top/Shirt*: Fine light-blue micro-tattersall dress shirt.
  - *Bottom*: Navy chalk-stripe tailored suit trousers (bold wider pattern).
  - *Layer/Outerwear*: Navy chalk-stripe suit jacket with 3.25" notch lapels.
  - *Footwear*: Black cap-toe Oxfords.
  - *Accessories*: Solid textured burgundy 3.25" wool-silk tie with neat dimple ending cleanly at mid-buckle.
- **Sources**: [S2], [S15], [S18]

---

### Group E: Men's Dress Code Spectrum & Style Psychology

#### Rule 23: `rule_men_dresscode_casual_weekend`
- **Title**: Elevated Casual, Weekend & Date-Night Men's Calibration
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Keep Casual sharp: pair dark unripped jeans, chinos, or earth-tone cords with fitted plain tees, polos, Henleys, or OCBDs and minimalist sneakers, loafers, or boots; reserve gym sweats and flip-flops for fitness or beach.
- **Detailed Stylist Guidance**: Casual dressing is relaxed in formality—not sloppy in condition or fit. For weekend daytime, pair clean dark jeans or tailored chinos with a Henley, plain tee + overshirt, or Breton knit and clean leather sneakers/desert boots. For evening dates ("going stag"), elevate slightly: dark jeans or cords + crisp lightly patterned button-down + casual sport coat/suede jacket + leather boots/loafers + pocket square and fresh grooming. Keep button-down shirts buttoned appropriately (leaving at most top 1–2 buttons open).
- **Negative Constraint**: Prohibit ripped/distressed baggy denim, oversized athletic basketball trainers, foam beach flip-flops off the sand, stained hoodies, deep unbuttoned chests down to the navel, and business suits on casual dates.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["casual", "weekend", "date_night", "henley", "chinos", "dark_jeans"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white and navy striped casual OCBD (top 2 buttons open, cuffs rolled twice).
  - *Bottom*: Slim-tapered dark-indigo non-distressed jeans.
  - *Layer/Outerwear*: Tobacco suede bomber or unconstructed navy blazer.
  - *Footwear*: Brown suede Chelsea boots or chukka boots.
  - *Accessories*: Brown leather strap chronograph watch and matching belt.
- **Sources**: [S4], [S13], [S16], [S20]

#### Rule 24: `rule_men_dresscode_smart_business_casual`
- **Title**: Smart Casual vs. Business Casual Menswear Standards
- **Category**: `occasion_dress_code`
- **Priority**: `9`
- **Compact RAG Statement**: Business Casual anchors offices with collared shirts (button-down/polo), pressed wool slacks or chinos, optional sport coats, and leather loafers/Derbies; Smart Casual bridges social events with dark clean denim or white leather sneakers.
- **Detailed Stylist Guidance**: Differentiate workplace **Business Casual** from social **Smart Casual**: Business Casual swaps the full suit for wool flannels or neat chinos, crisp Oxford/poplin dress shirts (tie optional or worn periodically), knit sweaters/cardigans, blazer/sport coats, and Derbies/bluchers/brogues/loafers—avoiding blue denim, sneakers, hoodies, and corporate logo vests. Smart Casual allows dark clean indigo/black denim and minimalist white leather sneakers paired under a structured navy hopsack blazer or fine knitwear.
- **Negative Constraint**: Never pair French-cuff shirts with casual sport coats, never wear athletic gym sneakers, fleece hoodies, or logo-embroidered corporate fleece vests in Business Casual, and avoid distressed denim.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["business_casual", "smart_casual", "chinos", "sport_coat", "loafers", "office"]`
- **Example Look Composition**:
  - *Top/Shirt*: *(Business Casual)* Pale blue pinpoint Oxford shirt (top button undone).
  - *Bottom*: Medium-grey wool flannel trousers.
  - *Layer/Outerwear*: Navy textured wool blazer (plus fine-gauge camel cardigan in cool weather).
  - *Footwear*: Dark brown suede or calfskin penny loafers / blucher brogues.
  - *Accessories*: Complementary patterned silk pocket square and dark brown belt.
- **Sources**: [S4], [S13], [S17], [S19], [S20]

#### Rule 25: `rule_men_dresscode_business_formal_interview`
- **Title**: Business Formal & Job Interview (+1 Formality Tier) Protocol
- **Category**: `occasion_dress_code`
- **Priority**: `10`
- **Compact RAG Statement**: Business Formal mandates a matched navy/charcoal 2-button notch-lapel worsted suit, white or pale-blue spread/point shirt, conservative silk tie, and black cap-toe Oxfords; dress one tier above the target role for interviews.
- **Detailed Stylist Guidance**: Enforce strict executive authority in law, finance, consulting, and interviews. Choose solid or subtle-pinstripe charcoal/navy worsted wool, white or pale-blue non-button-down dress shirt, simple conservative silk tie (prefer Four-in-Hand or Half-Windsor over bulky Full Windsor at interviews), matching black leather belt (or hidden braces), OTC dark socks, and black box-calf Balmoral Oxfords. Remember the interview axiom: *"If a job is too casual for a tie, it is too casual for a suit"*—either wear suit + tie, or blazer + collared shirt without tie for casual startups.
- **Negative Constraint**: Strictly forbid wearing a suit without a tie to traditional interviews, pairing denim/chinos/loafers/sneakers with Business Formal, wearing novelty ties, or wearing unbuttoned double-breasted jackets.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["business", "formal"]`, `primary_roles: ["outerwear", "top", "bottom", "footwear"]`, `tags: ["business_formal", "interview", "oxfords", "notch_lapel", "executive", "suit_and_tie"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white pocketless cotton poplin point-collar dress shirt.
  - *Bottom*: Matched charcoal worsted-wool flat-front trousers with medium/slight break.
  - *Layer/Outerwear*: Matched charcoal 2-button notch-lapel half-canvassed suit jacket.
  - *Footwear*: Black box-calf cap-toe Balmoral Oxfords with leather soles and charcoal OTC socks.
  - *Accessories*: Conservative navy silk tie, black leather belt, white linen flat-fold pocket square, thin dress watch.
- **Sources**: [S2], [S4], [S5], [S15], [S17], [S19]

#### Rule 26: `rule_men_dresscode_cocktail_black_tie_opt`
- **Title**: Cocktail / Semi-Formal & Black Tie Optional Protocol
- **Category**: `occasion_dress_code`
- **Priority**: `9`
- **Compact RAG Statement**: For Cocktail/Semi-Formal, wear a dark suit (darker after 6 PM) or sharp blazer + tailored trousers with dress shirt, optional tie, and dress shoes; Black Tie Optional mandates a solid dark suit, white shirt, dark tie, and black Oxfords.
- **Detailed Stylist Guidance**: Cocktail attire permits expressive personality within tailored boundaries—textured silk/grenadine ties, refined pocket squares, and sleek suede/calfskin loafers or wholecuts alongside dark suits or blazer + wool trouser separates. When an invitation specifies **Black Tie Optional**, guests not wearing a tuxedo must maintain evening solemnity via an unadorned dark charcoal/navy/black suit, crisp white dress shirt, muted dark tie, and sleek black cap-toe or wholecut Oxfords—never loud casual patterns.
- **Negative Constraint**: Prohibit loud busy checks/plaids at Black Tie Optional events, casual jeans/sneakers/polos at Cocktail receptions, and unbuttoned sloppy shirt plackets.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["cocktail", "formal"]`, `primary_roles: ["outerwear", "top", "bottom", "footwear"]`, `tags: ["cocktail", "semi_formal", "black_tie_optional", "evening", "wedding_guest"]`
- **Example Look Composition**:
  - *Top/Shirt*: *(Black Tie Optional)* Crisp white French-cuff poplin dress shirt.
  - *Bottom*: Matched midnight-navy or charcoal worsted trousers.
  - *Layer/Outerwear*: Matched midnight-navy suit jacket (no loud pattern).
  - *Footwear*: Mirror-shined black wholecut or cap-toe Oxford shoes with OTC black socks.
  - *Accessories*: Charcoal silk satin or grenadine tie, silver cufflinks, white linen pocket square.
- **Sources**: [S2], [S17], [S19]

#### Rule 27: `rule_men_dresscode_black_white_tie`
- **Title**: Men's Black Tie & White Tie Strict Evening Protocol
- **Category**: `occasion_dress_code`
- **Priority**: `10`
- **Compact RAG Statement**: Black Tie: ventless black/midnight-blue peak/shawl dinner jacket, single-braid beltless trousers, white stud shirt, hand-tied black bow tie, cummerbund/waistcoat, patent/mirror shoes + OTC socks. White Tie: tailcoat + white piqué kit.
- **Detailed Stylist Guidance**: Follow strict traditional evening standards per Gentleman's Gazette, Emily Post, and RMRS: in **Black Tie**, satin or grosgrain lapel facings match the single outer-seam trouser braid and hand-tied silk bow tie; wear either a pleated cummerbund OR a low-cut U/V evening waistcoat (never both) to cover the waist; wear black patent pumps or mirror-polished black calfskin Oxfords/wholecuts with black silk OTC socks; omit wristwatches (or restrict strictly to an ultra-thin white-dial black-leather dress watch). In **White Tie**, wear black tailcoat, double-braid trousers, stiff white marcella wing-collar shirt, low-cut white waistcoat, and hand-tied white piqué bow tie.
- **Negative Constraint**: Strictly forbid wearing a belt in Black Tie or White Tie (use braces/side adjusters only), clip-on/pre-tied bow ties, business neckties, center/side jacket vents on dinner jackets, brown shoes, or sports/diver watches.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["black_tie", "white_tie", "formal"]`, `primary_roles: ["outerwear", "top", "bottom", "footwear", "accessory"]`, `tags: ["black_tie", "white_tie", "tuxedo", "tailcoat", "bow_tie", "cummerbund", "opera_pumps"]`
- **Example Look Composition**:
  - *Top/Shirt*: White marcella/pleated French-cuff formal shirt with black onyx studs and cufflinks.
  - *Bottom*: High-waisted beltless black barathea trousers with single silk outseam braid (internal braces).
  - *Layer/Outerwear*: Ventless black barathea tuxedo jacket with silk grosgrain peak lapels.
  - *Footwear*: Black patent leather opera pumps or mirror-shined plain-toe Oxfords with black silk OTC socks.
  - *Accessories*: Hand-tied black silk bow tie, black silk cummerbund, plain white linen pocket square (no wristwatch).
- **Sources**: [S2], [S12], [S17], [S19]

#### Rule 28: `rule_men_psychology_halo_seven_sins`
- **Title**: Style Psychology, Halo Effect & Avoiding the 7 Deadly Style Sins
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Dress one notch above peers (never underdress—you can remove a jacket/tie) to project competence and symmetry; avoid the 7 Deadly Style Sins: bad fit, wrong occasion, clashing patterns/colors, wrong build, cheap bulk, sloppy details.
- **Detailed Stylist Guidance**: Research cited across RMRS indicates observers infer trustworthiness, status, and conscientiousness within seconds via visual symmetry, clean polished footwear, and deliberate tailoring—e.g., deep red ties reinforce perceived argument precision, blue conveys trust, and watch-wearers read as punctual. When unsure of an event's exact threshold, always round upward by one tier (remove tie/jacket on arrival if needed) rather than arriving underdressed.
- **Negative Constraint**: Never underdress for key professional or social milestones, wear scuffed neglected shoes, pair gloomy solid grey dress shirts under dark suits in high-stakes pitches, or choose cheap fast-fashion volume over 5–10 well-made shirts.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["style_psychology", "halo_effect", "seven_deadly_sins", "respect", "authority", "overdress_slightly"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white dress shirt with collar stays and clean ironed placket.
  - *Bottom*: Tailored navy wool suit trousers.
  - *Layer/Outerwear*: Matched navy half-canvassed blazer/suit jacket.
  - *Footwear*: Mirror-buffed dark brown or black leather Oxfords (well-cared shoes anchor conscientiousness).
  - *Accessories*: Deep red repeating-pattern silk tie (authority signal) and classic analog dress watch.
- **Sources**: [S2], [S3], [S11]

---

### Group F: Footwear, Watches, Jewelry, Hats & Accessories

#### Rule 29: `rule_men_footwear_formality_ladder`
- **Title**: Men's 7-Level Footwear Formality Ladder & Denim Pairing Rules
- **Category**: `occasion_dress_code`
- **Priority**: `9`
- **Compact RAG Statement**: Formality ladder: Cap-Toe Oxford -> Wholecut -> Semi-Brogue -> Wingtip (more broguing = less formal) -> Derby/Monk/Chelsea -> Chukka -> Loafer -> Minimalist Sneaker. Never pair Oxfords with jeans or boots/loafers with shorts.
- **Detailed Stylist Guidance**: Shoe construction and perforation dictate formality: closed-lacing **Balmoral Oxfords** belong strictly with tailored suits (or dressy sport-coat trousers); open-lacing **Derbies/Bluchers**, **Double Monks**, sleek **Chelsea boots** (trouser cuff covering boot neck), **Chukkas**, and **Loafers** bridge smart-casual tailoring and dark unripped jeans. Prefer rounded/almond toes over square toes (avoid square toes as a primary dress shoe), choose substantial silhouettes under heavy flannel/tweed, and pair jeans + dress shoes only with a collared shirt (not a T-shirt).
- **Negative Constraint**: Strictly forbid closed-lace Balmoral Oxfords with jeans or chinos, wingtips at funerals, exotic leather on brogues, Chelsea boots or dress loafers with shorts, and square-toed dress shoes as a staple.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal", "cocktail"]`, `primary_roles: ["footwear"]`, `tags: ["oxfords", "derbies", "loafers", "chelsea_boots", "brogues", "double_monk", "shoe_ladder"]`
- **Example Look Composition**:
  - *Top/Shirt*: *(Smart Casual w/ Jeans)* Fitted light-blue OCBD + navy blazer.
  - *Bottom*: Slim dark-indigo clean denim (slight break).
  - *Layer/Outerwear*: Navy wool-hopsack blazer.
  - *Footwear*: Chestnut leather Blucher/Derby brogues or espresso suede Chelsea boots (never Balmoral Oxfords).
  - *Accessories*: Chestnut leather belt matching shoe leather.
- **Sources**: [S5], [S13], [S16], [S17]

#### Rule 30: `rule_men_accessories_belt_leather_metal_sync`
- **Title**: Leather Belt, Watch Strap & Hardware Metal Synchronization
- **Category**: `occasion_dress_code`
- **Priority**: `9`
- **Compact RAG Statement**: With belt loops, match belt leather color, finish, and buckle metal to shoes, watch strap, rings, cufflinks, and tie bar ("metal matches metal"); never wear a belt with braces or on tuxedo/side-adjuster trousers.
- **Detailed Stylist Guidance**: Unifying leather tones and metal temperatures ties an entire outfit together effortlessly. Match black shoes with black smooth leather belts and watch straps, dark brown/oxblood shoes with corresponding brown/burgundy leathers, and silver watch cases with silver buckles/cufflinks (or gold with gold/warm brown tones; blacked-out hardware bridges either). Note casual flexibility: woven canvas/suede belts pair with casual chinos/sneakers, and distressed leather watch straps match denim rather than suits.
- **Negative Constraint**: Strictly forbid mixing brown shoes with a black belt/watch strap (or vice versa), wearing suspenders/braces and a belt simultaneously, and wearing belts on Black/White Tie or side-tab trousers.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal", "cocktail"]`, `primary_roles: ["accessory", "footwear"]`, `tags: ["belt", "leather_matching", "metal_matching", "watch_strap", "braces", "hardware"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white French-cuff dress shirt.
  - *Bottom*: Navy tailored trousers with belt loops.
  - *Layer/Outerwear*: Navy suit jacket.
  - *Footwear*: Dark walnut/brown leather cap-toe Oxfords.
  - *Accessories*: Matching dark walnut leather belt with brushed-gold buckle, gold-case dress watch on walnut leather strap, and matching brushed-gold cufflinks.
- **Sources**: [S4], [S5], [S6], [S7], [S17]

#### Rule 31: `rule_men_accessories_watch_scale_formality`
- **Title**: Men's Watch Wrist-Scale Proportion & Dress-Code Matching
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Scale watch case to wrist (38–45 mm, ~7–9 mm thin to clear cuffs; strap ~50% of case): wear an ultra-thin white-dial black-leather dress watch (or none) for Black Tie, analog leather for Business, and steel/canvas for casual.
- **Detailed Stylist Guidance**: Use the RMRS 6" wrist benchmark: 6" wrist -> 38 mm; 6.5" -> 40 mm; 7" -> 42 mm; 7.5" -> 45 mm. Smooth tonal-stitched leather is formal; contrast-stitched leather and stainless steel bracelets step down to business-casual/smart-casual; nylon/canvas/rubber belong strictly to casual/sport/summer wear. Quality markers include ≥316L solid stainless steel, screwed links, sapphire AR crystal, and signed crown/clasp. Genuine family heirlooms are the sole valid exception to strict strap/metal matching.
- **Negative Constraint**: Never pair digital sport watches, bright neon racers, >46 mm oversized flashy cases, or thick nylon dive straps with tailored Business Formal suits or Black Tie eveningwear; avoid wearing fine leather dress watches in athletic sports.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal", "black_tie"]`, `primary_roles: ["accessory"]`, `tags: ["watch", "wrist_scale", "dress_watch", "strap", "formality"]`
- **Example Look Composition**:
  - *Top/Shirt*: Light-blue barrel-cuff dress shirt (cuff sized cleanly over watch).
  - *Bottom*: Charcoal tailored trousers.
  - *Layer/Outerwear*: Charcoal 2-button business suit.
  - *Footwear*: Black calfskin Oxfords.
  - *Accessories*: 40 mm × 7 mm silver-case analog white-dial dress watch on smooth tonal-stitched black leather strap.
- **Sources**: [S6], [S7]

#### Rule 32: `rule_men_accessories_jewelry_restraint`
- **Title**: Men's Jewelry Restraint, Ring Cap & Tie-Clip Placement
- **Category**: `occasion_dress_code`
- **Priority**: `7`
- **Compact RAG Statement**: Keep jewelry understated: cap rings at 2–3 total (or 1 statement ring alone), balance a left-wrist watch with <=1 slim right-wrist bracelet in business, tuck chains inside collared shirts, and clip tie bars at center placket.
- **Detailed Stylist Guidance**: Match ring bulk to hand size leaving >=1–2 mm skin below the upper knuckle; pinky rings carry statement pieces best, index rings suit classic signets, and a simple wedding band alone is always sufficient. Slide tie bars right-to-left clipping tie + placket >=2" from either end near the center button (avoid forcing thick knit/wool ties into tight clips). Match undertones if choosing precious metals (visible cool veins -> silver/platinum; warm -> gold). Casual/creative contexts permit slightly more wrist layering (up to ~5 slim casual bands).
- **Negative Constraint**: Strictly forbid piercing silk ties with front tie tacks, exposing leather cords/dog tags/chokers with collared business shirts, stacking gaudy oversized rings across multiple fingers, or wearing novelty costume jewelry with tailoring.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["accessory"]`, `tags: ["jewelry", "rings", "bracelet", "tie_clip", "cufflinks", "necklace", "restraint"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp white French-cuff dress shirt + navy silk tie.
  - *Bottom*: Navy worsted suit trousers.
  - *Layer/Outerwear*: Navy suit jacket.
  - *Footwear*: Black leather Oxfords.
  - *Accessories*: Plain gold/platinum wedding band, understated silver bar cufflinks, and slim silver tie bar clipped across the mid-placket (no exposed necklace or chunky bracelets).
- **Sources**: [S7]

#### Rule 33: `rule_men_accessories_hats_sunglasses_bags`
- **Title**: Men's Hat Dress-Code Pairing, Sunglasses Fit & Bag Alignment
- **Category**: `occasion_dress_code`
- **Priority**: `7`
- **Compact RAG Statement**: Pair felt Fedoras, Homburgs, and Porkpies strictly with suits, blazers, or overcoats (never jeans + tees); fit sunglasses to face (Aviators/Wraps suit all; avoid Oversized); pair tailoring with leather briefcases, not nylon backpacks.
- **Detailed Stylist Guidance**: Classic fur- or soft-wool-felt hats demand matching tailoring formality ("Fedora + tee + jeans" creates jarring mismatch); use genuine vented Panama straw hats for hot-weather leisure. Size sunglasses to narrow/medium/wide face geometry (lens 42–52+ mm, bridge 15–22 mm, temple 135–150 mm) in cellulose acetate, metal, or horn, never cleaning lenses with shirt hems or paper towels. Carry structured leather briefcases, folios, or weekenders with suits and overcoats rather than hanging backpack straps over padded jacket shoulders.
- **Negative Constraint**: Strictly forbid wearing classic fedoras with T-shirts, jeans, or plaid barn coats; forbid oversized sunglasses on any face shape, sunglasses indoors/at night, and nylon/athletic backpacks or messenger bags crushing suit shoulders.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal"]`, `primary_roles: ["accessory"]`, `tags: ["hats", "fedora", "panama", "sunglasses", "briefcase", "backpack", "bags"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp light-blue poplin shirt.
  - *Bottom*: Tailored charcoal wool trousers.
  - *Layer/Outerwear*: Charcoal wool Chesterfield overcoat over blazer.
  - *Footwear*: Black leather Derby boots.
  - *Accessories*: Structured espresso/black leather briefcase (no backpack straps), medium tortoise Browline sunglasses outdoors, and charcoal fur-felt Homburg/Fedora handled strictly by the brim.
- **Sources**: [S4], [S8], [S9], [S13]

---

### Group G: Hot-Weather Dressing, Wardrobe Maintenance & Grooming Polish

#### Rule 34: `rule_men_weather_hot_breathable_tailoring`
- **Title**: Hot-Weather Sharp Dressing, Open-Weave Cloths & Global Shorts Etiquette
- **Category**: `weather_thermodynamics`
- **Priority**: `9`
- **Compact RAG Statement**: Above 25°C, choose breathable weaves (linen, 6–9.5 oz fresco wool, seersucker, poplin, <12 oz denim), unlined/half-lined jackets, light reflective hues, and deep V-neck undershirts; wear trousers in conservative global cities.
- **Detailed Stylist Guidance**: Apply RMRS's 4 summer principles (Light Weight, Breathability, Sun Protection, Deliberate Style) using the Breath and Light weave tests. Relax summer shirt/trouser eases slightly (+0.5" torso, wider pant leg openings) while keeping shoulders/waist neat, and use unlined cotton or half-lined linen/tropical-wool jackets—or breathable cotton/linen waistcoats—for hot-weather business ("California suit": navy blazer + khaki chinos). For leisure, pair loafers/driving mocs/espadrilles with hidden no-show socks. Respect regional norms: swap shorts for lightweight linen/poplin/tropical-wool trousers in most European, Asian, African, and South American cities.
- **Negative Constraint**: Strictly forbid 100% polyester/nylon, polyester jacket linings, >16 oz heavy denim, and silk in intense sun/heat; never wear socks or suit jackets with shorts, plain white short-sleeve dress shirts with ties, or visible crew-neck undershirts peeking beneath open collars.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business"]`, `min_temp_c: 25.0`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["hot_weather", "summer", "linen", "fresco_wool", "seersucker", "guayabera", "shorts", "undershirt"]`
- **Example Look Composition**:
  - *Top/Shirt*: White breathable cotton-linen button-down over a moisture-wicking deep V-neck undershirt (invisible at collar).
  - *Bottom*: Sand/khaki 7 oz tropical wool or lightweight chino trousers.
  - *Layer/Outerwear*: Unlined navy hopsack or crisp seersucker 2-button sport coat.
  - *Footwear*: Unlined tan suede penny loafers with hidden no-show cotton socks.
  - *Accessories*: Polarized metal Aviators and vented natural Panama straw hat outdoors.
- **Sources**: [S4], [S13], [S20]

#### Rule 35: `rule_men_maintenance_garment_shoe_care`
- **Title**: Wardrobe Maintenance, Cedar Shoe Trees & Wool/Shirt Care
- **Category**: `texture_material`
- **Priority**: `9`
- **Compact RAG Statement**: Brush shoes after every wear, insert cedar shoe trees, polish weekly, and wipe winter road salt promptly (2:1 water/vinegar); rest wool suits 1–2 days on wide contoured wooden hangers, brush/steam wool, and dry-clean rarely.
- **Detailed Stylist Guidance**: Longevity and crispness depend on disciplined care: rotate leather shoes daily on cedar trees (Goodyear-welted uppers last decades when protected by sacrificial wax/cream polish, conditioning 1–2× per winter). Wear matching suit jacket + trousers together so dyes age evenly, leave >=0.5" closet spacing, and brush wool rather than sending suits to harsh "perc" dry-cleaning after every wear (cleaning thoroughly only before cedar-sealed off-season storage). Press damp cotton shirts in order (collar -> cuffs without flattening French cuffs -> front removing collar stays -> back/yoke -> sleeves) using aluminum-free deodorant to prevent underarm yellowing.
- **Negative Constraint**: Strictly forbid wire hangers under tailored jackets, direct hot-iron contact on wool suits, enzyme stain removers on wool or silk, tumble-drying wool, polishing shoe heels with wax, or wearing damp un-treed shoes two days straight.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["footwear", "outerwear", "top"]`, `tags: ["maintenance", "shoe_trees", "shoe_polish", "road_salt", "hangers", "steaming", "ironing"]`
- **Example Look Composition**:
  - *Top/Shirt*: Freshly damp-ironed white poplin dress shirt (collar stays re-inserted after pressing).
  - *Bottom*: Brushed, steamed charcoal worsted trousers hung on felt trouser bar.
  - *Layer/Outerwear*: Rested charcoal suit jacket returned to broad curved wooden hanger.
  - *Footwear*: Conditioned, wax-buffed black cap-toe Oxfords stored with split-toe cedar shoe trees.
  - *Accessories*: Pressed black leather dress belt hung vertically.
- **Sources**: [S5], [S10]

#### Rule 36: `rule_men_grooming_hair_beard_skin_finish`
- **Title**: Hair, Beard, Shave & Skin Grooming Alignment with Attire
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Match hair and beard neatness to attire: keep corporate hair in the "Safety Zone" (off collar, above ears/brows), maintain clean-shaven or edged 3–5 mm stubble/short beard (neckline above Adam's apple), and use SPF >=15 + subtle scent.
- **Detailed Stylist Guidance**: Jarring grooming-to-outfit contradictions (e.g., unruly hair/massive untamed beard with a conservative suit, or slick pomade with sweatpants) undermine polish. Match beard style to density and face shape (circle beard softens weak/square jaws; anchor suits oblong/square; patchy cheeks favor neat goatee/chin cuts), keep necklines precisely where head meets neck above the Adam's apple, use non-comedogenic oil-free moisturizer + SPF >=15, shave with the grain + cold-water rinse when clean-shaven, and apply signature fragrance sparingly (1–2 sprays at pulse points).
- **Negative Constraint**: Strictly forbid untamed neckbeards, massive wild beards/handlebar mustaches/soul patches in conservative corporate formal wear, comb-overs on thinning hair (cut short or buzz cleanly), body lotion/Vaseline on the face, and overpowering cologne clouds.
- **Activation Criteria & RAG Tags**: `target_gender: "male"`, `dress_codes: ["casual", "smart-casual", "business", "formal", "black_tie"]`, `primary_roles: ["accessory"]`, `tags: ["grooming", "haircut", "beard", "neckline", "skincare", "shaving", "fragrance"]`
- **Example Look Composition**:
  - *Top/Shirt*: Crisp light-blue business shirt framing a clean-edged tapered haircut and freshly edged neckline.
  - *Bottom*: Tailored navy worsted trousers.
  - *Layer/Outerwear*: Matched navy business suit jacket.
  - *Footwear*: Polished dark brown or black cap-toe Oxfords.
  - *Accessories*: Clean hydrated skin (SPF >=15), neat 3–4 mm edged stubble or clean shave, and 1–2 sprays of subtle woody/citrus signature cologne.
- **Sources**: [S3], [S21], [S22], [S23], [S24]

---

## 3. Quick-Reference Lookup Tables

### Table 3.1: Men's Body-Type & Height Styling Matrix

| Body Type / Modifier | Proportion Signature | Primary Styling Goal | Recommended Silhouettes, Cuts & Details | Items / Cuts to Avoid |
| :--- | :--- | :--- | :--- | :--- |
| **Trapezoid (Athletic)** | Broad shoulders tapering smoothly to trim waist | Preserve balance & differentiate subtly | Tailored close-fit trousers, waist-suppressed single-button blazers, 3–3.5" ties, sharp pocket square/watch/shoes | Boxy untailored sacks, oddly skinny/short novelty ties, monotonous bland outfits |
| **Inverted Triangle** | Broad chest/shoulders; narrow waist/hips | Soften top bulk; add lower-body substance | Unstructured unpadded blazers, regular V-neck tees, slim shirts w/ chest ease, straight or athletic-taper pants, checked pants | Heavy shoulder pads, wide peak lapels, scoop necks, skintight "costume" tees, skinny jeans |
| **Rectangle (Slim)** | Shoulders ≈ Waist ≈ Hips; slender frame | Engineer shoulder width & trapezoid taper | Structured-shoulder single-breasted jackets (suppressed back waist), Breton chest stripes, layered knits, cuffs/pleats/flaps | Double-breasted jackets (boxy bulk), narrow jetted pockets, oversized slouchy hoodies |
| **Triangle** | Waist/hips wider than shoulders | Square & brighten shoulders; slim midsection | Structured-shoulder jackets/topcoats, chest-bright/dark-waist tees, fitted waistcoats, dark straight-leg pants, chest pocket squares | Slouchy bomber shoulders, double-breasted cuts, tight polos, roll-necks, bold waist belts, skinny pants |
| **Oval / Stocky** | Fuller midsection; stocky torso | Elongate vertically & smooth torso drape | Natural-waist trousers + suspenders/braces, dark single-breasted jackets with gentle framing V, wider spread collars, substantial shoes | Tight belts under belly, sharp jacket waist pinch, curving torso stripes, ultra-dainty slim-sole shoes |
| **Short (<5'8")** | Shorter leg/torso vertical span | Maintain unbroken vertical continuity | Matched suits, tonal columns, high gorge, peak lapels, hacking pockets, no-break high-rise pants, 1/3:2/3 ratio, 7" shorts | Shorts past knees, chunky thick heels, contrasting horizontal breaks, pooling trouser/tee hems |
| **Tall (>6'3")** | Long limbs & tall vertical line | Introduce intentional horizontal breaks | Belts, flapped jacket pockets, trouser cuffs & full breaks, wider lapels, Pratt-Shelby tie knots, mid-large watches | Very narrow vertical stripes, tiny micro-lapels, overly short sleeves/rises |

### Table 3.2: Men's Dress-Code Spectrum Matrix (Casual -> White Tie)

| Dress Code Tier | Context / Venues | Tailoring / Shirt / Trousers | Fabrics & Finish | Footwear, Socks & Accessories | Strictly Avoid |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Casual** | Weekend, errands, casual dates, outdoor leisure | Fitted plain tees, polos, Henleys, OCBDs, dark unripped jeans, chinos, cords, 5"–7" leisure shorts (US) | Combed cotton, <=1% stretch denim, linen, suede, flannel | Minimalist white leather sneakers, desert/Chelsea boots, loafers, leather sandals; clean casual belt | Ripped/baggy jeans, graphic slogan tees, gym sweats, athletic trainers, foam flip-flops |
| **Smart Casual** | Upscale dinner, gallery, creative office, date night | Unstructured blazer/sport coat + OCBD/polo/fine knit + dark clean denim or tailored chinos/flannels | Hopsack wool, tweed, merino, crisp cotton, suede | Suede/calfskin loafers, Chelsea boots, wingtip Derbies, pristine white leather sneakers; matching belt | Ripped denim, hoodies, logo polos, nylon gym backpacks, French cuffs w/ sport coats |
| **Business Casual** | Modern office, internal meetings, conferences | Collared dress shirt/OCBD (tie optional) + wool slacks/chinos + sport coat/blazer or fine sweater/vest | Worsted flannel, cavalry twill, cotton poplin/Oxford, merino | Leather Derbies/bluchers, brogues, dress loafers, sleek Chelsea boots; matching belt & analog watch | Blue jeans (unless allowed), tees, hoodies, corporate fleece vests, sneakers, French cuffs casually |
| **Business Formal** | Law/finance/consulting, interviews, executive pitches | Matched navy or charcoal 2-button notch-lapel suit + white/pale-blue spread/point shirt + silk tie | High-twist worsted wool, crisp cotton poplin, silk grenadine/twill | Black cap-toe Balmoral Oxfords, OTC trouser-matched socks, matching leather belt, thin dress watch | Suits without ties at interviews, brown shoes w/ charcoal, novelty ties, digital watches, loud patterns |
| **Cocktail / Black Tie Opt.** | Evening receptions, non-BT weddings, formal dinners | Dark suit (or sharp evening blazer + wool trousers for cocktail; solid dark suit + white shirt + dark tie for BTO) | Rich worsted wool, subtle jacquard, crisp poplin, silk | Black/oxblood Oxfords or wholecuts, dark OTC socks, subtle silk pocket square, silver/gold cufflinks | Loud casual plaids at BTO, jeans, sneakers, daytime casual button-down shirts |
| **Black Tie** | Evening galas, black-tie weddings, opera premieres | Ventless black/midnight-blue peak/shawl dinner jacket + single-braid beltless trousers + white stud shirt | Barathea wool, silk satin/grosgrain facings, marcella piqué | Black patent pumps or mirror-shined Oxfords, black silk OTC socks, hand-tied black bow tie, cummerbund OR waistcoat | Belts, clip-on bow ties, long neckties, center/side vents, brown shoes, sports/diver watches |
| **White Tie** | State banquets, royal/diplomatic balls | Black tailcoat + double-braid beltless trousers + stiff white wing-collar piqué shirt + white low-cut waistcoat | Heavy barathea wool, white cotton marcella piqué | Black patent opera pumps, black silk OTC socks, hand-tied white piqué bow tie, white linen pocket square (no watch) | Standard tuxedos, black bow ties, wristwatches, belts, soft turn-down collars |

### Table 3.3: Suit-to-Shoe Color & Formality Matrix

| Suit / Trouser Color | Approved Dress Shoe Colors | Formality / Occasion Notes | Strictly Forbidden Pairings |
| :--- | :--- | :--- | :--- |
| **Black Suit / Tuxedo** | **Black ONLY** (cap-toe Oxford, wholecut, or patent opera pump) | Formal evening, Black/White Tie, funerals | **NO brown**, **NO burgundy/oxblood**, **NO tan** |
| **Charcoal Grey Suit** | **Black** (most formal) or **Deep Oxblood / Burgundy** | Executive business, interviews (black preferred), formal social | **NO brown** (near-miss clash or overly casual tan) |
| **Navy Blue Suit** | **Black** (business formal), **Dark/Mid Brown** (versatile), **Burgundy/Oxblood** (social) | Most versatile anchor suit across day & evening | **NO blue shoes** (low-contrast near-miss) |
| **Medium / Light Grey** | **Black** (with white shirt + tie), **Medium/Dark Brown**, **Burgundy/Oxblood** | Daytime business, spring/summer tailoring, smart casual | Avoid pale near-match grey shoes |
| **Brown / Earth Suit** | **Darker Brown** (clear shade contrast) or **Oxblood / Burgundy** | Daytime casual-to-business tailoring, fall/winter | **NO black shoes**; avoid exact near-miss brown shade |

### Table 3.4: Face-Shape to Collar, Sunglasses & Hat Geometry Matrix

| Face Shape | Recommended Shirt Collars & Tie Knots | Recommended Sunglasses Frames (`[S9]`) | Recommended Hat Crown / Brim | Frames / Collars to Avoid |
| :--- | :--- | :--- | :--- | :--- |
| **Round** | Straight point or tab collars; clean Four-in-Hand / Half-Windsor | **Rectangle, Square, Aviator, Wrap** (adds angular structure) | Angled tapered fedora/trilby crown | Cutaway/spread/club collars; Round, Oval, Wayfarer, Browline, Oversized frames; bowler hats |
| **Square** | Point or tab collars (lengthen face); balanced Full/Half Windsor | **Aviator, Wrap, Wayfarer, Browline, Round, Oval** | Rounded crown/brim (porkpie, bowler) | Severe horizontal flat crowns; Geometric/Oversized frames |
| **Long / Oblong / Thin** | English spread, cutaway, or club collars (add width); Four-in-Hand | **Aviator, Wrap, Wayfarer, Browline, Round, Oval, Geometric** | Shorter flat-crown porkpie (keep crown low) | Narrow sharp point collars; tall narrow pinched peaks; Oversized frames |
| **Inverted Triangle / Heart** | Balanced semi-spread or point collar matching jawline | **Aviator, Wrap** (plus **Round/Geometric** for Inv. Tri; **Rectangle/Geometric** for Heart) | Medium-brim balanced classic fedora | Extreme oversized frames (`All 9 ✘`); overly wide heavy crowns |
| **Oval (Balanced)** | Virtually all classic collars (semi-spread, point, spread) | **All classic frames EXCEPT Oversized** (`Aviator, Wrap, Wayfarer, Browline, Geometric, Rectangle, Square`) | Classic pinched-crown fedora or Panama | **Oversized frames**, extreme caricature proportions |

---

## 4. RAG Adoption Blueprint for DressApp

### 4.1 Canonical `FashionRule` JSON Mapping Template

Each rule in Section 2 maps directly to `FashionRule` (`backend/app/models/fashion_rule.py`) for ingestion into `backend/app/data/fashion_rules_seed.json`, matching the `target_gender:male` tag convention paired symmetrically with `target_gender:female` in `docs/research/womens_dressing_rules_ground_truth.md`:

```json
{
  "id": "rule_men_color_suit_to_shoe_darkness",
  "category": "color_harmony",
  "title": "Suit-to-Shoe Darkness Matrix & \"No Near-Miss\" Rule",
  "rule_statement": "Footwear must be as dark as or darker than trousers with clear shade separation (no \"near-miss\" look-alikes): Black suit -> ONLY black shoes; Charcoal -> black or deep burgundy (NO brown); Brown suit -> darker brown/burgundy (NO black).",
  "negative_constraint": "Strictly forbid brown or burgundy shoes with black suits, brown shoes with charcoal suits, black shoes with brown suits, or almost-matching near-miss shades.",
  "criteria": {
    "dress_codes": ["smart-casual", "business", "formal", "cocktail"],
    "primary_roles": ["footwear", "bottom", "outerwear"],
    "tags": [
      "target_gender:male",
      "suit_shoes",
      "shoe_color",
      "charcoal",
      "navy",
      "oxblood",
      "no_near_miss"
    ]
  },
  "priority": 9,
  "example": "Charcoal grey tailored suit paired with crisp white poplin shirt, silver dress watch, black belt, and mirror-shined black calfskin Oxfords."
}
```

### 4.2 Retrieval Hooks for `backend/app/services/fashion_rules_rag.py`

To integrate `rule_men_*` alongside `rule_women_*` inside `retrieve_fashion_axioms()` while keeping total prompt injection compact (`top_k=4`, `max_chars_per_rule=240`) for on-premises `Qwen2.5-VL-3B-Instruct` or Gemini routing:

1. **Symmetrical Gender Gating (`is_male` / `is_female`)**:
   - Reuse the normalization pattern in `filter_gender_closet_items` (`gen_norm in ("male", "man", "men", "גבר", "גברים")`).
   - Activate `rule_men_*` only when `is_male` is `True` (or `text_corpus` explicitly targets menswear), and keep Priority-10 `rule_cultural_*` and `rule_geopolitical_*` rules evaluated first so sacred/legal constraints always override aesthetic defaults.
2. **User Profile Attribute Routing (`user_profile`)**:
   - `user_profile.get("body_shape")`: map `"trapezoid"` / `"athletic"` -> `rule_men_shape_trapezoid_athletic`; `"inverted_triangle"` -> `rule_men_shape_inverted_triangle_muscular`; `"rectangle"` / `"slim"` -> `rule_men_shape_rectangle_slim`; `"triangle"` / `"pear"` -> `rule_men_shape_triangle_wider_hips`; `"oval"` / `"stocky"` / `"large"` -> `rule_men_shape_oval_stocky`.
   - `user_profile.get("height_tier")` (`"short"` / `"petite"` | `"tall"`): add `rule_men_proportion_short_tall_verticality`.
   - `user_profile.get("face_shape")`: add `rule_men_proportion_face_collar_eyewear_hats` when eyewear, collars, hats, or grooming are discussed.
   - `user_profile.get("contrast_level")`: route `rule_men_color_complexion_contrast` ahead of generic `rule_color_60_30_10` when styling collared shirts, ties, and jackets near the face.
3. **Occasion, Garment & Climate Routing (`text_corpus` & `weather`)**:
   - **Business Formal / Interview (`is_male`)**: route `rule_men_dresscode_business_formal_interview`, `rule_men_color_first_suit_hierarchy`, `rule_men_color_suit_to_shoe_darkness`, and `rule_men_fit_jacket_buttoning_checkpoints`.
   - **Black Tie / White Tie (`is_male`)**: route `rule_men_dresscode_black_white_tie` + `rule_men_accessories_belt_leather_metal_sync` + `rule_men_accessories_watch_scale_formality`.
   - **Smart Casual / Business Casual (`is_male`)**: route `rule_men_dresscode_smart_business_casual`, `rule_men_style_odd_jacket_separates_contrast`, and `rule_men_footwear_formality_ladder` (when `jeans`/`denim`/`shoes`/`blazer` cues appear).
   - **Hot Weather (`eff_temp > 25.0`, `is_male`)**: pair `rule_weather_summer_breathability` with `rule_men_weather_hot_breathable_tailoring`.
   - **Shirt / Fit / Maintenance / Grooming Queries**: route `rule_men_fit_dress_shirt_checklist`, `rule_men_fit_trouser_rise_taper_break`, `rule_men_maintenance_garment_shoe_care`, or `rule_men_grooming_hair_beard_skin_finish`.
4. **Prompt Token Budget Compliance**:
   - Every `Compact RAG Statement` in Section 2 is strictly `<= 240` characters, ensuring zero truncation inside `format_rules_for_prompt(rules, max_chars_per_rule=240)`.

---

## 5. Verified Sources Registry

All 23 local PDFs in `C:\Users\User\Desktop\New folder\DressApp_AI\אפליקציות\AI\All-products\`, all 4 user-provided URLs, and supporting authoritative menswear references were inspected directly via `read_file`, HTTP `curl`, and/or `search_web` grounding on `2026-12-05`.

| Source ID | Author / Organization | Title / Filename | Type / Location | Verification Status & Notes |
| :--- | :--- | :--- | :--- | :--- |
| `[S1]` | Antonio Centeno (*Real Men Real Style*) | `How-To-Dress-For-Your-Body-Type.pdf` (pp. 1–15) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Triangle, Inverted Triangle, Rectangle, Oval, and Trapezoid proportions, silhouettes, and avoidance rules. |
| `[S2]` | Antonio Centeno (*Real Men Real Style*) | `7DeadlyStyleSins-M-5th-Ed.pdf` (pp. 1–38) & `7-Mistakes-Men-Make-Buying-Custom-Clothing.pdf` (pp. 1–18) | Local Reference PDFs (`All-products\`) | **Verified (Read in Full)** — Fit diagnostics, 7 Deadly Style Sins, color wheel & complexion contrast, pattern scale, short/tall/thin proportions, custom/MTM pacing. |
| `[S3]` | Antonio Centeno (*Real Men Real Style*) | `Cheat-Sheet-Command-Respect-With-Style.pdf`, `Cheat-Sheet-Increase-Attraction-With-Style.pdf`, `Cheat-Sheet-Project-Power-Authority-With-Style.pdf`, `Cheat-Sheet-Use-Style-To-10X-Your-Income.pdf` | Local Reference PDFs (`All-products\`) | **Verified (Read in Full)** — Halo effect, symmetry, interchangeable capsule math (14 pieces -> 120 looks), color/watch/shoe authority cues. |
| `[S4]` | Antonio Centeno (*Real Men Real Style*) | `Ultimate-Guide-To-Casual-Mens-Style.pdf` (pp. 1–26) & `How-To-Dress-Sharp-Without-Burning-Up.pdf` (pp. 1–72) | Local Reference PDFs (`All-products\`) | **Verified (Read in Full)** — Casual swaps & date/weekend formulas, Rule of Seven, Breath/Light fabric tests, summer weaves, guayaberas, global shorts etiquette. |
| `[S5]` | Antonio Centeno (*Real Men Real Style*) | `Dress-Shoe-eBook.pdf` (pp. 1–90) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — 4 shoe categories, 7-level shoe formality ladder, jeans+dress-shoes rules, suit-to-shoe color matrix, toe geometry, 10-step spit shine. |
| `[S6]` | Antonio Centeno (*Real Men Real Style*) | `Ultimate-Guide-To-Mens-Watches.pdf` (pp. 1–39) & `Ultimate-Watch-Checklist.pdf` (pp. 1–5) | Local Reference PDFs (`All-products\`) | **Verified (Read in Full)** — Wrist-to-case diameter/thickness ratios, band materials, dress-code matrix, leather/metal sync, heirloom exception, build checklist. |
| `[S7]` | Antonio Centeno (*Real Men Real Style*) | `A-Mans-Guide-To-Wearing-Jewelry.pdf` (pp. 1–76) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Metal matching, skin-vein undertones, 2–3 ring cap, bracelet balance, cufflinks, tie-bar placement, necklace tucking rules. |
| `[S8]` | Antonio Centeno (*Real Men Real Style*) | `Mans-Guide-To-Wearing-Hats.pdf` (pp. 1–17) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Hat formality hierarchy, face/height crown geometry, "Fedora + jeans" anti-pattern, brim handling & storage. |
| `[S9]` | Antonio Centeno (*Real Men Real Style*) | `How-Buy-Sunglasses-eBook.pdf` (pp. 1–39) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — 9-face-shape × 10-frame compatibility matrix (Aviator/Wrap universal; Oversized universal avoid), lens/bridge/temple sizing, care. |
| `[S10]` | Antonio Centeno (*Real Men Real Style*) | `A-Mans-Guide-To-Wardrobe-Maintenance.pdf` (pp. 1–69) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Cedar shoe trees, winter salt wipe, wool dry-clean restraint, contoured hangers, moth storage, stain chemistry, shirt ironing sequence. |
| `[S11]` | Antonio Centeno (*Real Men Real Style*) | `RMRS-Style-Dictionary.pdf` (pp. 1–120) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Buttoning, trouser breaks/pleats, gorge height, oxblood pairings, collar spreads, and dress-code definitions. |
| `[S12]` | Antonio Centeno (*Real Men Real Style*) | `RMRS-Perfect-Shirt-Checklist.pdf` (pp. 1–6) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — 8-point dress shirt fit checklist, Point/Spread/Button-Down face effects, cuffs, pockets, pleats, buttons, collar stays. |
| `[S13]` | Peter Nguyen (*The Essential Man*) | *A Beginner's Guide* & *Style Masterclass* (`mens-style-beginners`, `peters-10-style-rules-2023`, `how-t-shirt-should-fit`, `jean-fit-guide-men`, `shorts-fit-guide-men`, `business-casual-style-guide-men`, `winter-layering-clothes-men`, `mens-capsule-wardrobe-guide`, `best-clothing-color-skin-tone`) | Web Guides (`https://www.theessentialman.com/blog/mens-style-beginners` & `https://www.theessentialman.com/blog/category/Style%20Masterclass`) | **Verified (Direct HTTP 200 Full Text)** — 90% fit rule, `0.5"–1"` Pinch Test, <=1% stretch rule, T-shirt & 5–7" shorts fit, 3:1 neutral capsule, 20-piece template, fake-sale & "more details = more casual" rules. |
| `[S14]` | Jose Zuniga (*Teaching Men's Fashion*) | `@JosecZuniga` YouTube Channel & `teachingmensfashion.com` | YouTube (`https://www.youtube.com/@JosecZuniga`) & Companion Site | **Partially Verified (Channel HTTP 200 + Search Grounded)** — Channel metadata HTTP 200; static curl cannot parse JS-rendered `/videos` feed. Core Fit -> Footwear -> Simplicity order, bicep-hugging tees, no-break trousers, Rule of Thirds, monochrome elongation verified via `teachingmensfashion.com` HTTP 200 + `search_web`. |
| `[S15]` | Antonio Centeno (*Real Men Real Style*) | `@RealMenRealStyle` YouTube Channel & `realmenrealstyle.com` | YouTube (`https://www.youtube.com/@RealMenRealStyle`) & Companion Site | **Partially Verified (Channel HTTP 200 + Full PDFs + Search Grounded)** — Channel metadata HTTP 200; static curl cannot parse JS-rendered `/videos` feed. Suit checkpoints, Style Pyramid, tie/lapel/collar harmony, and suit-to-shoe rules verified via companion site HTTP 200 + `search_web` + `[S1]`–`[S12]`. |
| `[S16]` | *The Essential Man* / *Teaching Men's Fashion* | Slim/Athletic Denim, Minimalist Footwear Rotation & Shorter-Man Fit Guides | Web Guides (`theessentialman.com`, `teachingmensfashion.com`) | **Verified (HTTP 200 + Search Grounded)** — Minimalist white sneaker/Chelsea/loafer trio and 5'7" shorter-man proportion adjustments. |
| `[S17]` | *Gentleman's Gazette* | Classic Men's Dress Codes, Pocket Squares, OTC Socks & Belts | Menswear Authority (`https://www.gentlemansgazette.com/`) | **Verified (Domain HTTP 200 + Search Grounded)** — White Tie, Black Tie, Morning Dress, no-belt formal rules, trouser-matched OTC socks, non-matching pocket squares. |
| `[S18]` | *Permanent Style* (Simon Crompton) & Alan Flusser (*Dressing the Man*) | Complexion Contrast, Odd Jacket/Trousers Separates & Seasonal Cloth Weights | Tailoring Authority (`https://www.permanentstyle.com/`) | **Verified (Domain HTTP 200 + Search Grounded)** — High/medium/low complexion contrast, textured odd-jacket vs. smooth worsted suit rules, lapel proportions, 11oz linen / 13oz+ flannel seasonal weights. |
| `[S19]` | *The Emily Post Institute* | Attire Guide: Casual to White Tie | Etiquette Authority (`https://emilypost.com/advice/attire-guide-dress-codes-from-casual-to-white-tie`) | **Partially Verified (Direct HTTP 403; Verified via Search Grounding)** — Bot block on direct curl; canonical Western men's dress codes & "after 6 PM / dress slightly up" etiquette verified via `search_web` grounded on `emilypost.com`. |
| `[S20]` | *He Spoke Style*, *Primer Magazine*, *Effortless Gent* | Smart-Casual Calibration, Denim Wash Rules & Thin-to-Thick Layering | Menswear Editorial Guides (`hespokestyle.com`, `primermagazine.com`, `effortlessgent.com`) | **Verified (Domains HTTP 200 + Search Grounded)** — Dark clean denim standards, high/low blazer + minimalist sneaker mixes, 3-tier layering hierarchy. |
| `[S21]` | Antonio Centeno (*Real Men Real Style*) | `Hair-Guide-Ebook.pdf` (pp. 1–38) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Corporate "Safety Zone" haircut, hair-to-attire formality matching, complexion/frame hair harmony, tapered neckline, product finishes. |
| `[S22]` | Antonio Centeno (*Real Men Real Style*) | `Ultimate-Beard-Guide-eBook.pdf` (pp. 1–28) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Beard dress-code ceiling, face-shape beard styles (Circle, Anchor, Balbo, Ducktail, 3–5 mm stubble), Adam's-apple neckline rule, beard care. |
| `[S23]` | Antonio Centeno (*Real Men Real Style*) | `Skin-Care-eBook.pdf` (pp. 1–31) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Oil-free non-comedogenic moisturizer, daily SPF >=15, avoiding body lotion/Vaseline/alcohol on face, hydration support. |
| `[S24]` | Antonio Centeno (*Real Men Real Style*) | `Wet-Shave-Like-A-Professional-eBook.pdf` (pp. 1–21) | Local Reference PDF (`All-products\`) | **Verified (Read in Full)** — Single-blade safety razor + brush lather, shaving with the grain, cold-water pore rinse, alcohol-free balm. |
| `[S25]` | Antonio Centeno (*Real Men Real Style*) | `Buying-Rolex-Guide.pdf` (pp. 1–38) | Local Reference PDF (`All-products\`) | **Verified & Marked Out-of-Scope for Outfit RAG** — Read in full; covers Rolex history, dealer buying, counterfeits, and servicing (cited only for <=34 mm vintage sizing & steel sports watch versatility). |
