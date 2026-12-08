# Women's Dressing Rules & Styling Ground-Truth Research

**Document ID**: `docs/research/womens_dressing_rules_ground_truth.md`  
**Date**: `2026-12-05`  
**Target Engine**: `DressApp AI Stylist RAG` (`backend/app/services/fashion_rules_rag.py` & `backend/app/data/fashion_rules_seed.json`)  
**Status**: Research & RAG Ingestion Specification (Research-Only; Seed & Engine Unmodified)  
**Scope**: Authoritative, RAG-ready ground-truth rules for women's dressing across fit & undergarment foundations, body-shape proportion geometry, outfit composition formulas, personal color/undertone/contrast, Western dress-code tiers & fashion etiquette, footwear/accessory scaling, and fabric quality/garment care.

---

## 1. Executive Summary & Overlap / Gap Matrix

DressApp's existing `fashion_rules_seed.json` (99 canonical rules) establishes strong global foundations in color theory (`rule_color_*`), thermodynamics (`rule_weather_*`), cultural/religious modesty (`rule_cultural_*`), geopolitical attire safety (`rule_geopolitical_*`), and predominantly menswear-anchored formal tailoring (`rule_occasion_business_formal`, `rule_tailoring_proportions_collar_button`, `rule_formal_black_tie_waistband`). However, when styling female users, small-to-midsize vision-language models lack explicit, women-specific ground-truth axioms for undergarment foundations, bust/hip/waist tailoring checkpoints, 5-shape + petite/tall optical proportion rules, hemline-to-shoe breakpoints, skin-undertone proximity near the face, and modern women's styling mechanics (Third-Piece, Sandwich/Bookending, Three-Word Method, Wrong Shoe Theory).

This document defines **33 atomic, non-redundant women's styling rules** (`rule_women_*`) engineered to fit cleanly within DressApp's `FashionRule` schema (`backend/app/models/fashion_rule.py`) and the `format_rules_for_prompt(max_chars_per_rule=240)` token budget in `backend/app/services/fashion_rules_rag.py`. Every `Compact RAG Statement` is strictly `<= 240` characters so it is never truncated during prompt injection.

### Overlap & Gap Matrix Against Existing `fashion_rules_seed.json` (99 Rules)

| Existing Seed Rule ID | Existing Scope | Relationship to Women's Ground Truth | Classification | New / Extending `rule_women_*` ID(s) |
| :--- | :--- | :--- | :--- | :--- |
| `rule_color_60_30_10` | Generic 60% neutral / 30% secondary / 10% accent ratio | Women's everyday capsule styling pairs this with the "Rule of Three Colors" (2 neutrals + 1 accent) and "One Bold Item Focus" | **Refinement / Women's Extension** | `rule_women_color_rule_of_three`, `rule_women_style_one_bold_focal` |
| `rule_color_12_season_flow` | Munsell Hue/Value/Chroma 12-season flow | Adds explicit near-face vs. below-waist placement for warm/cool/olive undertones and personal hair-skin-eye contrast levels | **Refinement / Women's Extension** | `rule_women_color_undertone_near_face`, `rule_women_color_personal_contrast` |
| `rule_proportion_rule_of_thirds` | Generic 1/3 : 2/3 silhouette ratio | Expands into women's body-shape curves, petite/tall hemline breakpoints (avoiding widest calf/thigh), and French-tuck micro-adjustments | **Refinement / Women's Extension** | `rule_women_proportion_petite_tall_hemlines`, `rule_women_style_micro_adjustments` |
| `rule_proportion_volume_counterbalance` | Generic loose-top / slim-bottom or vice versa | Specializes into 5 distinct women's body-shape balancing goals (Hourglass, Pear, Inverted Triangle, Apple, Rectangle) + neckline geometry | **Refinement / Women's Extension** | `rule_women_shape_hourglass_waist`, `rule_women_shape_pear_triangle_balance`, `rule_women_shape_inverted_triangle_balance`, `rule_women_shape_apple_vertical_elongation`, `rule_women_shape_rectangle_dimension`, `rule_women_proportion_neckline_shoulder_geometry` |
| `rule_psychology_singular_reveal` | Expose only one anatomical zone at a time | Complemented by undergarment/VPL/sheer control and cocktail/evening neckline-hemline balance | **Refinement / Women's Extension** | `rule_women_fit_undergarment_foundation`, `rule_women_dresscode_cocktail_black_tie_opt` |
| `rule_psychology_enclothed_cognition_formal` | Tailoring for cognitive power & focus | Extends to women's signature uniform mindset, fit-over-logos halo effect, and women's structural fit checkpoints (acromion/bust/rise) | **Refinement / Women's Extension** | `rule_women_style_signature_uniform`, `rule_women_fit_widest_point_tailoring`, `rule_women_fit_structural_checkpoints` |
| `rule_accessories_leather_hardware_sync` | Matching leather & metal tones | Extends to women's handbag/jewelry scale-to-frame, bag structure-to-formality, Coco Chanel subtraction, and "invisible thread" cohesion | **Refinement / Women's Extension** | `rule_women_accessories_scale_and_cohesion`, `rule_women_accessories_structured_bag` |
| `rule_pattern_scale_contrast`, `rule_pattern_geometric_contrast` | Flusser pattern scale & geometric vs. curvilinear mixing | Adds body-zone expansion/streamlining rules for print scale and horizontal vs. vertical placement on women's frames | **Refinement / Women's Extension** | `rule_women_pattern_strategic_placement` |
| `rule_occasion_business_formal` | Menswear-centered dark suit, spread-collar shirt, tie, Oxfords | Major gap for women: adds pantsuits, skirt suits, structured dresses, modest necklines, and closed-toe pumps/loafers across Business Casual & Business Formal | **New Women-Specific Rule** | `rule_women_dresscode_business_tiers` |
| `rule_occasion_smart_casual` | Menswear blazer + tee + chinos + sneakers | Adds women's Casual vs. Smart Casual rules, Third-Piece layering, Sandwich/Bookending, and Wrong Shoe Theory | **Refinement / Women's Extension** | `rule_women_dresscode_casual_smart_casual`, `rule_women_style_third_piece_rule`, `rule_women_style_sandwich_bookending`, `rule_women_style_wrong_shoe_theory` |
| `rule_cultural_western_black_tie`, `rule_cultural_western_white_tie` | Heavy menswear tailcoat/tuxedo specs; 1 sentence for women's gowns | Adds women's Cocktail, Black Tie Optional, Creative Black Tie, Black Tie, White Tie, gloves/jewelry/shawl protocol & social etiquette | **Refinement / Women's Extension** | `rule_women_dresscode_cocktail_black_tie_opt`, `rule_women_dresscode_gala_and_etiquette` |
| `rule_capsule_versatility_density`, `rule_wardrobe_essentials_*` (4 pillars) | Capsule staples & 4-pillar closet audit | Adds Allison Bornstein's Three-Word Method, natural-fiber drape hierarchy, transitional dress/skirt layering, and garment care/grooming | **Refinement / Women's Extension** | `rule_women_style_three_word_method`, `rule_women_fabric_natural_drape_quality`, `rule_women_grooming_garment_condition`, `rule_women_layering_transitional_dresses` |
| *(No existing equivalent)* | Undergarments, fit checkpoints, mobility check, leg-elongating shoes, hem-to-shoe pairing | Completely absent from existing 99 rules | **New Women-Specific Rule** | `rule_women_fit_undergarment_foundation`, `rule_women_fit_mobility_comfort_check`, `rule_women_footwear_hem_pairing`, `rule_women_footwear_leg_elongation` |

> **Composition with `cultural_modesty` Rules**: All 33 `rule_women_*` axioms defer to high-priority `cultural_modesty` and `geopolitical` rules (Priority 10) whenever a user has `modesty_level` set (`conservative`, `orthodox`, `high`, `modest`) or requests a specific religious/regional venue (e.g., synagogue, mosque, Orthodox monastery, temple, Vatican).

---

## 2. Master Ground-Truth Rules Catalog

### Group A: Fit, Tailoring & Undergarment Foundations

#### Rule 1: `rule_women_fit_undergarment_foundation`
- **Title**: Seamless Skin-Tone Undergarment Foundation
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Build every outfit from invisible, supportive undergarments matched to skin undertone rather than white fabric; eliminate visible panty lines, bra strap slippage, and sheer show-through before styling outer layers.
- **Detailed Stylist Guidance**: An outfit's drape depends directly on the foundation beneath it. Recommend properly fitted bras (snug parallel band, full cup containment without spillage or gapping) and seamless laser-cut briefs or shapewear matched to the wearer's skin tone—especially under white, cream, silk, or fine-knit garments where bright white undergarments create harsh contrast. Under sheer or lightweight weaves, pair an opaque slip or camisole rather than exposing bra contours.
- **Negative Constraint**: Never recommend stark white bras under white tops, visible panty lines under fitted skirts/trousers, or ill-fitting bands that cut into the torso and distort outer drape.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["top", "bottom", "dress"]`, `tags: ["undergarments", "vpl", "sheer", "white_shirt", "silk", "bodycon", "foundation"]`
- **Example Look Composition**:
  - *Top/Dress*: Ivory silk crepe button-down blouse over a seamless skin-tone microfiber bra.
  - *Bottom*: Cream high-waisted tailored wool trousers with seamless skin-tone briefs.
  - *Layer/Outerwear*: Camel tailored blazer.
  - *Footwear*: Espresso leather pointed-toe slingback pumps.
  - *Accessories*: Gold hoop earrings and structured tan leather shoulder bag.
- **Sources**: [S1], [S6]

#### Rule 2: `rule_women_fit_widest_point_tailoring`
- **Title**: Fit-Over-Brand & Buy-for-Widest-Point Tailoring
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Prioritize tailored fit over brand logos or tag sizes: buy non-stretch garments to fit the widest anatomical point (bust or hips) cleanly, then tailor the waist, sleeves, or hem to eliminate pulling.
- **Detailed Stylist Guidance**: Well-tailored mid-tier clothing consistently projects higher polish and status than expensive, ill-fitting designer pieces. Because ready-to-wear patterns rarely match individual bust-to-waist-to-hip ratios, advise sizing for the widest non-stretch measurement—bust for blouses/blazers, hips/seat for trousers/skirts—and taking in excess waist fabric or adjusting hems rather than forcing a smaller size.
- **Negative Constraint**: Never prioritize a designer label or lower numeric size over clean drape; avoid recommending unhemmed pooling trousers or tight garments stretched across the hips or bust.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["top", "bottom", "outerwear", "dress"]`, `tags: ["tailoring", "fit", "alterations", "widest_point", "halo_effect", "polish"]`
- **Example Look Composition**:
  - *Top/Dress*: Crisp cotton poplin shirt sized for bust clearance with subtle back darts tailored at the waist.
  - *Bottom*: High-rise wide-leg navy trousers hemmed precisely to the wearer's planned heel height.
  - *Layer/Outerwear*: Navy single-breasted blazer with waist suppression.
  - *Footwear*: Almond-toe black leather ankle boots.
  - *Accessories*: Slim black leather belt with brushed brass buckle.
- **Sources**: [S1], [S2], [S6], [S13]

#### Rule 3: `rule_women_fit_structural_checkpoints`
- **Title**: Women's Shoulder, Bust, Rise & Sleeve Fit Checkpoints
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: Verify five fit checkpoints: tailored shoulder seams sit on the acromion bone, button plackets lie flat without bust gapping, hip fabric shows zero horizontal pull lines, sleeves end at the wrist bone, and trouser rise sits cleanly.
- **Detailed Stylist Guidance**: Use explicit structural diagnostics when auditing closet photos or recommending tailored pieces. Structured blazers and blouses (unless intentionally drop-shoulder) should align their seam at the outer edge of the shoulder bone. Front button plackets must stay closed without diagonal stress wrinkles radiating from the bust; trousers and skirts must drape smoothly over the hip and crotch without horizontal "whiskering" or sagging rise; full-length sleeves should hit the wrist bone (allowing blouse cuffs to peek slightly under blazers).
- **Negative Constraint**: Avoid tops with gaping chest buttons, pinched or drooping structured blazer shoulders, pulling across the upper thigh/hip, or trousers with excess crotch bunching.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["smart-casual", "business", "formal"]`, `primary_roles: ["outerwear", "top", "bottom"]`, `tags: ["fit_check", "shoulder_seam", "bust_gapping", "trouser_rise", "inseam", "sleeve_length"]`
- **Example Look Composition**:
  - *Top/Dress*: Concealed-placket white cotton-silk blouse with wrist-bone cuffs.
  - *Bottom*: Mid-to-high-rise charcoal wool trousers with clean front drape and zero thigh pull lines.
  - *Layer/Outerwear*: Structured charcoal blazer with shoulder seams aligned to the natural acromion edge.
  - *Footwear*: Black calfskin loafers.
  - *Accessories*: Minimalist silver stud earrings and structured leather tote.
- **Sources**: [S2], [S6], [S13]

#### Rule 4: `rule_women_fit_mobility_comfort_check`
- **Title**: Functional Mobility & Seated Comfort Prerequisite
- **Category**: `silhouette_proportion`
- **Priority**: `7`
- **Compact RAG Statement**: Enforce physical comfort and ease of movement as prerequisites for elegance: garments must allow natural sitting, walking, reaching, and breathing without riding up, slipping straps, or pinching.
- **Detailed Stylist Guidance**: Visual poise collapses when the wearer constantly tugs at a riding skirt hem, adjusts slipping straps, or cannot sit comfortably. Pair formal or all-day outfits with adequate fabric ease, breathable linings, and manageable heel heights suited to the venue's terrain and duration. When an outfit relies on delicate straps or deep necklines, pair it with secure tailoring or fashion tape so posture stays relaxed and confident.
- **Negative Constraint**: Do not recommend restrictive bodycon cuts, overly steep stiletto heels for long-standing/walking events, or unstable strapless silhouettes without structural boning or secure support.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["dress", "bottom", "footwear"]`, `tags: ["comfort", "mobility", "poise", "all_day", "travel", "workwear"]`
- **Example Look Composition**:
  - *Top/Dress*: Breathable wool-stretch sheath midi dress with back walking vent and non-slip bodice lining.
  - *Bottom*: *(Integrated dress silhouette)*
  - *Layer/Outerwear*: Soft-shouldered navy knit blazer with stretch ease.
  - *Footwear*: Cushioned 45mm block-heel leather pumps.
  - *Accessories*: Structured crossbody-to-shoulder leather bag.
- **Sources**: [S5], [S6]

---

### Group B: Women's Body Shapes & Visual Proportion Illusion

#### Rule 5: `rule_women_shape_hourglass_waist`
- **Title**: Hourglass Shape: Waist Preservation & Balanced Contours
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Hourglass frames (balanced bust and hips with a narrow waist), preserve natural symmetry by highlighting the waistline with wrap cuts, belted layers, high-rise bottoms, and body-skimming fabrics.
- **Detailed Stylist Guidance**: Because bust and hip widths already match, the Hourglass goal is simply to avoid erasing the waist. Prioritize V-neck, sweetheart, and scoop necklines; wrap dresses; fitted knit tops tucked into high-waisted tailored trousers or pencil/A-line skirts; and fluid fabrics (silk, jersey, soft wool crepe) that follow contours without adding bulk at only one end.
- **Negative Constraint**: Avoid shapeless boxy sacks, dropped-waist shifts, or stiff oversized jackets worn unbuttoned without waist definition that turn an hourglass frame into a rectangle.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["dress", "top", "bottom", "outerwear"]`, `tags: ["hourglass", "body_shape", "waist_definition", "wrap_dress", "high_rise"]`
- **Example Look Composition**:
  - *Top/Dress*: Burgundy silk jersey wrap midi dress cinching cleanly at the natural waist with a V-neckline.
  - *Bottom*: *(Integrated wrap dress)*
  - *Layer/Outerwear*: Tailored camel wool coat with a tie belt.
  - *Footwear*: Nude-to-skin pointed leather pumps.
  - *Accessories*: Delicate gold pendant necklace and medium structured shoulder bag.
- **Sources**: [S4], [S10]

#### Rule 6: `rule_women_shape_pear_triangle_balance`
- **Title**: Pear / Triangle Shape: Upper-Body Focus & Hip Skimming
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Pear/Triangle frames (hips wider than shoulders), draw focus upward using boat/cowl necklines, structured shoulders, and brighter tops, while streamlining hips in darker A-line, straight, or wide-leg bottoms.
- **Detailed Stylist Guidance**: Balance a narrower upper torso against fuller hips and thighs by widening the shoulder line visually—via boat necks, off-the-shoulder cuts, puff/statement sleeves, crisp lapels, or cropped jackets ending above the fullest hip point. Anchor the lower half in matte, darker-toned A-line skirts, fit-and-flare dresses, or mid-to-high-rise straight/bootcut/wide-leg trousers that skim cleanly past the hip without clinging.
- **Negative Constraint**: Avoid bulky cargo pockets, heavy embellishments, horizontal stripes, or ultra-clingy light-colored fabrics across the hips; avoid jacket hems terminating directly across the widest hip line.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["top", "bottom", "outerwear", "dress"]`, `tags: ["pear", "triangle", "body_shape", "a_line", "boat_neck", "shoulder_balance"]`
- **Example Look Composition**:
  - *Top/Dress*: Ivory boat-neck blouse with subtle pleated shoulder detail.
  - *Bottom*: Dark navy high-waisted wide-leg crepe trousers skimming smoothly over the hips.
  - *Layer/Outerwear*: Cropped textured ivory bouclé jacket ending at the high hip.
  - *Footwear*: Navy pointed-toe low-block heels.
  - *Accessories*: Statement pearl-and-gold drop earrings drawing focus near the face.
- **Sources**: [S4], [S10]

#### Rule 7: `rule_women_shape_inverted_triangle_balance`
- **Title**: Inverted Triangle Shape: Shoulder Softening & Lower Volume
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Inverted Triangle frames (shoulders or bust broader than hips), soften the upper line with V-necks, scoop necks, and clean raglan/set-in sleeves, while adding hip volume via pleated, A-line, or wide-leg bottoms.
- **Detailed Stylist Guidance**: Counterbalance broad shoulders and narrow hips by stripping excess bulk from the upper body and adding movement, structure, or lighter tones below the waist. Choose open vertical necklines (V-neck, deep scoop, asymmetrical) and streamlined matte tops, paired with pleated midi skirts, A-line silhouettes, flared/wide-leg trousers, or lighter-colored/patterned bottoms that build symmetry at the hip.
- **Negative Constraint**: Avoid padded shoulders, boat necks, Bardot off-the-shoulder ruffles, puff sleeves, or heavy chest pockets that widen the shoulder line, paired with ultra-skinny dark leggings.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["top", "bottom", "dress"]`, `tags: ["inverted_triangle", "broad_shoulders", "body_shape", "v_neck", "pleated_skirt", "wide_leg"]`
- **Example Look Composition**:
  - *Top/Dress*: Fitted black fine-knit V-neck top with clean set-in sleeves.
  - *Bottom*: Cream box-pleated A-line midi skirt adding fluid volume to the lower half.
  - *Layer/Outerwear*: Unpadded soft-shouldered taupe trench coat.
  - *Footwear*: Tan leather pointed ankle boots or slingbacks.
  - *Accessories*: Slim waist belt and medium structured crossbody bag resting at the hip.
- **Sources**: [S4], [S10]

#### Rule 8: `rule_women_shape_apple_vertical_elongation`
- **Title**: Apple / Round Shape: Vertical Elongation & Midsection Skim
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Apple frames (fuller midsection, slimmer limbs), create unbroken vertical torso lines via V-necks, open structured jackets, and fluid empire or A-line silhouettes that skim the waist while showcasing legs and forearms.
- **Detailed Stylist Guidance**: Guide the eye vertically along the center axis rather than horizontally across the midsection. Recommend fluid fabrics (georgette, silk crepe, soft viscose knits) in empire-waist, wrap-front, or tailored shift dresses, paired with open-front structured blazers or cardigans that frame a vertical inner column. Highlight slender arms and legs with three-quarter sleeves and clean straight-leg trousers or knee-skimming skirts.
- **Negative Constraint**: Avoid stiff clingy fabrics, thick waist-cinching belts cutting across the midriff, cropped boxy tops ending at the stomach, or heavy horizontal stripes across the torso.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["dress", "top", "outerwear", "bottom"]`, `tags: ["apple", "oval", "round", "body_shape", "empire_waist", "vertical_line", "open_blazer"]`
- **Example Look Composition**:
  - *Top/Dress*: Emerald fluid V-neck silk-blend tunic blouse skimming smoothly past the midsection.
  - *Bottom*: Straight-leg dark charcoal ankle trousers highlighting sleek lower legs.
  - *Layer/Outerwear*: Longline open-front charcoal blazer creating twin vertical framing lines.
  - *Footwear*: Pointed-toe black leather kitten-heel pumps.
  - *Accessories*: Elongated pendant necklace echoing the V-neckline.
- **Sources**: [S4], [S10]

#### Rule 9: `rule_women_shape_rectangle_dimension`
- **Title**: Rectangle / Athletic Shape: Waist Illusion & Tactile Dimension
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: For Rectangle frames (uniform bust, waist, and hip widths), create curves and waist definition using belted waists, wrap silhouettes, peplums, cropped jackets, pleated skirts, and textured upper/lower accents.
- **Detailed Stylist Guidance**: Build visual curve contrast by adding architectural volume to both shoulders/bust and hips while pinching the center. Recommend wrap dresses, belted shirt-dresses, belted blazers, ruffled or pocket-detailed blouses, cropped jackets, flared/wide-leg trousers, and pleated or A-line skirts. Mixing tactile textures (e.g., ribbed knit tucked into fluid satin or crisp pleats) also prevents a straight frame from reading flat.
- **Negative Constraint**: Avoid shapeless straight column shifts or boxy oversized tees worn untucked over straight skinny pants with zero waist marking or textural break.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["dress", "top", "bottom", "outerwear"]`, `tags: ["rectangle", "straight", "athletic", "body_shape", "belted", "peplum", "dimension"]`
- **Example Look Composition**:
  - *Top/Dress*: Soft cream ribbed scoop-neck top tucked cleanly into the waistband.
  - *Bottom*: High-waisted terracotta pleated wide-leg trousers.
  - *Layer/Outerwear*: Cropped cognac suede jacket or belted linen blazer.
  - *Footwear*: Cream leather almond-toe loafers.
  - *Accessories*: Cognac leather waist belt with sculptural gold buckle.
- **Sources**: [S4], [S10]

#### Rule 10: `rule_women_proportion_petite_tall_hemlines`
- **Title**: Petite & Tall Vertical Line & Hemline Breakpoint Rule
- **Category**: `silhouette_proportion`
- **Priority**: `9`
- **Compact RAG Statement**: Never terminate a skirt, dress, or cropped pant at the widest part of the thigh or calf. Petite frames (<5'4") maximize height via tonal vertical lines and high waists; tall frames carry long coats, maxi hems, and color-blocking.
- **Detailed Stylist Guidance**: Horizontal hemlines draw the eye sideways to the exact circumference where fabric stops. End skirts and cropped trousers at narrow leg points—just above/below the knee, mid-shin below the calf bulge, or the narrowest ankle bone—never slicing the widest calf muscle or mid-thigh. Petite wearers elongate legs with monochromatic/tonal columns, cropped jackets, and full-length trousers with heels; tall wearers (5'8"+) balance stature effortlessly with sweeping floor-grazing trousers, longline dusters, bold prints, and intentional horizontal color-blocking.
- **Negative Constraint**: Forbid mid-calf capris or boxy midi hems cutting straight across the widest calf bulge on petite frames; avoid overly short sleeves or micro-cropped rises on tall frames that look outgrown.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["bottom", "dress", "outerwear"]`, `tags: ["petite", "tall", "hemline", "calf", "thigh", "vertical_line", "proportions"]`
- **Example Look Composition**:
  - *Top/Dress*: *(Petite)* Tonal ivory silk shell tucked into high-rise ivory trousers.
  - *Bottom*: Full-length high-waisted ivory wide-leg trousers skimming 1 cm above the floor over heels.
  - *Layer/Outerwear*: Cropped ivory blazer ending above the hip bone.
  - *Footwear*: Ivory/nude pointed-toe pumps extending the leg line.
  - *Accessories*: Small structured ivory top-handle bag.
- **Sources**: [S1], [S10], [S11], [S12]

#### Rule 11: `rule_women_proportion_neckline_shoulder_geometry`
- **Title**: Neckline-to-Face, Neck & Shoulder Geometry
- **Category**: `silhouette_proportion`
- **Priority**: `7`
- **Compact RAG Statement**: Match neckline geometry to neck length, bust, and shoulder width: V-necks and open collars elongate short necks and narrow broad shoulders; boat, square, and halter necks widen narrow shoulders; cowls and scoops soften angularity.
- **Detailed Stylist Guidance**: The neckline frames the face and sets upper-body proportions. V-necks, sweetheart cuts, and unbuttoned shirt collars create downward triangles that lengthen shorter necks, lighten fuller busts, and break up broad shoulders. Conversely, horizontal boat necks, wide square necks, and halter cuts broaden narrow shoulders (ideal for Pear frames), while soft cowl and scoop necklines soften sharp jawlines or boxy frames. High crewnecks and turtlenecks suit long necks and smaller-to-medium busts, or benefit from an elongated pendant necklace on fuller busts.
- **Negative Constraint**: Avoid high, tight crewnecks or heavy turtlenecks paired with short necks and very full busts without a vertical necklace or open outer jacket V-line to relieve chest heaviness.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["top", "dress"]`, `tags: ["neckline", "v_neck", "boat_neck", "scoop_neck", "shoulders", "face_framing"]`
- **Example Look Composition**:
  - *Top/Dress*: Soft-draped teal V-neck silk blouse with unbuttoned top collar.
  - *Bottom*: Tailored charcoal straight-leg trousers.
  - *Layer/Outerwear*: Unstructured charcoal blazer worn open.
  - *Footwear*: Black pointed-toe leather flats.
  - *Accessories*: Delicate gold Y-necklace mirroring the V-neck angle.
- **Sources**: [S1], [S10]

---

### Group C: Outfit Composition Formulas & Styling Mechanics

#### Rule 12: `rule_women_style_third_piece_rule`
- **Title**: The Third-Piece Layering & Depth Formula
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: Elevate any two-piece outfit (top + bottom, or standalone dress) by adding an intentional third piece—blazer, cardigan, vest, scarf, or structured belt—to inject architectural framing, visual depth, and completeness.
- **Detailed Stylist Guidance**: Two basic items (e.g., tee and jeans, or blouse and trousers) often read utilitarian or unfinished. Adding a third piece transforms functional clothing into a styled look. In warm climates where heavy outerwear is impractical, substitute a lightweight linen vest, draped shoulder knit, silk neck scarf, statement belt, or structured architectural jewelry as the third piece without overheating.
- **Negative Constraint**: Never ship a smart-casual or business-casual recommendation consisting solely of a plain top and plain bottom with zero third layer, belt, or focal accessory unless deliberately styling minimalist eveningwear.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["outerwear", "top", "accessory"]`, `tags: ["third_piece", "layering", "blazer", "vest", "scarf", "belt", "polish"]`
- **Example Look Composition**:
  - *Top/Dress*: Crisp white heavyweight cotton tee.
  - *Bottom*: Dark-indigo straight-leg jeans.
  - *Layer/Outerwear*: Tailored beige linen blazer (the Third Piece).
  - *Footwear*: Cognac leather loafers.
  - *Accessories*: Tortoiseshell sunglasses and cognac leather belt.
- **Sources**: [S1], [S11], [S12]

#### Rule 13: `rule_women_style_sandwich_bookending`
- **Title**: The Sandwich / Bookending Rule (Color & Visual Weight)
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Balance an outfit by echoing the top/outerwear's color and visual weight in the footwear, sandwiching a contrasting mid-layer (trousers, skirt, or dress) in between so heavy shoes or dark tops feel anchored.
- **Detailed Stylist Guidance**: Repeating a chromatic note and visual heft at the top and bottom frames the center silhouette cleanly. For example, a black knit sweater + blue jeans + black boots, or a cream blazer + charcoal trousers + cream leather sneakers. Weight matching is equally crucial: chunky lug-sole loafers or combat boots at the bottom require substantial volume up top (oversized coat, chunky knit, or scarf) rather than a whisper-thin camisole alone.
- **Negative Constraint**: Avoid pairing heavy dark winter boots with a delicate pastel top and light pants without repeating a dark or weighty element above the waist (bag, belt, or jacket).
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "outerwear", "footwear"]`, `tags: ["sandwich_rule", "bookending", "visual_weight", "color_echo", "balance"]`
- **Example Look Composition**:
  - *Top/Dress*: Cream cashmere crewneck sweater (top bread).
  - *Bottom*: Medium-wash straight-leg denim jeans (filling).
  - *Layer/Outerwear*: Optional beige trench coat.
  - *Footwear*: Cream leather minimalist sneakers or cream ankle boots (bottom bread).
  - *Accessories*: Gold hoop earrings and tan suede shoulder bag.
- **Sources**: [S1], [S11], [S12]

#### Rule 14: `rule_women_style_one_bold_focal`
- **Title**: One Bold Item Focus (Focal Restraint Axiom)
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Anchor each outfit around a single bold focal element (statement color, dramatic texture, bold print, or sculptural jewelry) and support it with quiet, structured neutrals so competing statements never clash.
- **Detailed Stylist Guidance**: When multiple focal signals compete—such as sequins, bright neon, plunging cut, and chandelier earrings simultaneously—the look feels chaotic and costume-like. Designate one hero piece (e.g., an emerald silk skirt, a leopard coat, or red slingback heels) and let every remaining item act as a refined neutral frame.
- **Negative Constraint**: Do not combine two or more high-drama focal items (e.g., sequined top + animal-print pants + bright statement necklace) in a single outfit outside maximalist costume themes.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "cocktail", "formal"]`, `primary_roles: ["top", "bottom", "dress", "accessory"]`, `tags: ["one_bold_item", "focal_point", "restraint", "statement_piece"]`
- **Example Look Composition**:
  - *Top/Dress*: Fitted matte black merino turtleneck.
  - *Bottom*: Cobalt blue satin bias-cut midi skirt (the single bold focal piece).
  - *Layer/Outerwear*: Black tailored wool blazer.
  - *Footwear*: Sleek black suede pointed-toe pumps.
  - *Accessories*: Minimal gold stud earrings and black leather clutch.
- **Sources**: [S1], [S5], [S6]

#### Rule 15: `rule_women_style_three_word_method`
- **Title**: The Three-Word Method (Practical + Aspirational + Emotional)
- **Category**: `occasion_dress_code`
- **Priority**: `7`
- **Compact RAG Statement**: Filter outfit curation through Allison Bornstein's Three-Word Method: 1 Practical word (everyday reality), 1 Aspirational word (style direction), and 1 Emotional word (desired feeling) to preserve intentional personal tension.
- **Detailed Stylist Guidance**: Relying on a single style label (e.g., strictly "classic" or strictly "casual") yields predictable or boring outfits. When personalizing looks from a user's closet or preference profile, combine their Practical base (e.g., *Relaxed* denim/flats), Aspirational edge (e.g., *Tailored* trench/blazer), and Emotional tone (e.g., *Romantic* silk camisole or *Powerful* structured shoulder) so every look feels authentic yet elevated.
- **Negative Constraint**: Avoid flattening a user's entire look into one sterile aesthetic trope (e.g., all-corporate stiffness or all-athleisure) when their closet offers contrasting pieces.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["three_word_method", "allison_bornstein", "personal_style", "contrast", "curation"]`
- **Example Look Composition**:
  - *Top/Dress*: Delicate ivory lace-trim silk camisole (*Emotional: Romantic*).
  - *Bottom*: Relaxed straight-leg vintage-wash jeans (*Practical: Relaxed*).
  - *Layer/Outerwear*: Sharp oversized camel wool blazer (*Aspirational: Polished*).
  - *Footwear*: Clean tan leather loafers.
  - *Accessories*: Vintage gold chain necklace and structured saddle bag.
- **Sources**: [S9]

#### Rule 16: `rule_women_style_wrong_shoe_theory`
- **Title**: High-Low Mixing & Wrong Shoe Theory
- **Category**: `occasion_dress_code`
- **Priority**: `7`
- **Compact RAG Statement**: Inject modern editorial tension via the Wrong Shoe Theory: pair feminine/formal garments with grounded utilitarian shoes (slip dress + sneakers/loafers) or relaxed bottoms with sleek heels, provided shoes are pristine.
- **Detailed Stylist Guidance**: Styling "like with like" (e.g., floral dress + dainty heels, or athleisure + gym trainers) often looks overly expected or dated in casual and smart-casual contexts. Following Allison Bornstein's Wrong Shoe Theory, cross aesthetic boundaries intentionally—such as pairing a silk midi skirt with chunky leather loafers, tailored wool trousers with crisp retro sneakers, or relaxed denim with pointed kitten-heel slingbacks—while keeping footwear impeccably clean.
- **Negative Constraint**: Do not apply Wrong Shoe Theory to strict formal dress codes (Black Tie, White Tie, conservative Business Formal) or use scuffed, muddy, worn-out gym trainers.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual"]`, `primary_roles: ["footwear", "dress", "bottom"]`, `tags: ["wrong_shoe_theory", "high_low", "allison_bornstein", "editorial", "sneakers", "loafers"]`
- **Example Look Composition**:
  - *Top/Dress*: Champagne bias-cut satin slip midi dress.
  - *Bottom*: *(Integrated dress silhouette)*
  - *Layer/Outerwear*: Slightly oversized charcoal wool blazer.
  - *Footwear*: Crisp clean white leather minimalist sneakers or chunky black penny loafers.
  - *Accessories*: Slim black sunglasses and structured leather shoulder bag.
- **Sources**: [S9], [S12]

#### Rule 17: `rule_women_style_micro_adjustments`
- **Title**: Intentional Styling Micro-Adjustments (Tucks, Cuffs & Waist Marking)
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: Apply deliberate micro-styling adjustments—a French tuck or full tuck to mark the waist in 1/3:2/3 ratios, pushed-up sleeves exposing slender wrists, and unfastened blazer cuffs—to turn basic staples into polished looks.
- **Detailed Stylist Guidance**: Identical garments look sloppy when worn passively and refined when styled with micro-adjustments. A **French tuck** (tucking only the front center of a shirt/knit into mid- or high-rise bottoms while letting sides/back drape) reveals the waistband and elongates legs without stiffness. Pushing jacket or button-down sleeves slightly above the wrist exposes the narrowest part of the arm and highlights watches/bracelets.
- **Negative Constraint**: Avoid leaving long boxy button-downs or sweaters completely untucked over mid-rise/wide bottoms (creating a 50:50 stumpiness) or letting overly long cuffs swallow the hands.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "outerwear"]`, `tags: ["french_tuck", "styling_hack", "sleeve_push", "waist_marking", "proportion"]`
- **Example Look Composition**:
  - *Top/Dress*: Relaxed sky-blue Oxford shirt styled with a clean French tuck and rolled cuffs at mid-forearm.
  - *Bottom*: High-waisted cream wide-leg cotton-linen trousers.
  - *Layer/Outerwear*: Navy blazer with sleeves gently pushed to reveal the shirt cuff.
  - *Footwear*: Tan leather woven mules or loafers.
  - *Accessories*: Thin tan leather belt visible at the front tuck and minimalist gold watch.
- **Sources**: [S1], [S14]

#### Rule 18: `rule_women_style_signature_uniform`
- **Title**: Signature Uniform Formula & Confident Outfit Repeating
- **Category**: `occasion_dress_code`
- **Priority**: `7`
- **Compact RAG Statement**: Reduce daily decision fatigue by establishing 2-3 proven silhouette uniform formulas (e.g., fitted knit + wide trousers + blazer) and confidently repeating and remixing core high-quality pieces across different accessories.
- **Detailed Stylist Guidance**: Consistently stylish women rely on "intelligent consistency"—repeating silhouettes that flatter their proportions and lifestyle while rotating textures, colors, shoes, and bags—rather than chasing daily novelty. Encourage closet combinations that remix favorite trousers, blazers, and dresses across work, dinner, and weekend contexts instead of treating outfit repeating as a flaw.
- **Negative Constraint**: Avoid recommending hyper-trendy single-wear outfits or discarding versatile existing wardrobe staples simply because they were styled recently.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "bottom", "outerwear", "dress"]`, `tags: ["signature_look", "uniform", "capsule", "repeat_outfits", "decision_fatigue"]`
- **Example Look Composition**:
  - *Top/Dress*: Fine-gauge black merino crewneck knit.
  - *Bottom*: High-waisted taupe pleated tailored trousers.
  - *Layer/Outerwear*: Structured black or camel wool blazer.
  - *Footwear*: *(Day)* White leather sneakers; *(Evening swap)* Pointed black slingback heels.
  - *Accessories*: Consistent signature gold hoops + structured tote (day) or clutch (evening).
- **Sources**: [S1], [S2], [S3]

---

### Group D: Color, Undertones, Contrast & Pattern Placement

#### Rule 19: `rule_women_color_undertone_near_face`
- **Title**: Skin Undertone Proximity Rule (Warm, Cool & Olive)
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Keep colors that harmonize with the wearer's skin undertone (warm/golden, cool/blue-pink, or olive-neutral) directly near the face (tops, scarves, collars); place non-native undertones below the waist in skirts, pants, or shoes.
- **Detailed Stylist Guidance**: Fabric reflected upward from the collar and neckline alters perceived skin clarity, under-eye shadows, and radiance. Cool undertones thrive in crisp optic white, cobalt, emerald, berry, and cool grey near the face; warm undertones glow in ivory, camel, rust, olive, and warm coral; olive/neutral complexions excel in muted teal, aubergine, soft ivory, and rich earth/jewel hybrids depending on chroma. If a user owns a beloved garment in an unflattering undertone, style it as trousers/skirt or separate it from the face with a flattering collar or scarf.
- **Negative Constraint**: Avoid placing stark yellow-orange hues directly under cool-pink skin or icy optic white/chalky pastels directly under warm golden-autumn skin when flattering alternatives exist in the closet.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["top", "dress", "outerwear"]`, `tags: ["undertone", "warm", "cool", "olive", "color_analysis", "near_face", "byferial"]`
- **Example Look Composition**:
  - *Top/Dress*: *(Warm Autumn)* Warm ivory silk blouse + camel blazer near the jawline.
  - *Bottom*: Cool charcoal tailored trousers (kept away from the face).
  - *Layer/Outerwear*: Camel wool coat.
  - *Footwear*: Espresso suede ankle boots.
  - *Accessories*: Warm brushed-gold hoop earrings.
- **Sources**: [S1], [S15]

#### Rule 20: `rule_women_color_personal_contrast`
- **Title**: Personal Contrast Level Matching (High / Medium / Low)
- **Category**: `color_harmony`
- **Priority**: `7`
- **Compact RAG Statement**: Match the value contrast of garments near the face to the wearer's natural hair-skin-eye contrast: high-contrast features carry stark black-and-white pairings; low-contrast features glow in tonal, blended values.
- **Detailed Stylist Guidance**: Beyond warm/cool hue, value contrast (the brightness gap between hair, skin, and eyes) determines visual harmony. High-contrast individuals (e.g., dark hair + fair skin, or deep skin + bright white accents) carry crisp black-and-white or bold jewel contrasts effortlessly. Medium-contrast individuals suit balanced navy/cream or camel/olive pairings. Low-contrast individuals (e.g., soft blonde/light brown hair with light eyes and soft skin) are overwhelmed by stark jet-black next to optic white and shine in monochromatic or softly blended value gradients.
- **Negative Constraint**: Avoid boxing low-contrast complexions into harsh high-contrast black-and-white stripes or stark black turtlenecks right at the chin without softening layers.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["top", "dress", "outerwear"]`, `tags: ["contrast_level", "high_contrast", "low_contrast", "value", "color_analysis"]`
- **Example Look Composition**:
  - *Top/Dress*: *(Low Contrast)* Soft oatmeal cashmere sweater over a champagne silk cami.
  - *Bottom*: Warm taupe straight-leg wool trousers.
  - *Layer/Outerwear*: Sand-colored double-faced wool coat.
  - *Footwear*: Soft bone/taupe leather loafers.
  - *Accessories*: Brushed champagne-gold necklace and taupe leather bag.
- **Sources**: [S15]

#### Rule 21: `rule_women_color_rule_of_three`
- **Title**: Rule of Three Colors (2 Neutrals + 1 Accent)
- **Category**: `color_harmony`
- **Priority**: `8`
- **Compact RAG Statement**: Cap everyday outfit palettes at up to three colors—ideally two anchor neutrals (navy, black, white, cream, camel, grey, denim) plus one intentional accent color—distributed roughly 60-30-10 for visual calm.
- **Detailed Stylist Guidance**: Too many competing hues create visual noise and undermine perceived polish. Ground 90% of the look in two harmonious neutrals (counting clean indigo denim as a neutral) and reserve the final ~10% for a controlled accent color in a shoe, bag, belt, scarf, or top—or execute an all-neutral tonal look varied by texture.
- **Negative Constraint**: Avoid combining four or more unrelated saturated colors (e.g., red top, green skirt, yellow bag, purple shoes) in daily or business outfits.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear", "accessory"]`, `tags: ["rule_of_three", "two_neutrals", "accent_color", "palette", "capsule"]`
- **Example Look Composition**:
  - *Top/Dress*: Crisp white cotton button-down (Neutral 1).
  - *Bottom*: Camel high-waisted tailored trousers (Neutral 2).
  - *Layer/Outerwear*: Camel wool coat (Neutral 2).
  - *Footwear*: Burgundy leather pointed pumps (10% Accent).
  - *Accessories*: Burgundy structured leather crossbody echoing the shoes.
- **Sources**: [S1], [S6], [S14]

#### Rule 22: `rule_women_pattern_strategic_placement`
- **Title**: Strategic Pattern Scale & Body-Zone Placement
- **Category**: `texture_material`
- **Priority**: `7`
- **Compact RAG Statement**: Use patterns to sculpt attention: place bright or large prints on zones you want to emphasize, keep streamlined solids on zones to minimize, and match print scale to overall body frame (small-medium for petite, bold for tall).
- **Detailed Stylist Guidance**: Print scale and orientation act as optical multipliers. Vertical pinstripes and narrow vertical florals elongate the torso or leg; bold horizontal stripes and high-contrast macro prints visually expand width (useful on the bust/shoulders for Pear frames or hips for Inverted Triangle frames). Scale the motif proportionally: tiny micro-ditsy florals can look lost on very tall/broad frames, while oversized graphic prints can overwhelm petite frames.
- **Negative Constraint**: Avoid bold horizontal stripes across areas the wearer wishes to de-emphasize, and avoid overly bold prints in formal conservative business interviews.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "cocktail"]`, `primary_roles: ["top", "bottom", "dress"]`, `tags: ["pattern_placement", "print_scale", "stripes", "petite", "body_shape"]`
- **Example Look Composition**:
  - *Top/Dress*: *(Pear frame)* Medium-scale navy-and-cream striped boat-neck knit top drawing focus upward.
  - *Bottom*: Solid dark navy A-line midi skirt streamlining the lower half.
  - *Layer/Outerwear*: Solid navy tailored blazer.
  - *Footwear*: Cream leather slingback flats.
  - *Accessories*: Simple gold studs and navy leather tote.
- **Sources**: [S4], [S6], [S10]

---

### Group E: Women's Dress Code Spectrum & Fashion Etiquette

#### Rule 23: `rule_women_dresscode_casual_smart_casual`
- **Title**: Women's Casual vs. Smart Casual Protocols
- **Category**: `occasion_dress_code`
- **Priority**: `9`
- **Compact RAG Statement**: Keep Casual relaxed yet neat (clean unripped denim, cotton tees, sundresses, flats/clean sneakers—never lounge sweatpants); elevate Smart Casual by pairing one casual staple with a tailored blazer, silk/knit top, and loafers or low heels.
- **Detailed Stylist Guidance**: "Come as you are" Casual still requires clean, intact, wrinkle-free garments—no gym-only sweatpants, stained tees, or worn flip-flops in social venues. Smart Casual bridges casual and office wear for dinners, galleries, and creative workplaces: combine dark-wash hole-free denim or chinos with a refined blouse, fine knit, or structured blazer, finished with loafers, sleek ankle boots, ballet flats, or pristine leather sneakers.
- **Negative Constraint**: Prohibit ripped/distressed jeans, athletic tracksuits, novelty slogan tees, and beach flip-flops in Smart Casual settings.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["casual", "smart_casual", "dressy_casual", "denim", "dinner", "brunch"]`
- **Example Look Composition**:
  - *Top/Dress*: Soft cream silk-blend shell top.
  - *Bottom*: Clean dark-indigo straight-leg jeans (zero distressing).
  - *Layer/Outerwear*: Navy unconstructed wool-blend blazer.
  - *Footwear*: Tan leather loafers or pristine white leather low-top sneakers.
  - *Accessories*: Delicate gold chain and structured crossbody bag.
- **Sources**: [S5], [S6], [S8]

#### Rule 24: `rule_women_dresscode_business_tiers`
- **Title**: Women's Business Casual vs. Business Formal Suiting
- **Category**: `occasion_dress_code`
- **Priority**: `10`
- **Compact RAG Statement**: Business Formal demands a matched dark pantsuit, skirt suit, or sheath + blazer with modest neckline and closed-toe leather pumps/loafers; Business Casual allows tailored pants/skirts with blouses or fine knits.
- **Detailed Stylist Guidance**: Replace menswear tie defaults with authoritative women's tailoring. Business Formal demands matched suiting (navy, charcoal, black, or taupe blazer with matching trousers or knee-length skirt), understated blouse/shell, modest neckline (no deep décolleté), and closed-toe leather pumps or flat loafers—never sneakers or open sandals. Business Casual relaxes the matched-suit requirement, allowing tailored chinos/wool pants or midi skirts paired with crisp blouses, fine-gauge sweaters, or cardigans and subtle prints.
- **Negative Constraint**: Strictly forbid denim, crop tops, plunging necklines, mini skirts above mid-thigh, athletic sneakers, or beach sandals in Business Casual and Business Formal environments.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["business", "formal"]`, `primary_roles: ["outerwear", "top", "bottom", "dress", "footwear"]`, `tags: ["business_formal", "business_casual", "interview", "workwear", "pantsuit", "skirt_suit", "office"]`
- **Example Look Composition**:
  - *Top/Dress*: Crisp ivory matte silk crew-neck shell blouse.
  - *Bottom*: Matched navy tailored straight-leg suit trousers (or below-knee pencil skirt).
  - *Layer/Outerwear*: Matched navy single-breasted wool blazer.
  - *Footwear*: Closed-toe black calfskin 45mm block-heel pumps or sleek leather loafers.
  - *Accessories*: Pearl stud earrings and structured black leather work tote.
- **Sources**: [S5], [S6], [S8]

#### Rule 25: `rule_women_dresscode_cocktail_black_tie_opt`
- **Title**: Women's Cocktail / Semi-Formal & Black Tie Optional
- **Category**: `occasion_dress_code`
- **Priority**: `9`
- **Compact RAG Statement**: For Cocktail/Semi-Formal, wear a knee-to-midi dress, refined LBD, or silk/velvet/lace evening trousers + festive blouse with heels/dressy sandals and clutch; Black Tie Optional invites floor-length gowns or ultra-dressy cocktail ensembles.
- **Detailed Stylist Guidance**: Cocktail attire sits between daytime chic and full evening gala. Prioritize elevated festive fabrics (silk, satin, chiffon, lace, fine crepe, velvet) and balanced skin exposure (if hemline is above the knee, keep the neckline modest). For Black Tie Optional or Creative Black Tie, women may choose either a floor-length gown or an elevated dressy cocktail dress/formal tailored evening suit accented with one striking accessory (metallic clutch, artistic heel, or statement jewelry).
- **Negative Constraint**: Prohibit casual cotton jersey T-shirts, denim jackets, chunky day totes, coarse daytime knits, and everyday sneakers at Cocktail or Black Tie Optional events.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["cocktail", "formal"]`, `primary_roles: ["dress", "top", "bottom", "footwear", "accessory"]`, `tags: ["cocktail", "semi_formal", "black_tie_optional", "creative_black_tie", "lbd", "wedding_guest"]`
- **Example Look Composition**:
  - *Top/Dress*: Forest-green silk charmeuse wrap midi dress.
  - *Bottom*: *(Integrated dress silhouette)*
  - *Layer/Outerwear*: Black tailored velvet or crepe evening blazer draped over shoulders.
  - *Footwear*: Delicate metallic champagne strappy kitten-heel sandals.
  - *Accessories*: Sculptural gold drop earrings and compact satin box clutch.
- **Sources**: [S5], [S8]

#### Rule 26: `rule_women_dresscode_gala_and_etiquette`
- **Title**: Women's Black Tie, White Tie & Social/Venue Etiquette
- **Category**: `occasion_dress_code`
- **Priority**: `10`
- **Compact RAG Statement**: Black Tie requires a floor-length evening gown; White Tie mandates a formal ball gown with fine jewelry and optional opera gloves. Respect host and venue etiquette, and err toward slightly dressier when unsure.
- **Detailed Stylist Guidance**: Under Emily Post and FRANK WALDER formal protocols, Black Tie favors floor-length gowns in black, midnight navy, emerald, burgundy, or jewel tones—paired with a stole, bolero, or evening wrap if shoulders must be covered during a religious ceremony. White Tie is the pinnacle (state dinners, royal/diplomatic balls): short dresses and jumpsuits are excluded in favor of formal floor-length gowns, sleek updos, finest jewelry, and optional white opera gloves with strapless/short-sleeve gowns. Always honor wedding color norms (no white/ivory bridal competition at Western weddings) and cover shoulders/knees inside sanctuaries.
- **Negative Constraint**: Strictly forbid short cocktail minis, casual jumpsuits, denim, neon clubwear, loud casual prints, or wearing white/ivory to someone else's Western wedding unless explicitly requested.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["formal", "black_tie", "white_tie"]`, `primary_roles: ["dress", "outerwear", "footwear", "accessory"]`, `tags: ["black_tie", "white_tie", "gala", "etiquette", "ball_gown", "evening_wear", "wedding"]`
- **Example Look Composition**:
  - *Top/Dress*: Floor-length midnight-navy silk crepe column gown with subtle architectural drape.
  - *Bottom*: *(Integrated gown)*
  - *Layer/Outerwear*: Silk-cashmere evening stole for ceremony shoulder coverage.
  - *Footwear*: Satin or fine leather evening pumps matching the gown tone.
  - *Accessories*: One high-impact diamond/pearl statement earring pair and metallic minaudière clutch.
- **Sources**: [S5], [S6], [S8]

---

### Group F: Footwear, Handbags, Jewelry & Accessory Proportions

#### Rule 27: `rule_women_footwear_hem_pairing`
- **Title**: Trouser & Skirt Hem-to-Shoe Pairing Matrix
- **Category**: `silhouette_proportion`
- **Priority**: `8`
- **Compact RAG Statement**: Calibrate hem length to footwear: wide-leg trousers require a slight/no break kissing the shoe top (avoid floor drag or awkward high-water gaps); midi skirts pair seamlessly with sleek knee-high boots or ankle-exposing heels/flats.
- **Detailed Stylist Guidance**: Poor hem-to-shoe geometry breaks an otherwise polished outfit. Wide-leg and flared trousers should extend smoothly over the instep to 1–2 cm above the ground with the intended shoe heel height; cropped/ankle trousers should reveal the narrowest ankle bone cleanly with loafers, slingbacks, or sleek ankle boots that tuck inside or meet the cuff neatly. Midi skirts look sharpest when knee-high boot shafts disappear seamlessly beneath the hem (leaving zero sliver of cold skin) or when paired with open-instep flats/pumps.
- **Negative Constraint**: Never let wide-leg trousers puddle/drag dirty hems under flat shoes, and avoid stiff ankle boots that leave an awkward 2-inch gap beneath a straight midi skirt on shorter frames.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail"]`, `primary_roles: ["bottom", "footwear", "dress"]`, `tags: ["hem_to_shoe", "trouser_break", "midi_skirt", "knee_high_boots", "wide_leg"]`
- **Example Look Composition**:
  - *Top/Dress*: Fine-knit espresso merino turtleneck.
  - *Bottom*: Pleated camel wool midi skirt.
  - *Layer/Outerwear*: Espresso tailored wool coat.
  - *Footwear*: Espresso knee-high leather boots extending cleanly up beneath the midi skirt hem.
  - *Accessories*: Espresso structured leather shoulder bag.
- **Sources**: [S11], [S13], [S16]

#### Rule 28: `rule_women_footwear_leg_elongation`
- **Title**: Leg-Elongating Footwear Geometry
- **Category**: `silhouette_proportion`
- **Priority**: `7`
- **Compact RAG Statement**: Lengthen the leg line with pointed or almond toes, low vamps that expose the top of the foot, and shoes matching either the pant color or the wearer's skin tone; avoid thick contrasting ankle straps when seeking height.
- **Detailed Stylist Guidance**: Footwear geometry acts as a direct vertical extension of the leg. A low-cut vamp reveals extra skin along the instep, while a pointed or sleek almond toe extends the silhouette visually—even in flat slingbacks or kitten heels. Matching shoe color to trousers/tights eliminates horizontal color breaks; with bare legs and dresses, skin-tone matched shoes keep the leg continuous, whereas high-contrast horizontal ankle straps visually bisect and shorten the ankle.
- **Negative Constraint**: Avoid thick, high-contrast black ankle-strap sandals with bare legs and midi skirts on petite frames aiming to maximize perceived leg length.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["footwear", "bottom", "dress"]`, `tags: ["pointed_toe", "low_vamp", "nude_shoes", "leg_elongation", "petite", "illusion_dressing"]`
- **Example Look Composition**:
  - *Top/Dress*: Knee-skimming dusty-rose A-line crepe dress.
  - *Bottom*: *(Integrated dress silhouette)*
  - *Layer/Outerwear*: Soft beige tailored trench coat.
  - *Footwear*: Skin-tone-matched suede pointed-toe low-vamp kitten heels (no ankle strap).
  - *Accessories*: Delicate gold bracelet and small beige top-handle bag.
- **Sources**: [S1], [S11], [S17]

#### Rule 29: `rule_women_accessories_scale_and_cohesion`
- **Title**: Accessory Scale-to-Frame, "Invisible Thread" & Subtraction
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Scale jewelry and bags proportionally to body frame (small-medium for petite, medium-large for tall), unify hardware metals/tones via a subtle "invisible thread," and apply Coco Chanel's subtraction rule—remove one excess accessory.
- **Detailed Stylist Guidance**: Accessories must harmonize with both garment weight and wearer scale. Petite frames are overpowered by cavernous slouchy totes and chunky bibs, while tall/larger frames lose tiny micro-bags or thread-thin chains. Tie accessories together with an "invisible thread" (shared metal temperature—all gold or all silver—or consistent leather finish/shape across belt, bag hardware, and jewelry), and edit out one piece if necklace, earrings, cuff, scarf, and sunglasses all compete at once.
- **Negative Constraint**: Never pair mismatched bright yellow-gold chunky earrings with a bright chrome bag chain and oversized carryall on a petite frame, or stack five competing statement accessories simultaneously.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["accessory"]`, `tags: ["accessory_scale", "invisible_thread", "coco_chanel", "restraint", "jewelry", "hardware"]`
- **Example Look Composition**:
  - *Top/Dress*: Ivory silk wrap blouse.
  - *Bottom*: High-waisted olive tailored trousers.
  - *Layer/Outerwear*: Camel wool coat.
  - *Footwear*: Cognac leather almond-toe boots.
  - *Accessories*: Medium brushed-gold hoop earrings, cognac belt with matching brushed-gold buckle, and medium structured cognac bag (no competing necklace or stacked bangles).
- **Sources**: [S1], [S6], [S16], [S17]

#### Rule 30: `rule_women_accessories_structured_bag`
- **Title**: Handbag Structure & Formality Alignment
- **Category**: `occasion_dress_code`
- **Priority**: `8`
- **Compact RAG Statement**: Match handbag structure and size to the occasion: structured satchels/totes for business, compact clutches or box bags for cocktail/formal, and crossbody/shoulder bags hitting near the hip bone for casual—never dragging below the hip.
- **Detailed Stylist Guidance**: A structured bag with clean architectural edges immediately elevates soft knits, jeans, or relaxed tailoring. Conversely, slouchy canvas totes or bulky backpacks downgrade formal or business-formal looks. Calibrate strap drop so crossbody or shoulder bags rest at or just above the hip bone—bags hanging mid-thigh drag proportions downward—and reserve compact clutches, baguettes, or minaudières for cocktail and black-tie evenings.
- **Negative Constraint**: Never pair an oversized nylon gym backpack, worn canvas tote, or drooping mid-thigh crossbody with tailored business suits or evening cocktail dresses.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["accessory"]`, `tags: ["handbag", "structured_bag", "clutch", "tote", "strap_length", "formality"]`
- **Example Look Composition**:
  - *Top/Dress*: Charcoal fine-knit sweater.
  - *Bottom*: Tailored charcoal wool trousers.
  - *Layer/Outerwear*: Structured camel double-breasted coat.
  - *Footwear*: Black leather ankle boots.
  - *Accessories*: Architectural black box-calf top-handle satchel (for office) swapped to a slim black clutch for dinner.
- **Sources**: [S1], [S5], [S16]

---

### Group G: Fabric Quality, Wardrobe Longevity & Grooming Polish

#### Rule 31: `rule_women_fabric_natural_drape_quality`
- **Title**: Natural Fiber & Drape Quality Hierarchy
- **Category**: `texture_material`
- **Priority**: `8`
- **Compact RAG Statement**: Prioritize high-quality natural and regenerated fibers (silk, merino wool, cashmere, cotton poplin, linen, Tencel) with clean gravity drape and opaque weight over stiff, static-prone cheap synthetics; optimize cost-per-wear.
- **Detailed Stylist Guidance**: Fabric behavior determines whether a silhouette reads effortless or cheap. Natural fibers breathe, drape softly over curves via natural gravity, and hold tailored structure without plastic shine or static cling. When recommending wardrobe additions or evaluating closet staples, favor versatile high-GSM cottons, worsted wool, cashmere, and fluid silk/Tencel blends that endure across seasons and lower cost-per-wear.
- **Negative Constraint**: Avoid thin, unlined, shiny 100% polyester blouses or stiff clingy synthetics for professional, formal, or warm-weather styling when natural-fiber alternatives are present.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["top", "bottom", "dress", "outerwear"]`, `tags: ["natural_fibers", "drape", "silk", "wool", "cashmere", "quality", "longevity"]`
- **Example Look Composition**:
  - *Top/Dress*: Matte 100% mulberry silk crepe de chine blouse.
  - *Bottom*: Lightweight worsted-wool wide-leg trousers with breathable Bemberg lining.
  - *Layer/Outerwear*: Fine-gauge cashmere cardigan draped over shoulders.
  - *Footwear*: Full-grain calfskin loafers.
  - *Accessories*: Full-grain leather belt and tote.
- **Sources**: [S2], [S5], [S11]

#### Rule 32: `rule_women_grooming_garment_condition`
- **Title**: Garment Maintenance, Shoe Care & Grooming Finish
- **Category**: `texture_material`
- **Priority**: `9`
- **Compact RAG Statement**: Enforce pristine finishing: steam delicate silks/knits, iron crisp cotton/wool, de-pill sweaters with a fabric shaver/comb, remove lint from dark coats, maintain clean polished shoes/heel caps, and pair with neat hair and nails.
- **Detailed Stylist Guidance**: Even flawless color and proportion collapse under visible neglect. In garment-care advice and pre-event checklists, advise steaming delicate fabrics (silk, chiffon, satin, viscose) vertically, pressing cotton poplin and wool trouser creases with an iron, shearing sweater pills gently with an electric fabric shaver or cashmere comb (never pulling by hand), brushing lint off dark wool, and keeping leather footwear conditioned with intact heel tips.
- **Negative Constraint**: Never ship heavily wrinkled linen/cotton shirts, pilled knits, scuffed leather toes, exposed worn heel metal, or lint-covered black coats to professional or formal engagements.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["smart-casual", "business", "cocktail", "formal"]`, `primary_roles: ["top", "bottom", "outerwear", "footwear"]`, `tags: ["grooming", "steaming", "pilling", "shoe_care", "lint", "maintenance", "polish"]`
- **Example Look Composition**:
  - *Top/Dress*: Crisp, freshly pressed white 100% cotton poplin shirt.
  - *Bottom*: Steamed, lint-rolled black wool-crepe cigarette trousers.
  - *Layer/Outerwear*: De-pilled black cashmere crew cardigan.
  - *Footwear*: Conditioned, buffed black leather pumps with intact heel caps.
  - *Accessories*: Clean brushed-leather tote and neatly manicured hands.
- **Sources**: [S5], [S6], [S12]

#### Rule 33: `rule_women_layering_transitional_dresses`
- **Title**: Transitional & Cool-Weather Dress & Skirt Layering
- **Category**: `weather_thermodynamics`
- **Priority**: `8`
- **Compact RAG Statement**: Extend dresses and skirts across cool seasons by layering fitted second-skin turtlenecks underneath or tucked fine-gauge knits on top, topped with a trench/wool coat and grounded with opaque tights and knee-high or ankle boots.
- **Detailed Stylist Guidance**: Women's wardrobes lose huge combinatorial density if summer slip dresses and pleated midi skirts sit idle 6 months a year. Layer fitted ribbed turtlenecks or crisp collared shirts underneath sleeveless/slip dresses, or slip a fine-gauge cashmere sweater over a dress (cinched lightly with a thin belt to create a skirt-and-sweater illusion). Anchor cool-weather looks with opaque 60+ denier tights and boots that meet or tuck cleanly under the hemline.
- **Negative Constraint**: Avoid pairing delicate strappy summer slip dresses with bare legs and open sandals below 16°C, or layering bulky chunky knits underneath tight sleeveless armholes that bunch awkwardly.
- **Activation Criteria & RAG Tags**: `target_gender: "female"`, `dress_codes: ["casual", "smart-casual", "business"]`, `min_temp_c: 5.0`, `max_temp_c: 19.0`, `requires_layering: true`, `primary_roles: ["dress", "outerwear", "footwear"]`, `tags: ["transitional_layering", "slip_dress", "midi_skirt", "tights", "boots", "autumn", "spring"]`
- **Example Look Composition**:
  - *Top/Dress*: Champagne satin slip midi dress layered over a fitted black second-skin merino turtleneck.
  - *Bottom*: *(Integrated dress + opaque black tights)*
  - *Layer/Outerwear*: Belted camel wool overcoat or trench coat ending below the dress hem.
  - *Footwear*: Sleek black leather knee-high boots tucking beneath the midi hem.
  - *Accessories*: Structured black leather shoulder bag.
- **Sources**: [S16]

---

## 3. Quick-Reference Lookup Tables

### Table 3.1: Women's Body-Shape & Height Styling Matrix

| Body Shape / Modifier | Proportion Signature | Primary Styling Goal | Recommended Silhouettes & Necklines | Items / Cuts to Avoid |
| :--- | :--- | :--- | :--- | :--- |
| **Hourglass** | Bust ≈ Hips; clearly defined narrow waist | Preserve symmetry & showcase natural waist | Wrap dresses, belted coats, high-rise trousers, pencil/A-line skirts, V/sweetheart/scoop necks, fluid fabrics | Shapeless boxy sacks, dropped-waist shifts, stiff un-cinched oversized layers |
| **Pear / Triangle** | Hips/thighs wider than shoulders/bust | Draw focus upward; skim & streamline hips | Boat/cowl/off-shoulder necks, puff sleeves, cropped hip-skimming blazers, dark A-line skirts, wide/straight pants | Cargo hip pockets, horizontal hip stripes, clingy light-colored bottoms, jackets ending at widest hip |
| **Inverted Triangle** | Shoulders/bust noticeably broader than hips | Soften upper line; add visual volume below | V-necks, deep scoops, raglan/set-in sleeves, pleated/A-line midi skirts, wide-leg/flared trousers, lighter/patterned bottoms | Heavy shoulder pads, boat necks, Bardot shoulder ruffles, ultra-skinny dark bottoms with bulky tops |
| **Apple / Round** | Fuller midsection; slimmer arms & legs | Elongate torso vertically; showcase limbs | V-necks, open structured blazers/cardigans, empire-waist/shift/wrap-front fluid dresses, straight ankle pants, 3/4 sleeves | Clingy stiff knits, tight belts cutting across stomach, boxy crops ending at midriff, horizontal torso stripes |
| **Rectangle / Athletic** | Bust ≈ Waist ≈ Hips; minimal waist indent | Engineer curves & waist definition | Belted shirt-dresses/blazers, wrap cuts, peplums, ruffled/pocket tops, cropped jackets, pleated skirts, texture mixing | Straight un-belted column shifts paired with untucked tees and skinny jeans |
| **Petite (<5'4")** | Shorter vertical line & shorter limb segments | Maintain unbroken vertical continuity | Tonal/monochrome columns, high-waisted bottoms (1/3:2/3), cropped jackets, pointed low-vamp shoes, tailored hems | Hems cutting widest calf/thigh, oversized slouchy totes, heavy contrasting ankle straps, pooling fabric |
| **Tall (5'8"+)** | Long vertical line & long limbs | Carry volume & intentional horizontal breaks | Floor-grazing palazzos, longline dusters/coats, bold horizontal/macro prints, color-blocking, medium-large structured bags | Micro-bags, overly short sleeves/rises that read outgrown |

### Table 3.2: Women's Dress-Code Spectrum Matrix (Casual -> White Tie)

| Dress Code Tier | Context / Venues | Recommended Women's Garments | Fabrics & Finish | Footwear & Bag Pairing | Strictly Avoid |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Casual** | Weekend, casual errands, informal gatherings | Clean unripped jeans, chinos, plain/neat tees, blouses, cardigans, sundresses | Breathable cotton, linen, soft jersey, denim | Loafers, ballet flats, clean casual sneakers, neat sandals; crossbody/tote | Dirty/torn clothes, house-only lounge sweatpants, sloppy beach flip-flops |
| **Smart Casual** | Upscale dinner, brunch, art opening, creative office | Dark unripped jeans or tailored pants + silk/knit top + blazer/third piece, casual midi dress | Matte cotton, silk blends, fine merino, structured wool/linen | Loafers, pristine leather sneakers, slingbacks, ankle boots; structured shoulder/crossbody | Ripped/distressed denim, graphic hoodies, gym trainers |
| **Business Casual** | Standard modern office, internal meetings, conferences | Tailored trousers, chinos, knee/midi skirts, blouses, shells, cardigans, blazers, subtle prints | Wool crepe, cotton poplin, fine knitwear, matte viscose/silk | Closed-toe leather loafers, flats, low block-heel pumps, sleek ankle boots; structured tote | Denim (unless permitted), plunging necklines, mini skirts, athletic shoes |
| **Business Formal** | Finance/law/consulting, interviews, executive client pitches | Matched dark pantsuit or skirt suit (navy, charcoal, black), or structured sheath + matching blazer | Worsted wool, crisp cotton poplin, opaque silk/crepe | Closed-toe calfskin pumps or formal leather loafers; structured leather satchel/tote | Denim, t-shirts, sneakers, open sandals, sheer fabrics, flashy novelty jewelry |
| **Cocktail / Semi-Formal** | Evening receptions, gallery galas, non-black-tie weddings | Knee-to-midi cocktail dress, chic LBD, or silk/velvet evening trousers + dressy blouse | Silk, satin, chiffon, lace, velvet, fine crepe | Strappy heeled sandals, classic pumps, pointed kitten heels; clutch/evening baguette | Denim, T-shirts, sneakers, chunky day totes, coarse daytime knits |
| **Black Tie Optional / Creative** | Formal weddings, museum benefits | Floor-length gown, dressy cocktail dress, or formal tailored silk/velvet pantsuit | Evening silk, satin, velvet, sequins, jacquard | Dressy satin/leather heels or formal flats; metallic/beaded clutch + 1 creative focal accent | Casual day dresses, daytime suiting, athletic footwear |
| **Black Tie** | Charity galas, formal evening weddings, opera premieres | Floor-length evening gown (black, navy, emerald, burgundy, jewel tones) + optional stole/bolero | Fine silk, satin, velvet, chiffon, tasteful lace/embroidery | Festive satin or fine leather heels/delicate sandals; compact clutch, 1 statement jewel | Short casual minis, daytime business suits, neon clubwear, sneakers |
| **White Tie** | State banquets, royal balls, diplomatic galas | Formal floor-length ball gown / architectural evening gown; sleek updo; optional white opera gloves | Finest silk duchesse, satin, tulle, organza, haute couture finishes | Formal satin court pumps/evening heels; minaudière clutch, finest high jewelry | Short cocktail dresses, jumpsuits, wristwatches, casual hair, bare daytime styling |

### Table 3.3: Hemline-to-Shoe Pairing Matrix

| Garment Hemline | Optimal Shoe Geometries | Leg / Proportion Mechanics | Avoid |
| :--- | :--- | :--- | :--- |
| **Full-Length Wide-Leg / Palazzo** | Pointed-toe pumps, almond-toe boots, platform/block heels calibrated to hem | Hem kisses top of shoe (1–2 cm off ground) creating unbroken 2/3 leg column | Floor-dragging pooling hems over flat sandals; tiny dainty heels lost under heavy flares |
| **Cropped / Ankle-Length Trousers** | Low-vamp loafers, pointed flats, slingbacks, sleek sock-fit ankle boots | Exposes narrowest ankle bone for light, intentional finish | Thick mid-calf socks/boots colliding awkwardly with cropped cuff |
| **Mini / Above-Knee Skirt** | Ballet flats, loafers, kitten heels, knee-high boots (cool weather) | Keeps vertical balance; avoids overly extreme heel + micro-hem clash | Towering stilettos + ultra-tight mini in daytime/business settings |
| **Knee-Length Pencil / A-Line** | Pointed low-vamp pumps, slingbacks, skin-tone heels, sleek loafers | Lengthens lower calf cleanly below knee joint | Chunky ankle-strap shoes bisecting shorter calves |
| **Midi Skirt / Dress (Mid-Shin)** | Knee-high boots tucking beneath hem, or open-instep slingbacks/pumps/minimalist sneakers | Zero awkward bare-leg sliver with tall boots; airy instep exposure in warm weather | Heavy calf-high boots stopping mid-gap below the skirt hem |
| **Floor-Length Gown** | Satin or fine leather heels (platform/block/stiletto) fitted to exact gown hem | Keeps hem floating cleanly without tripping or dragging | Casual flip-flops, scuffed daytime shoes, unhemmed skirts pooling underfoot |

---

## 4. RAG Adoption Blueprint for DressApp

### 4.1 Canonical `FashionRule` JSON Mapping Template

Each rule in Section 2 maps directly to `FashionRule` (`backend/app/models/fashion_rule.py`) for ingestion into `backend/app/data/fashion_rules_seed.json`. Note that `RuleActivationCriteria` already supports `dress_codes`, `min_temp_c`, `max_temp_c`, `requires_rain`, `modesty_levels`, `requires_layering`, `tags`, and `primary_roles`:

```json
{
  "id": "rule_women_shape_pear_triangle_balance",
  "category": "silhouette_proportion",
  "title": "Pear / Triangle Shape: Upper-Body Focus & Hip Skimming",
  "rule_statement": "For Pear/Triangle frames (hips wider than shoulders), draw focus upward using boat/cowl necklines, structured shoulders, and brighter tops, while streamlining hips in darker A-line, straight, or wide-leg bottoms.",
  "negative_constraint": "Avoid bulky hip cargo pockets, horizontal hip stripes, clingy light-colored bottoms, or jackets ending across the widest hip point.",
  "criteria": {
    "dress_codes": ["casual", "smart-casual", "business", "cocktail"],
    "primary_roles": ["top", "bottom", "outerwear", "dress"],
    "tags": [
      "target_gender:female",
      "body_shape:pear",
      "pear",
      "triangle",
      "a_line",
      "boat_neck",
      "shoulder_balance"
    ]
  },
  "priority": 8,
  "example": "Ivory boat-neck blouse with cropped bouclé jacket paired with dark navy high-waisted wide-leg crepe trousers and pointed heels."
}
```

### 4.2 Retrieval Hooks for `backend/app/services/fashion_rules_rag.py`

To integrate women's rules into `retrieve_fashion_axioms()` while preserving the `top_k=4` and `max_chars_per_rule=240` latency budget for on-premises `Qwen2.5-VL-3B-Instruct`:

1. **Gender Gating (`is_female`)**:
   - Reuse the existing normalization pattern in `filter_gender_closet_items` (`gen_norm in ("female", "woman", "women", "אישה", "נשים")`).
   - Only activate `rule_women_*` axioms when `is_female` is `True` (or when `text_corpus` explicitly asks for women's styling). Keep `rule_cultural_*` and `rule_geopolitical_*` at Priority 10 above all `rule_women_*` rules so modesty/religious constraints always win first.

2. **User Profile Attribute Routing (`user_profile`)**:
   - `user_profile.get("body_shape")`: map `"hourglass"` -> `rule_women_shape_hourglass_waist`; `"pear"` / `"triangle"` -> `rule_women_shape_pear_triangle_balance`; `"inverted_triangle"` -> `rule_women_shape_inverted_triangle_balance`; `"apple"` / `"round"` / `"oval"` -> `rule_women_shape_apple_vertical_elongation`; `"rectangle"` / `"straight"` / `"athletic"` -> `rule_women_shape_rectangle_dimension`.
   - `user_profile.get("height_tier")` (`"petite"` | `"tall"`): add `rule_women_proportion_petite_tall_hemlines` and `rule_women_footwear_leg_elongation` (for petite).
   - `user_profile.get("undertone")` / `"contrast_level"`: add `rule_women_color_undertone_near_face` and `rule_women_color_personal_contrast` ahead of generic fallback `rule_color_60_30_10`.
   - `user_profile.get("style_words")`: if present, add `rule_women_style_three_word_method`.

3. **Occasion & Keyword Routing (`text_corpus`)**:
   - **Business / Interview (`is_female`)**: route `rule_women_dresscode_business_tiers` + `rule_women_fit_structural_checkpoints` instead of menswear-specific `rule_tailoring_proportions_collar_button`.
   - **Cocktail / Black Tie Optional / Gala (`is_female`)**: route `rule_women_dresscode_cocktail_black_tie_opt` or `rule_women_dresscode_gala_and_etiquette` instead of `rule_formal_black_tie_waistband` (tuxedo cummerbund/waistband).
   - **Smart Casual / Casual (`is_female`)**: route `rule_women_dresscode_casual_smart_casual`, `rule_women_style_third_piece_rule`, and `rule_women_style_sandwich_bookending` (or `rule_women_style_wrong_shoe_theory` when `creative`/`editorial`/`sneaker` cues appear).
   - **Sheer / White / Fitted / Tailoring Queries**: trigger `rule_women_fit_undergarment_foundation` and `rule_women_fit_widest_point_tailoring`.
   - **Transitional Temps (`5.0 <= eff_temp <= 19.0`) + Dress/Skirt in Closet**: trigger `rule_women_layering_transitional_dresses` + `rule_women_footwear_hem_pairing`.

4. **Prompt Token Budget Compliance**:
   - Every `Compact RAG Statement` in Section 2 is authored at `<= 240` characters, guaranteeing zero mid-sentence truncation inside `format_rules_for_prompt(rules, max_chars_per_rule=240)`.

---

## 5. Verified Sources Registry

All 7 user-provided URLs and supporting authoritative primary sources were checked directly via HTTP fetch and/or `search_web` grounding on `2026-12-05`. No unverified or login-walled contents were fabricated.

| Source ID | Author / Organization | Title / Resource | Platform / Type | Direct URL | Verification Status & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `[S1]` | Anna Rova | *Dressing Rules EVERY Woman Should Learn Once and For All* | YouTube Video Masterclass | https://www.youtube.com/watch?v=ohmVzAolBPM | **Verified** — Video title, author, 8 chapter timestamps (`0:59` Undergarment foundation, `2:14` One bold item focus, `3:05` Color selection strategy, `4:45` Accessories / invisible thread, `6:42` Illusion dressing tips, `8:54` Importance of proper fit, `9:52` Creating a signature look, `12:17` Bag selection) & core takeaways verified via YouTube metadata and search grounding. |
| `[S2]` | Anna Rova | *Dressing Rules of 1% Women You Need to Know* | YouTube Video Masterclass | https://www.youtube.com/watch?v=p8efSxhfdig | **Verified** — Video title, author, and core rules verified via YouTube metadata and search grounding: 0.1s halo effect, impeccable tailoring/fit over designer logos, uniform mindset / intelligent consistency, fewer/better natural-fiber pieces & endowment effect, enclothed cognition. |
| `[S3]` | Ayanime Edem (*The Intentional Woman*) | *The 10 Dressing Rules Stylish Women Follow \| You'll Always Look Put-Together!* | YouTube Video | https://www.youtube.com/watch?v=C1Eec_91P40 | **Partially Verified** — Video title, channel, and description timestamp structure (`#Rule 1`–`#Rule 9` + `Share Yours`) verified via YouTube metadata; Rule 1 (*Confidently Repeat Clothes*), Rule 2 (*Be Clear on What You Can Never Wear or Buy*), and overall intentionality/anti-trend capsule framework verified via search. Rules #3–#10 were not individually enumerated in retrieved captions (timedtext endpoint returned empty XML). |
| `[S4]` | Desi Rich (`@iammdesii`) | *How To Dress For Your BODY TYPE (Real Examples That Actually Work!)* | YouTube Video | https://www.youtube.com/watch?v=Fwv--P0lqK0 | **Partially Verified** — Video title, creator, and full 5-shape scope (Hourglass, Pear, Apple, Rectangle, Inverted Triangle) verified via YouTube metadata and search; individual timestamped outfit examples were not retrieved via captions (timedtext endpoint returned empty XML), so specific per-shape garment mechanics were cross-verified with `[S10]`. |
| `[S5]` | FRANK WALDER | *From Casual to Black Tie—Dress Codes Explained Simply* | Brand Style Guide (Web) | https://www.frankwalder.com/de-en/from-casual-to-black-tie | **Verified** — Direct HTTP 200 fetch; captured full women's dress-code taxonomy (Casual, Business Casual, Business Formal, Smart Casual, Cocktail, Black Tie), fabric guidelines (silk, satin, lace, chiffon vs. denim/coarse knits), shoe/bag pairings, and FAQ etiquette. |
| `[S6]` | ByFERIAL Image & Color Institute | *Fashion Etiquette Tips for Dressing Appropriately* | Image Consulting Institute (Web) | https://byferial.com/fashion-etiquette-tips/ | **Verified** — Direct HTTP 200 fetch; captured occasion dress-code matching, tailoring & comfort/mobility fit, personal hygiene & shoe care, color/pattern restraint, accessory balance, cultural/social sensitivity, and avoiding over/underdressing. |
| `[S7]` | Pinterest (`misschiefsuz`) | *72 Dressing Rules for Women ideas* | Pinterest Board | https://au.pinterest.com/misschiefsuz/dressing-rules-for-women/ | **Inaccessible / Login-Walled** — Direct HTTP fetch returned Pinterest login/signup gate displaying only board title metadata (`72 Dressing Rules for Women ideas`, `Misschiefsuz`). No individual pin images or text were accessible or retrieved; zero claims derived from this source. |
| `[S8]` | The Emily Post Institute | *Attire Guide (White Tie, Black Tie, Black Tie Optional, Creative Black Tie, Cocktail/Semi-Formal, Business Formal, Business Casual, Dressy Casual, Casual)* | Etiquette Authority (`emilypost.com`) | https://emilypost.com | **Verified** — Verified via `search_web` grounding against `emilypost.com` attire guides (direct automated HTTP HEAD returned `403 Forbidden` bot-check; rules verified through search grounding summaries). |
| `[S9]` | Allison Bornstein | *Wear It Well* — Three-Word Method & Wrong Shoe Theory | Stylist Framework / Who What Wear | https://www.whowhatwear.com/wrong-shoe-theory | **Verified** — `whowhatwear.com/wrong-shoe-theory` verified via HTTP 200 + `search_web` grounding on Practical/Aspirational/Emotional Three-Word Method and Wrong Shoe Theory editorial contrast. |
| `[S10]` | MasterClass & Body-Shape Styling Guides | *How to Dress for Your Body Type* (Hourglass, Pear, Apple, Rectangle, Inverted Triangle, Petite & Tall) | Editorial Styling Reference | https://www.masterclass.com | **Verified** — Verified via `search_web` grounding on MasterClass and body-proportion guides (direct automated HTTP HEAD returned `403 Forbidden`). |
| `[S11]` | Who What Wear / PureWow / Style Guides | *Third-Piece Rule, Sandwich Rule, Rule of Thirds, Hemline Breakpoints & Pointed/Low-Vamp Footwear* | Editorial Fashion References | https://www.whowhatwear.com | **Verified** — Verified via `search_web` grounding across Who What Wear, PureWow, and The Wardrobe Consultant guides. |
| `[S12]` | Who What Wear / Vogue / Harper's Bazaar Guides | *Steaming vs. Ironing & Fabric Pilling Care + High-Low Styling* | Editorial Fashion & Garment Care | https://www.harpersbazaar.com | **Verified** — Verified via `search_web` grounding covering steaming delicate silks/knits, electric fabric shavers/cashmere combs, and high-low styling. |
| `[S13]` | Artisanal Seam / Looksmart Alterations | *Women's Clothing Fit Guide (Widest Point, Shoulder Seam, Bust Gapping, Pull Lines, Trouser Rise & Inseam)* | Tailoring & Alterations Reference | https://www.artisanalseam.com | **Verified** — Verified via `search_web` grounding for anatomical measurement and alteration diagnostics. |
| `[S14]` | Une Femme / Lookiero / Jolynne Shane | *Rule of Three Colors (2 Neutrals + 1 Accent) & French Tuck Proportion Guide* | Capsule & Styling References | https://www.lookiero.co.uk | **Verified** — Verified via `search_web` grounding. |
| `[S15]` | ByFERIAL Image & Color Institute / Carole Jackson (*Color Me Beautiful*) | *Universal 4x4 (16-Season) Color System & Near-Face Undertone / Contrast Analysis* | Color Analysis Authority | https://byferial.com/4x4-color-system-and-empower-group/ | **Verified** — Direct HTTP 200 confirmed for ByFERIAL 4x4 system + `search_web` grounding for warm/cool/olive undertones and high/medium/low personal contrast levels near the face. |
| `[S16]` | Miolook / TTSLux | *Handbag Scale to Frame (Petite vs. Tall) & Transitional Skirt/Dress Layering* | Proportion & Accessories Reference | https://www.miolook.com | **Verified** — Verified via `search_web` grounding. |
| `[S17]` | Coco Chanel (via Goodreads / Style Compendia) | *"Before you leave the house, look in the mirror and take one thing off."* (Accessory Subtraction) | Canonical Fashion Maxim | https://www.goodreads.com | **Verified** — Verified via `search_web` grounding. |
