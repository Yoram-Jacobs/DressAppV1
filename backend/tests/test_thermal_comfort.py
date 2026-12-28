"""Unit tests for thermal comfort, garment transition, and layering rules."""
from unittest.mock import AsyncMock, MagicMock, patch
import pytest

from app.services.fashion_rules_rag import retrieve_fashion_axioms
from app.services.gemini_stylist import prepare_stylist_prompt
from app.services.stylist_qa_engine import evaluate_and_authorize_outfit, filter_candidate_closet_by_axioms
from app.services.thermal_comfort import (
    assess_thermal_comfort,
    format_thermal_guidance,
    is_heavy_coat_garment,
    is_rainy_weather,
    is_sleeveless_or_short_tee,
    is_warm_or_long_sleeve_top,
    requires_thermal_layering,
)


def test_temperature_bands_and_clo_targets():
    """Verify all 4 temperature bands under neutral conditions."""
    warm = assess_thermal_comfort({"temp_c": 24, "condition": "Partly Cloudy"}, month=7)
    assert warm is not None
    assert warm.band == "warm_shorts"
    assert warm.shorts_allowed is True
    assert warm.heavy_coat_allowed is False
    assert warm.layering_need == "none"
    assert "0.36" in warm.clo_target

    crossover = assess_thermal_comfort({"temp_c": 19, "condition": "Partly Cloudy"}, month=7)
    assert crossover is not None
    assert crossover.band == "crossover"
    assert crossover.shorts_allowed is False
    assert crossover.layering_need == "carryable_light_layer"

    cool = assess_thermal_comfort({"temp_c": 15, "condition": "Partly Cloudy"}, month=7)
    assert cool is not None
    assert cool.band == "cool_layered"
    assert cool.shorts_allowed is False
    assert cool.layering_need == "light_outerwear"
    assert "0.61" in cool.clo_target

    cold = assess_thermal_comfort({"temp_c": 12, "condition": "Partly Cloudy"}, month=7)
    assert cold is not None
    assert cold.band == "cold_full"
    assert cold.shorts_allowed is False
    assert cold.heavy_coat_allowed is True
    assert cold.layering_need == "medium_heavy_coat"


def test_sun_vs_wind_and_shade_shifts_threshold():
    """Direct sun at 18°C makes it feel ~21°C (shorts possible); wind/shade drops 21°C to ~17.5°C."""
    sunny_18 = assess_thermal_comfort({"temp_c": 18, "condition": "Clear", "wind_speed": 1.5}, month=7)
    assert sunny_18 is not None
    assert sunny_18.sun_wind_factor == "sunny_warm"
    assert sunny_18.effective_temp_c == 21.0
    assert sunny_18.shorts_allowed is True

    windy_21 = assess_thermal_comfort({"temp_c": 21, "condition": "Overcast", "wind_speed": 6.0}, month=7)
    assert windy_21 is not None
    assert windy_21.sun_wind_factor == "wind_shade_cool"
    assert windy_21.effective_temp_c <= 18.0
    assert windy_21.shorts_allowed is False


def test_activity_level_lowers_shorts_threshold():
    """Runners/hikers tolerate shorts down to 10-15°C; casual walkers switch to pants."""
    casual_13 = assess_thermal_comfort({"temp_c": 13, "condition": "Partly Cloudy"}, occasion="Coffee walk", month=7)
    assert casual_13 is not None
    assert casual_13.activity_level == "casual"
    assert casual_13.shorts_allowed is False

    runner_13 = assess_thermal_comfort(
        {"temp_c": 13, "condition": "Partly Cloudy"},
        occasion="Morning running",
        user_text="Outfit for a 5k run",
        month=7,
    )
    assert runner_13 is not None
    assert runner_13.activity_level == "high"
    assert runner_13.shorts_allowed is True


def test_seasonal_acclimatization_spring_vs_autumn():
    """Spring tolerates cooler temps in shorts better than Autumn after summer heat."""
    spring_20 = assess_thermal_comfort({"temp_c": 20, "condition": "Partly Cloudy"}, month=4)
    autumn_20 = assess_thermal_comfort({"temp_c": 20, "condition": "Partly Cloudy"}, month=10)
    assert spring_20 is not None and autumn_20 is not None
    assert spring_20.acclimatization == "spring"
    assert autumn_20.acclimatization == "autumn"
    assert spring_20.effective_temp_c > autumn_20.effective_temp_c
    assert spring_20.shorts_allowed is True
    assert autumn_20.shorts_allowed is False


def test_rag_retrieves_full_weather_spectrum():
    """Verify RAG covers cold coats (<=13°C), cool layered (14-17°C), crossover (18-22°C), and warm (>22°C)."""
    cold_ids = [r.id for r in retrieve_fashion_axioms(weather={"temp_c": 11, "condition": "Cloudy"})]
    assert "rule_weather_cold_full_coats" in cold_ids

    cool_ids = [r.id for r in retrieve_fashion_axioms(weather={"temp_c": 16, "condition": "Partly Cloudy"})]
    assert "rule_weather_transitional_layering" in cool_ids

    cross_ids = [r.id for r in retrieve_fashion_axioms(weather={"temp_c": 20, "condition": "Partly Cloudy"})]
    assert "rule_weather_crossover_transition" in cross_ids

    warm_ids = [r.id for r in retrieve_fashion_axioms(weather={"temp_c": 26, "condition": "Sunny"})]
    assert "rule_weather_summer_breathability" in warm_ids


def test_qa_prefilter_enforces_thermal_constraints():
    """Verify candidate pre-filter purges casual shorts in cold weather and heavy coats in warm weather."""
    closet = [
        {"id": "1", "title": "Chino Shorts", "category": "bottom"},
        {"id": "2", "title": "Dark Denim Jeans", "category": "bottom"},
        {"id": "3", "title": "Heavy Down Puffer Coat", "category": "outerwear"},
    ]
    assert is_heavy_coat_garment(closet[2]) is True

    cold_axioms = retrieve_fashion_axioms(weather={"temp_c": 11, "condition": "Cloudy"})
    compliant_cold, purged_cold = filter_candidate_closet_by_axioms(closet, cold_axioms)
    assert {it["id"] for it in compliant_cold} == {"2", "3"}
    assert [it["id"] for it in purged_cold] == ["1"]

    warm_axioms = retrieve_fashion_axioms(weather={"temp_c": 27, "condition": "Sunny"})
    compliant_warm, purged_warm = filter_candidate_closet_by_axioms(closet, warm_axioms)
    assert {it["id"] for it in compliant_warm} == {"1", "2"}
    assert [it["id"] for it in purged_warm] == ["3"]


@pytest.mark.anyio
async def test_stylist_prompt_includes_thermal_guidance():
    """Verify prepare_stylist_prompt injects thermal comfort & layering guidance."""
    sys_msg, _ = await prepare_stylist_prompt(
        session_id="s1",
        user_text="What should I wear today?",
        weather={"temp_c": 19, "condition": "Partly Cloudy"},
        closet_summary=[
            {"id": "t1", "title": "White Tee", "category": "top"},
            {"id": "b1", "title": "Light Jeans", "category": "bottom"},
            {"id": "s1", "title": "Sneakers", "category": "shoes"},
        ],
    )
    assert "THERMAL COMFORT & LAYERING" in sys_msg
    assert "Shorts allowed: NO" in sys_msg
    assert format_thermal_guidance({"temp_c": 19, "condition": "Windy"}) != ""


@pytest.mark.anyio
async def test_rainy_15c_strict_tags_preserves_untagged_outerwear_and_warm_tops():
    """In 15°C rain with tag filtering, untagged outerwear (and warm tops if no outerwear exists) are never wiped."""
    from app.services.stylist_scheduler_brain import get_rotation_prioritized_closet

    closet_with_coat = [
        {"id": "tee1", "title": "חולצת טי קצרת שרוול", "category": "top", "tags": ["עבודה", "קז'ואל"]},
        {"id": "jeans1", "title": "ג'ינס שחור עמיד", "category": "bottom", "tags": ["עבודה", "קז'ואל"]},
        {"id": "boots1", "title": "מגפי עור", "category": "shoes", "tags": ["עבודה"]},
        {"id": "coat1", "title": "מעיל גשם אפור", "category": "outerwear", "tags": ["חורף"]},
    ]
    rainy_15 = {"temp_c": 15, "condition": "Rain", "description": "light rain"}
    assert is_rainy_weather(rainy_15) is True
    needs, _ = requires_thermal_layering(rainy_15, month=12)
    assert needs is True

    mock_db = MagicMock()
    async def iter_with_coat():
        for it in closet_with_coat:
            yield dict(it)
    mock_cursor = MagicMock()
    mock_cursor.__aiter__ = lambda self: iter_with_coat()
    mock_db.closet_items.find.return_value = mock_cursor

    with patch("app.services.stylist_scheduler_brain.get_db", return_value=mock_db), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])):
        prioritized = await get_rotation_prioritized_closet(
            user_id="u_rain",
            limit=20,
            style_dress_for="עבודה, קז'ואל",
            weather=rainy_15,
            filter_tags=["עבודה", "קז'ואל"],
            is_tags_filter=True,
            target_date="2026-12-02",
        )
    assert any(it["id"] == "coat1" for it in prioritized)

    # Also test closet with NO outerwear at all, only untagged sweatshirt/sweater
    closet_no_coat = [
        {"id": "tee1", "title": "Short-Sleeve Grey T-Shirt", "category": "top", "tags": ["עבודה"]},
        {"id": "sweat1", "title": "Navy Fleece Sweatshirt", "category": "top", "tags": ["חורף"]},
        {"id": "jeans1", "title": "Black Jeans", "category": "bottom", "tags": ["עבודה"]},
        {"id": "boots1", "title": "Work Boots", "category": "shoes", "tags": ["עבודה"]},
    ]
    assert is_sleeveless_or_short_tee(closet_no_coat[0]) is True
    assert is_warm_or_long_sleeve_top(closet_no_coat[1]) is True

    async def iter_no_coat():
        for it in closet_no_coat:
            yield dict(it)
    mock_cursor2 = MagicMock()
    mock_cursor2.__aiter__ = lambda self: iter_no_coat()
    mock_db.closet_items.find.return_value = mock_cursor2

    with patch("app.services.stylist_scheduler_brain.get_db", return_value=mock_db), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])):
        prioritized2 = await get_rotation_prioritized_closet(
            user_id="u_rain",
            limit=20,
            style_dress_for="עבודה",
            weather=rainy_15,
            filter_tags=["עבודה"],
            is_tags_filter=True,
            target_date="2026-12-02",
        )
    assert any(it["id"] == "sweat1" for it in prioritized2)


@pytest.mark.anyio
async def test_ensure_complete_outfit_prevents_bare_tee_in_15c_rain():
    """Never allow a bare short-sleeve T-shirt in 15°C rain without coat/jacket OR sweater/sweatshirt."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit

    rainy_15 = {"temp_c": 15, "condition": "Rain", "description": "light rain"}

    # 1. Closet has outerwear -> must hydrate outerwear in anatomical order
    prop_with_coat = {
        "name": "קז'ואל מקצועי עמיד לגשם",
        "why": "מתאים למזג האוויר הגשום.",
        "items": [
            {"closet_item_id": "tee1", "role": "top", "title": "חולצת טי קצרת שרוול"},
            {"closet_item_id": "jeans1", "role": "bottom", "title": "ג'ינס שחור"},
            {"closet_item_id": "boots1", "role": "shoes", "title": "מגפי עור"},
        ],
    }
    closet_with_coat = [
        {"id": "tee1", "title": "חולצת טי קצרת שרוול", "category": "top"},
        {"id": "coat1", "title": "ז'קט גשם אפור", "category": "outerwear"},
        {"id": "jeans1", "title": "ג'ינס שחור", "category": "bottom"},
        {"id": "boots1", "title": "מגפי עור", "category": "shoes"},
    ]
    _ensure_complete_outfit(prop_with_coat, closet_with_coat, weather=rainy_15, lang="he")
    roles = [it["role"] for it in prop_with_coat["items"]]
    assert roles == ["top", "outerwear", "bottom", "shoes"]
    assert any(it["closet_item_id"] == "coat1" for it in prop_with_coat["items"])

    # 2. Closet has NO outer coat, only a knit sweater -> layers sweater as mid-layer/outerwear over base tee
    prop_no_coat = {
        "name": "Rain Look",
        "why": "Rainy work outfit.",
        "items": [
            {"closet_item_id": "tee1", "role": "top", "title": "Grey Short-Sleeve T-Shirt"},
            {"closet_item_id": "jeans1", "role": "bottom", "title": "Black Jeans"},
            {"closet_item_id": "boots1", "role": "shoes", "title": "Leather Boots"},
        ],
    }
    closet_with_sweater = [
        {"id": "tee1", "title": "Grey Short-Sleeve T-Shirt", "category": "top"},
        {"id": "sw1", "title": "Charcoal Knit Sweater", "category": "top", "sub_category": "sweater"},
        {"id": "jeans1", "title": "Black Jeans", "category": "bottom"},
        {"id": "boots1", "title": "Leather Boots", "category": "shoes"},
    ]
    _ensure_complete_outfit(prop_no_coat, closet_with_sweater, weather=rainy_15, lang="en")
    chosen_ids = {it["closet_item_id"] for it in prop_no_coat["items"]}
    assert "sw1" in chosen_ids
    assert [it["role"] for it in prop_no_coat["items"]] == ["top", "outerwear", "bottom", "shoes"]

    # 3. Closet has NO coat and NO sweater, only a long-sleeve base shirt -> swaps bare tee to long-sleeve top
    prop_long_sleeve = {
        "name": "Rain Look",
        "why": "Rainy work outfit.",
        "items": [
            {"closet_item_id": "tee1", "role": "top", "title": "Grey Short-Sleeve T-Shirt"},
            {"closet_item_id": "jeans1", "role": "bottom", "title": "Black Jeans"},
            {"closet_item_id": "boots1", "role": "shoes", "title": "Leather Boots"},
        ],
    }
    closet_with_long_sleeve = [
        {"id": "tee1", "title": "Grey Short-Sleeve T-Shirt", "category": "top"},
        {"id": "ls1", "title": "Navy Long-Sleeve Cotton Shirt", "category": "top"},
        {"id": "jeans1", "title": "Black Jeans", "category": "bottom"},
        {"id": "boots1", "title": "Leather Boots", "category": "shoes"},
    ]
    _ensure_complete_outfit(prop_long_sleeve, closet_with_long_sleeve, weather=rainy_15, lang="en")
    ls_chosen_ids = {it["closet_item_id"] for it in prop_long_sleeve["items"]}
    assert "ls1" in ls_chosen_ids
    assert "tee1" not in ls_chosen_ids


def test_scheduler_fallback_includes_outerwear_in_15c_rain_tag_mode():
    """Fallback scheduler advice includes outerwear even in tag mode when 15°C rain requires layering."""
    from app.services.scheduler import _generate_fallback_advice

    closet = [
        {"id": "tee1", "title": "Short-Sleeve Tee", "category": "top", "tags": ["work"]},
        {"id": "jeans1", "title": "Black Jeans", "category": "bottom", "tags": ["work"]},
        {"id": "boots1", "title": "Work Boots", "category": "shoes", "tags": ["work"]},
        {"id": "coat1", "title": "Waterproof Rain Jacket", "category": "outerwear", "tags": ["winter"]},
    ]
    res = _generate_fallback_advice(
        closet,
        style_dress_for="work",
        weather_ctx={"temp_c": 15, "condition": "Rain"},
        filter_tags=["work"],
        is_tags_filter=True,
        target_date_str="2026-12-02",
    )
    items = res["outfit_recommendations"][0]["items"]
    roles = [it["role"] for it in items]
    assert "outerwear" in roles


@pytest.mark.anyio
async def test_qa_engine_adds_outerwear_for_rainy_15c_weather():
    """Stylist QA Engine injects outerwear (or warm top) when weather is 15°C rain and LLM omitted it."""
    closet = [
        {"id": "t1", "title": "Grey T-Shirt", "category": "top", "sub_category": "t-shirt"},
        {"id": "j1", "title": "Black Jeans", "category": "bottom", "sub_category": "jeans"},
        {"id": "s1", "title": "Leather Boots", "category": "shoes", "sub_category": "boots"},
        {"id": "ow1", "title": "Navy Rain Jacket", "category": "outerwear", "sub_category": "jacket"},
    ]
    advice = {
        "reasoning_summary": "Outfit for today.",
        "outfit_recommendations": [{
            "name": "Casual Look",
            "why": "Matches rainy weather.",
            "items": [
                {"role": "top", "name": "Grey T-Shirt", "closet_item_id": "t1"},
                {"role": "bottom", "name": "Black Jeans", "closet_item_id": "j1"},
                {"role": "shoes", "name": "Leather Boots", "closet_item_id": "s1"},
            ],
        }],
        "shopping_suggestions": [],
        "do_dont": [],
        "spoken_reply": "Here is your outfit.",
    }
    reviewed = await evaluate_and_authorize_outfit(
        user_text="What should I wear today?",
        advice_payload=advice,
        all_closet_items=closet,
        user_profile={"preferred_language": "en", "sex": "male"},
        weather={"temp_c": 15, "condition": "Rain"},
    )
    roles = [it["role"] for it in reviewed["outfit_recommendations"][0]["items"]]
    assert roles == ["top", "outerwear", "bottom", "shoes"]
    assert any(it["closet_item_id"] == "ow1" for it in reviewed["outfit_recommendations"][0]["items"])


def test_score_item_thermal_preference_and_augment_tagged_tops():
    """Shared thermal helpers penalize shorts/heavy coats appropriately and preserve warm tops under tag filters."""
    from app.services.thermal_comfort import (
        augment_tagged_tops_for_layering,
        score_item_thermal_preference,
    )

    cool_assessment = assess_thermal_comfort({"temp_c": 19, "condition": "Rain"}, month=11)
    assert cool_assessment is not None
    assert cool_assessment.heavy_coat_allowed is False

    shorts_pen, shorts_bonus = score_item_thermal_preference(
        {"id": "sh1", "title": "Denim Shorts"},
        "bottom",
        cool_assessment,
        needs_layering=True,
        is_rain=True,
        is_shorts=True,
    )
    assert (shorts_pen, shorts_bonus) == (800, 0)

    coat_pen, _ = score_item_thermal_preference(
        {"id": "hc1", "title": "Heavy Down Puffer Winter Parka"},
        "outerwear",
        cool_assessment,
        needs_layering=True,
        is_rain=True,
    )
    assert coat_pen == 800

    sweater_pen, sweater_bonus = score_item_thermal_preference(
        {"id": "sw1", "title": "Merino Knit Sweater", "sub_category": "sweater"},
        "top",
        cool_assessment,
        needs_layering=True,
        is_rain=True,
    )
    assert sweater_pen == 0 and sweater_bonus == 40

    rain_ow_pen, rain_ow_bonus = score_item_thermal_preference(
        {"id": "rj1", "title": "Waterproof Trench Rain Jacket"},
        "outerwear",
        cool_assessment,
        needs_layering=True,
        is_rain=True,
    )
    assert rain_ow_pen == 0 and rain_ow_bonus == 35

    tee = {"id": "t1", "title": "Short-Sleeve Tee"}
    ls_shirt = {"id": "ls1", "title": "Long-Sleeve Oxford Shirt", "sleeve_length": "long"}
    sweater = {"id": "sw1", "title": "Wool Sweater", "sub_category": "sweater"}
    augmented = augment_tagged_tops_for_layering(
        [tee],
        [tee, ls_shirt, sweater],
        has_outerwear=False,
        needs_layering=True,
    )
    assert [it["id"] for it in augmented] == ["t1", "ls1"]
    assert augment_tagged_tops_for_layering(
        [tee],
        [tee, ls_shirt, sweater],
        has_outerwear=True,
        needs_layering=True,
    ) == [tee]


def test_suit_waistcoat_penalized_and_replaced_in_17c_rain():
    """Three-piece suit waistcoats provide zero arm warmth/rain shell and are replaced for rainy/casual/active looks."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit
    from app.services.thermal_comfort import (
        collect_suit_group_ids,
        is_protective_sleeved_outerwear,
        is_rain_appropriate_outerwear,
        is_suit_waistcoat,
        score_item_thermal_preference,
    )

    closet = [
        {"id": "tee1", "title": "Short-Sleeve T-Shirt", "category": "top"},
        {"id": "vest1", "title": "Grey Button Vest", "category": "outerwear", "group_id": "suit_3pc"},
        {"id": "jkt_suit", "title": "Grey Tailored Suit Blazer", "category": "outerwear", "group_id": "suit_3pc", "dress_code": "business"},
        {"id": "rj1", "title": "Waterproof Hooded Rain Jacket", "category": "outerwear"},
        {"id": "jeans1", "title": "Denim Jeans", "category": "bottom"},
        {"id": "sneak1", "title": "Sneakers", "category": "shoes"},
    ]

    suit_gids = collect_suit_group_ids(closet)
    assert "suit_3pc" in suit_gids
    assert is_suit_waistcoat(closet[1], closet, suit_group_ids=suit_gids) is True
    assert is_protective_sleeved_outerwear(closet[1]) is False
    assert is_rain_appropriate_outerwear(closet[1]) is False
    assert is_protective_sleeved_outerwear(closet[3]) is True
    assert is_rain_appropriate_outerwear(closet[3]) is True

    rainy_17 = {"temp_c": 17, "condition": "Rain", "description": "rain showers"}
    assessment = assess_thermal_comfort(rainy_17, month=12)
    pen, bonus = score_item_thermal_preference(
        closet[1], "outerwear", assessment, needs_layering=True, is_rain=True
    )
    assert pen == 750 and bonus == 0

    prop = {
        "name": "Practical Casual",
        "why": "Includes grey vest and tee.",
        "items": [
            {"closet_item_id": "tee1", "role": "top", "title": "Short-Sleeve T-Shirt"},
            {"closet_item_id": "vest1", "role": "outerwear", "title": "Grey Button Vest"},
            {"closet_item_id": "jeans1", "role": "bottom", "title": "Denim Jeans"},
            {"closet_item_id": "sneak1", "role": "shoes", "title": "Sneakers"},
        ],
    }
    _ensure_complete_outfit(
        prop,
        closet,
        weather=rainy_17,
        style_dress_for="casual",
        occupation="active_onthego",
        respect_occupation=True,
        lang="en",
    )
    ids = {it["closet_item_id"] for it in prop["items"]}
    assert "vest1" not in ids
    assert "jkt_suit" not in ids
    assert "rj1" in ids


@pytest.mark.anyio
async def test_qa_engine_replaces_suit_vest_with_rain_jacket_in_17c_rain():
    """QA Engine strips a 3-piece suit waistcoat in rainy 17°C casual active mode and selects sleeved rainwear."""
    closet = [
        {"id": "t1", "title": "Short-Sleeve T-Shirt", "category": "top", "sub_category": "t-shirt"},
        {"id": "vest1", "title": "Grey Tailored Suit Vest", "category": "outerwear", "dress_code": "business"},
        {"id": "rj1", "title": "Waterproof Windbreaker Jacket", "category": "outerwear", "sub_category": "jacket"},
        {"id": "j1", "title": "Denim Jeans", "category": "bottom", "sub_category": "jeans"},
        {"id": "s1", "title": "Work Sneakers", "category": "shoes", "sub_category": "sneakers"},
    ]
    advice = {
        "reasoning_summary": "Outfit with vest.",
        "outfit_recommendations": [{
            "name": "Casual Look",
            "why": "Warm vest over T-shirt.",
            "items": [
                {"role": "top", "name": "Short-Sleeve T-Shirt", "closet_item_id": "t1"},
                {"role": "outerwear", "name": "Grey Tailored Suit Vest", "closet_item_id": "vest1"},
                {"role": "bottom", "name": "Denim Jeans", "closet_item_id": "j1"},
                {"role": "shoes", "name": "Work Sneakers", "closet_item_id": "s1"},
            ],
        }],
        "shopping_suggestions": [],
        "do_dont": [],
        "spoken_reply": "Here is your outfit.",
    }
    reviewed = await evaluate_and_authorize_outfit(
        user_text="casual outfit for tomorrow",
        advice_payload=advice,
        all_closet_items=closet,
        user_profile={"preferred_language": "en", "sex": "male", "occupation": "active_onthego"},
        weather={"temp_c": 17, "condition": "Rain"},
    )
    ids = {it["closet_item_id"] for it in reviewed["outfit_recommendations"][0]["items"]}
    assert "vest1" not in ids
    assert "rj1" in ids


def test_hoodie_not_treated_as_rain_shell():
    """A hoodie is a mid-layer, not rain protection; a waterproof jacket is."""
    from app.services.thermal_comfort import is_rain_appropriate_outerwear

    hoodie = {"id": "h", "title": "Olive Graphic Hoodie", "category": "outerwear"}
    rain_jacket = {"id": "rj", "title": "Waterproof Insulated Rain Jacket", "category": "outerwear"}
    assert is_rain_appropriate_outerwear(hoodie) is False
    assert is_rain_appropriate_outerwear(rain_jacket) is True


def test_rainy_hoodie_outfit_adds_rain_jacket_and_swaps_cap_for_beanie():
    """In 11°C rain, a hoodie mid-layer gets a rain shell on top and a cap swaps to a beanie."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit

    closet = [
        {"id": "tee", "title": "Grey Heather Long-Sleeve T-Shirt", "category": "top", "sleeve_length": "long"},
        {"id": "hoodie", "title": "Olive Graphic Hoodie", "category": "outerwear"},
        {"id": "rainjacket", "title": "Waterproof Insulated Rain Jacket", "category": "outerwear"},
        {"id": "jeans", "title": "Blue Washed Jeans", "category": "bottom"},
        {"id": "boots", "title": "Sturdy Black Leather Boots", "category": "shoes"},
        {"id": "cap", "title": "Black Embroidered Baseball Cap", "category": "Accessories"},
        {"id": "beanie", "title": "Black Knit Beanie", "category": "Accessories"},
    ]
    prop = {
        "name": "Warm Casual Work Look",
        "why": "Layered for rain.",
        "items": [
            {"closet_item_id": "tee", "role": "top", "title": "Grey Heather Long-Sleeve T-Shirt"},
            {"closet_item_id": "hoodie", "role": "outerwear", "title": "Olive Graphic Hoodie"},
            {"closet_item_id": "jeans", "role": "bottom", "title": "Blue Washed Jeans"},
            {"closet_item_id": "boots", "role": "shoes", "title": "Sturdy Black Leather Boots"},
            {"closet_item_id": "cap", "role": "accessory", "title": "Black Embroidered Baseball Cap"},
        ],
    }
    _ensure_complete_outfit(
        prop,
        closet,
        weather={"temp_c": 11, "condition": "Rain", "description": "rain"},
        style_dress_for="casual",
        lang="en",
    )
    ow_ids = [it["closet_item_id"] for it in prop["items"] if it["role"] == "outerwear"]
    acc_ids = [it["closet_item_id"] for it in prop["items"] if it["role"] in ("accessory", "headwear")]
    assert ow_ids == ["hoodie", "rainjacket"]
    assert acc_ids == ["beanie"]
    assert "cap" not in {it["closet_item_id"] for it in prop["items"]}


def test_two_outerwear_kept_in_rain_capped_in_warm_weather():
    """Two complementary outerwear layers survive in rain, while warm weather keeps only one."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit

    closet = [
        {"id": "tee", "title": "Long-Sleeve T-Shirt", "category": "top", "sleeve_length": "long"},
        {"id": "hoodie", "title": "Olive Graphic Hoodie", "category": "outerwear"},
        {"id": "rainjacket", "title": "Waterproof Rain Jacket", "category": "outerwear"},
        {"id": "jeans", "title": "Denim Jeans", "category": "bottom"},
        {"id": "boots", "title": "Leather Boots", "category": "shoes"},
    ]
    base_items = [
        {"closet_item_id": "tee", "role": "top"},
        {"closet_item_id": "hoodie", "role": "outerwear"},
        {"closet_item_id": "rainjacket", "role": "outerwear"},
        {"closet_item_id": "jeans", "role": "bottom"},
        {"closet_item_id": "boots", "role": "shoes"},
    ]
    rain_prop = {"name": "Rain Look", "why": "Two layers.", "items": [dict(x) for x in base_items]}
    _ensure_complete_outfit(
        rain_prop,
        closet,
        weather={"temp_c": 12, "condition": "Rain", "description": "rain"},
        style_dress_for="casual",
        lang="en",
    )
    assert [it["closet_item_id"] for it in rain_prop["items"] if it["role"] == "outerwear"] == [
        "hoodie",
        "rainjacket",
    ]

    warm_prop = {"name": "Warm Look", "why": "Sunny.", "items": [dict(x) for x in base_items]}
    _ensure_complete_outfit(
        warm_prop,
        closet,
        weather={"temp_c": 26, "condition": "Clear"},
        style_dress_for="casual",
        lang="en",
    )
    assert len([it for it in warm_prop["items"] if it["role"] == "outerwear"]) == 1


def test_headwear_thermal_scoring():
    """Caps are penalized in 10°C rain, beanies boosted in cold, and beanies penalized in 28°C heat."""
    from app.services.thermal_comfort import (
        assess_thermal_comfort,
        score_item_thermal_preference,
    )

    cap = {"id": "cap", "title": "Black Embroidered Baseball Cap", "category": "Accessories"}
    beanie = {"id": "beanie", "title": "Black Knit Beanie", "category": "Accessories"}

    cold_rain = assess_thermal_comfort({"temp_c": 10, "condition": "Rain", "description": "rain"}, month=12)
    assert score_item_thermal_preference(cap, "accessory", cold_rain, needs_layering=True, is_rain=True) == (500, 0)
    assert score_item_thermal_preference(beanie, "accessory", cold_rain, needs_layering=True, is_rain=True) == (0, 40)

    hot_clear = assess_thermal_comfort({"temp_c": 28, "condition": "Clear"}, month=7)
    assert score_item_thermal_preference(beanie, "accessory", hot_clear, needs_layering=False, is_rain=False) == (500, 0)


def test_pick_complementary_layer_none_for_rain_jacket_in_15c_drizzle():
    """A 15°C-effective drizzle with a rain jacket already selected does not force an extra mid-layer."""
    from app.services.thermal_comfort import assess_thermal_comfort, pick_complementary_layer

    hoodie = {"id": "hoodie", "title": "Olive Graphic Hoodie", "category": "outerwear"}
    rain_jacket = {"id": "rainjacket", "title": "Waterproof Rain Jacket", "category": "outerwear"}
    tee = {"id": "tee", "title": "Short-Sleeve T-Shirt", "category": "top"}

    drizzle_15 = assess_thermal_comfort({"temp_c": 17, "condition": "Drizzle", "description": "drizzle"}, month=4)
    assert drizzle_15 is not None and drizzle_15.band != "cold_full"
    assert pick_complementary_layer([rain_jacket], tee, [hoodie], drizzle_15, is_rain=True) is None


def test_rain_shell_keywords_i18n_all_13_locales():
    """Multilingual rainproof shells classify as rain shells while hoodies and training tops stay excluded."""
    from app.services.thermal_comfort import (
        is_rain_appropriate_outerwear,
        is_vest_or_waistcoat,
        is_weather_shell_outerwear,
    )

    shells = [
        {"id": "en", "title": "Waterproof Rain Shell", "category": "outerwear"},
        {"id": "he", "title": "מעיל גשם עמיד למים", "category": "outerwear"},
        {"id": "ar", "title": "معطف واق من المطر", "category": "outerwear"},
        {"id": "es", "title": "Chaqueta impermeable con capucha", "category": "outerwear"},
        {"id": "fr", "title": "Veste imperméable", "category": "outerwear"},
        {"id": "de", "title": "Wasserdichte Regenjacke", "category": "outerwear"},
        {"id": "it", "title": "Giacca impermeabile", "category": "outerwear"},
        {"id": "pt", "title": "Jaqueta impermeável", "category": "outerwear"},
        {"id": "nl", "title": "Waterdichte regenjas", "category": "outerwear"},
        {"id": "ru", "title": "Водонепроницаемый дождевик", "category": "outerwear"},
        {"id": "zh", "title": "防水冲锋衣", "category": "outerwear"},
        {"id": "ja", "title": "防水レインジャケット", "category": "outerwear"},
        {"id": "hi", "title": "वॉटरप्रूफ रेनकोट", "category": "outerwear"},
    ]
    for item in shells:
        assert is_rain_appropriate_outerwear(item) is True, item["id"]
        assert is_weather_shell_outerwear(item) is True, item["id"]

    # French "Veste imperméable" must not collide with bare English "vest"
    assert is_vest_or_waistcoat(shells[4]) is False

    non_shells = [
        {"id": "tr", "title": "Training Track Top", "category": "outerwear"},
        {"id": "h_he", "title": "קפוצ'ון פליז", "category": "outerwear"},
        {"id": "h_ar", "title": "هودي قطن", "category": "outerwear"},
        {"id": "h_es", "title": "Sudadera con capucha", "category": "outerwear"},
        {"id": "h_ru", "title": "Худи оверсайз", "category": "outerwear"},
        {"id": "h_zh", "title": "连帽卫衣", "category": "outerwear"},
        {"id": "h_ja", "title": "パーカー", "category": "outerwear"},
    ]
    for item in non_shells:
        assert is_rain_appropriate_outerwear(item) is False, item["id"]
        assert is_weather_shell_outerwear(item) is False, item["id"]


def test_headwear_keywords_i18n():
    """Multilingual warm beanies and summer caps classify accurately without false positives."""
    from app.services.thermal_comfort import (
        is_headwear,
        is_summer_headwear,
        is_warm_headwear,
    )

    beanies = [
        {"id": "de", "title": "Strickmütze Schwarz", "category": "Accessories"},
        {"id": "fr", "title": "Bonnet en laine", "category": "Accessories"},
        {"id": "ru", "title": "Вязаная шапка", "category": "Accessories"},
        {"id": "zh", "title": "黑色毛线帽", "category": "Accessories"},
        {"id": "ja", "title": "ニット帽", "category": "Accessories"},
        {"id": "ar", "title": "قبعة صوف شتوية", "category": "Accessories"},
    ]
    for item in beanies:
        assert is_headwear(item) is True, item["id"]
        assert is_warm_headwear(item) is True, item["id"]
        assert is_summer_headwear(item) is False, item["id"]

    caps = [
        {"id": "fr_c", "title": "Casquette de baseball", "category": "Accessories"},
        {"id": "ru_c", "title": "Черная бейсболка", "category": "Accessories"},
        {"id": "zh_c", "title": "黑色棒球帽", "category": "Accessories"},
        {"id": "ja_c", "title": "ベースボールキャップ", "category": "Accessories"},
    ]
    for item in caps:
        assert is_headwear(item) is True, item["id"]
        assert is_summer_headwear(item) is True, item["id"]
        assert is_warm_headwear(item) is False, item["id"]

    assert is_headwear({"id": "scarf", "title": "Carpet Pattern Scarf", "category": "Accessories"}) is False
    assert is_headwear({"id": "capri", "title": "Capri Pants", "category": "Bottom"}) is False


def test_cold_outfit_replaces_bandana_with_solid_beanie_and_adds_casual_thermal_jacket():
    """In cold_full weather with a patterned hoodie and uniform-dress-code rules, bandanas swap for a solid beanie and untagged casual thermal jackets layer on top."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit
    from app.services.thermal_comfort import (
        assess_thermal_comfort,
        augment_tagged_outerwear_for_weather,
        is_non_warm_headwear,
    )

    tee = {"id": "tee1", "title": "Off-white long-sleeve crewneck tee", "category": "Top", "dress_code": "casual"}
    hoodie = {
        "id": "hoodie1",
        "title": "קפוצ'ון רוכסן שחור",
        "category": "Outerwear",
        "dress_code": "casual",
        "pattern": "geometric",
        "tags": ["עבודה"],
    }
    athletic_rain = {
        "id": "rain_ath",
        "title": "מעיל גשם שחור עם פסים זוהרים",
        "category": "Outerwear",
        "sub_category": "ז׳קטים",
        "item_type": "מעיל גשם",
        "dress_code": "athletic",
        "tags": ["קז'ואל"],
    }
    slim_autumn_jkt = {
        "id": "slim_aut",
        "title": "Grey Striped Rib Bomber Jacket",
        "category": "Outerwear",
        "dress_code": "casual",
        "fit": "slim",
        "season": ["spring", "fall"],
    }
    thermal_jkt = {
        "id": "therm_jkt",
        "title": "ARCHON.TX Winter Thermal Tactical Jacket",
        "category": "Outerwear",
        "dress_code": "casual",
        "fit": "regular",
        "season": ["fall", "winter"],
        "pattern": "solid",
    }
    jeans = {"id": "jeans1", "title": "ג'ינס כחול כהה ישר לגברים", "category": "Bottom", "dress_code": "casual"}
    boots = {"id": "boots1", "title": "מגפי עור אפורים", "category": "Shoes", "dress_code": "casual"}
    bandana = {
        "id": "bandana1",
        "title": "Black Paisley Bandana",
        "category": "Accessories",
        "sub_category": "Headwear",
        "item_type": "Bandana",
        "dress_code": "casual",
        "pattern": "paisley",
        "tags": ["עבודה"],
    }
    hiking_hat = {
        "id": "hike1",
        "title": "כובע טיולים עם שרוך הידוק",
        "category": "Accessories",
        "sub_category": "כובעים",
        "dress_code": "casual",
        "tags": ["הגנה משמש"],
    }
    geo_beanie = {
        "id": "beanie_geo",
        "title": "Black Flecked Cuffed Beanie",
        "category": "Accessories",
        "sub_category": "Headwear",
        "item_type": "Beanie",
        "dress_code": "casual",
        "pattern": "geometric",
    }
    solid_beanie = {
        "id": "beanie_solid",
        "title": "Black Cuffed Beanie",
        "category": "Accessories",
        "sub_category": "Headwear",
        "item_type": "Beanie",
        "dress_code": "casual",
        "pattern": "solid",
    }

    assert is_non_warm_headwear(bandana) is True
    assert is_non_warm_headwear(hiking_hat) is True

    cold_weather = {"temp_c": 16, "feels_like_c": 16, "condition": "Clouds", "description": "מעונן חלקית", "temp_min_c": 8}
    assessment = assess_thermal_comfort(cold_weather, month=12)
    assert assessment is not None and assessment.band == "cold_full"

    augmented = augment_tagged_outerwear_for_weather(
        [hoodie, athletic_rain],
        [hoodie, athletic_rain, slim_autumn_jkt, thermal_jkt],
        assessment,
        is_rain=False,
    )
    assert any(it["id"] == "therm_jkt" for it in augmented)

    closet = [tee, hoodie, athletic_rain, slim_autumn_jkt, thermal_jkt, jeans, boots, bandana, hiking_hat, geo_beanie, solid_beanie]
    prop = {
        "name": "Warm Casual Look",
        "why": "Layered look.",
        "items": [
            {"closet_item_id": "tee1", "role": "top"},
            {"closet_item_id": "hoodie1", "role": "outerwear"},
            {"closet_item_id": "jeans1", "role": "bottom"},
            {"closet_item_id": "boots1", "role": "shoes"},
            {"closet_item_id": "bandana1", "role": "accessory"},
        ],
    }
    desc = "אף פעם לא לשלב מכנסיים קצרים עם חולצה ארוכה. לא לשלב פריטים בעלי קוד לבוש שונה."
    _ensure_complete_outfit(
        prop,
        closet,
        weather=cold_weather,
        style_dress_for="עבודה, Casual, קז׳ואל",
        user_description=desc,
        lang="he",
    )
    ow_ids = [it["closet_item_id"] for it in prop["items"] if it["role"] == "outerwear"]
    acc_ids = [it["closet_item_id"] for it in prop["items"] if it["role"] in ("accessory", "headwear")]
    assert ow_ids == ["hoodie1", "therm_jkt"]
    assert acc_ids == ["beanie_solid"]


def test_tagged_raincoat_rotates_in_untagged_fresh_same_dc_shell():
    """When the only tagged casual raincoat was worn recently, untagged fresh casual shells must rotate in."""
    import asyncio
    from app.services.stylist_scheduler_brain import get_rotation_prioritized_closet
    from app.services.thermal_comfort import assess_thermal_comfort, augment_tagged_outerwear_for_weather

    worn_rain = {
        "id": "black_rain",
        "title": "מעיל גשם שחור עם פסים זוהרים",
        "category": "Outerwear",
        "sub_category": "ז׳קטים",
        "dress_code": "casual",
        "season": ["spring", "fall", "winter"],
        "tags": ["ספורט", "הלבשה עליונה", "קז'ואל", "רכיבה", "מעיל רוח"],
        "wear_count": 13,
        "last_worn_at": "2026-12-28",
        "last_suggested_at": "2026-12-28",
    }
    fresh_archon = {
        "id": "archon_rain",
        "title": "ARCHON.TX Winter Thermal Tactical Jacket",
        "category": "Outerwear",
        "sub_category": "Jacket",
        "dress_code": "casual",
        "season": ["winter"],
        "tags": ["gray", "outerwear", "archon.tx", "Raincoat", "Waterproof"],
        "wear_count": 0,
    }
    fresh_zhitao = {
        "id": "zhitao_wind",
        "title": "Zhitao Boutique Store Men's Jacket Autumn Long Sleeve",
        "category": "Outerwear",
        "sub_category": "Jacket",
        "dress_code": "casual",
        "season": ["fall", "winter", "spring"],
        "tags": ["zhitao boutique store", "outerwear", "blue", "Windproof"],
        "wear_count": 0,
    }
    hoodie = {
        "id": "hoodie_tagged",
        "title": "קפוצ'ון רוכסן שחור",
        "category": "Outerwear",
        "sub_category": "קפוצ'ון",
        "dress_code": "casual",
        "season": ["fall", "winter", "spring"],
        "tags": ["קפוצ'ון", "עבודה", "work"],
        "wear_count": 2,
    }
    rain_weather = {"temp_c": 15, "feels_like_c": 15, "condition": "Rain", "description": "Light Rain", "temp_min_c": 11}
    assessment = assess_thermal_comfort(rain_weather, month=12)
    assert assessment is not None

    # With rotation context where black_rain is recent, both ARCHON and Zhitao MUST be included
    augmented = augment_tagged_outerwear_for_weather(
        [hoodie, worn_rain],
        [hoodie, worn_rain, fresh_archon, fresh_zhitao],
        assessment,
        is_rain=True,
        recent_item_weights={"black_rain": 1},
        ref_date="2026-12-29",
    )
    aug_ids = {it["id"] for it in augmented}
    assert "archon_rain" in aug_ids
    assert "zhitao_wind" in aug_ids

    # Without rotation context (backwards compatibility), fresh untagged same-dc shell stays excluded
    aug_no_rot = augment_tagged_outerwear_for_weather(
        [hoodie, worn_rain],
        [hoodie, worn_rain, fresh_archon],
        assessment,
        is_rain=True,
    )
    assert "archon_rain" not in {it["id"] for it in aug_no_rot}

    # In get_rotation_prioritized_closet, fresh ARCHON must rank ahead of yesterday's worn black_rain
    closet = [
        hoodie,
        worn_rain,
        fresh_archon,
        fresh_zhitao,
        {"id": "tee1", "title": "Grey Tee", "category": "Top", "dress_code": "casual", "season": ["all"], "tags": ["עבודה"]},
        {"id": "jeans1", "title": "Blue Jeans", "category": "Bottom", "dress_code": "casual", "season": ["all"], "tags": ["עבודה"]},
        {"id": "boots1", "title": "Black Boots", "category": "Footwear", "dress_code": "casual", "season": ["winter"], "tags": ["עבודה"]},
    ]
    prioritized = asyncio.run(
        get_rotation_prioritized_closet(
            "u-test",
            limit=20,
            style_dress_for="עבודה, Casual, קז׳ואל",
            weather=rain_weather,
            filter_tags=["עבודה", "Casual", "קז׳ואל"],
            is_tags_filter=True,
            target_date="2026-12-29",
            recent_item_weights={"black_rain": 1},
            preloaded_items=closet,
        )
    )
    ow_order = [it["id"] for it in prioritized if it.get("category") == "Outerwear"]
    assert "archon_rain" in ow_order
    assert ow_order.index("archon_rain") < ow_order.index("black_rain")


def test_hebrew_geresh_tag_normalization():
    """Hebrew Geresh (׳) and ASCII apostrophe (') match symmetrically in strict tag filters."""
    from app.services.stylist_scheduler_brain import _item_has_any_tag

    assert _item_has_any_tag({"tags": ["קז'ואל"]}, ["קז׳ואל"]) is True
    assert _item_has_any_tag({"tags": ["קז׳ואל"]}, ["קז'ואל"]) is True


def test_weather_extract_tomorrow_morning_commute_temp():
    """Local timezone conversion extracts morning commute temperature (8:00 local) separately from midday peak."""
    from datetime import datetime, timedelta, timezone as dt_timezone
    from app.services.weather_service import _extract_tomorrow_forecast, get_target_weather

    tz_offset = 7200  # Asia/Jerusalem winter (+02:00)
    local_tz = dt_timezone(timedelta(seconds=tz_offset))
    tom_date = (datetime.now(local_tz) + timedelta(days=1)).date()

    hourly_temps = [
        (2, 8.39, "Clear", "clear sky"),
        (5, 8.04, "Clear", "clear sky"),
        (8, 11.37, "Clear", "clear sky"),
        (11, 17.47, "Clear", "clear sky"),
        (14, 18.04, "Clear", "clear sky"),
        (17, 15.10, "Clear", "clear sky"),
    ]
    entries = []
    for hr, temp, cond, desc in hourly_temps:
        utc_dt = datetime(tom_date.year, tom_date.month, tom_date.day, hr, 0, tzinfo=local_tz).astimezone(dt_timezone.utc)
        entries.append({
            "dt": int(utc_dt.timestamp()),
            "dt_txt": utc_dt.strftime("%Y-%m-%d %H:%M:%S"),
            "main": {"temp": temp},
            "weather": [{"main": cond, "description": desc, "icon": "01d"}],
        })

    tom = _extract_tomorrow_forecast(entries, tz_offset_sec=tz_offset)
    assert tom is not None
    assert tom["morning_temp_c"] == 11
    assert tom["temp_min_c"] == 8
    assert tom["temp_max_c"] == 18
    assert tom["temp_c"] == 18

    target = get_target_weather({"humidity": 64, "wind_speed": 2.59, "city": "Beersheba", "country": "IL", "tomorrow": tom})
    assert target is not None
    assert target["morning_temp_c"] == 11
    assert target["temp_min_c"] == 8
    assert target["temp_max_c"] == 18


def test_chilly_morning_commute_and_17c_clear_require_layering():
    """18°C Clear Sky with an 11°C morning commute (or 17°C Clear) triggers layering and forbids shorts."""
    w_commute = {
        "temp_c": 18,
        "condition": "Clear",
        "description": "Clear Sky",
        "morning_temp_c": 11,
        "temp_min_c": 8,
        "temp_max_c": 18,
    }
    needs, assessment = requires_thermal_layering(w_commute, occasion="smart-casual", month=12)
    assert needs is True
    assert assessment is not None
    assert assessment.band == "cold_full"
    assert assessment.target_season == "winter"
    assert assessment.shorts_allowed is False
    assert assessment.commute_temp_c == 11.0
    assert "morning commute" in assessment.prompt_directive.lower()
    assert "short-sleeve" in assessment.prompt_directive.lower()
    assert "removable outerwear" in assessment.prompt_directive.lower()

    w_17_clear = {"temp_c": 17, "condition": "Clear", "description": "Clear Sky"}
    needs_17, _ = requires_thermal_layering(w_17_clear, occasion="smart-casual", month=12)
    assert needs_17 is True


def test_smart_casual_active_onthego_commute_adds_smart_casual_blazer_over_short_sleeve_top():
    """Explicit smart-casual style with active_onthego allows a smart-casual blazer over a short-sleeve base top for 11°C->18°C."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit, calculate_garment_style_score

    top = {
        "id": "top_ss",
        "title": "חולצה לבנה נינוחה מתערובת פשתן וכותנה",
        "category": "Top",
        "sub_category": "חולצות מכופתרות",
        "item_type": "חולצה נינוחה עם שרוול קצר",
        "dress_code": "smart-casual",
    }
    chinos = {
        "id": "bot_chino",
        "title": "Burgundy Chino Pants",
        "category": "Bottom",
        "dress_code": "smart-casual",
    }
    sneakers = {
        "id": "sh_sneak",
        "title": "סניקרס נמוכות בכחול נייבי ולבן",
        "category": "Footwear",
        "dress_code": "casual",
    }
    suit_vest = {
        "id": "vest_biz",
        "title": "Grey Tailored Suit Waistcoat",
        "category": "Outerwear",
        "dress_code": "business",
        "group_id": "suit3pc",
    }
    casual_bomber = {
        "id": "bomber_cas",
        "title": "Terracotta Brown Bomber Jacket",
        "category": "Outerwear",
        "dress_code": "casual",
    }
    smart_blazer = {
        "id": "blazer_sc",
        "title": "Navy Blue Tailored Blazer",
        "category": "Outerwear",
        "sub_category": "Coats",
        "dress_code": "smart-casual",
    }

    desc = "תמיד להשתמש בחולצות T עם שרוול קצר, לעולם לא חולצות ארוכות עם מכנסיים קצרים, לעולם לא לערבב קוד לבוש באותה תלבושת."
    suit_gids = {"suit3pc"}

    assert calculate_garment_style_score(
        smart_blazer, "smart-casual", occupation="active_onthego", respect_occupation=True, description=desc, suit_group_ids=suit_gids
    ) > -50
    assert calculate_garment_style_score(
        suit_vest, "smart-casual", occupation="active_onthego", respect_occupation=True, description=desc, suit_group_ids=suit_gids
    ) == -100

    closet = [top, chinos, sneakers, suit_vest, casual_bomber, smart_blazer]
    prop = {
        "name": "Smart Casual Commute Look",
        "why": "Balanced smart casual look.",
        "items": [
            {"closet_item_id": "top_ss", "role": "top", "title": top["title"]},
            {"closet_item_id": "bot_chino", "role": "bottom", "title": chinos["title"]},
            {"closet_item_id": "sh_sneak", "role": "shoes", "title": sneakers["title"]},
        ],
    }
    weather = {
        "temp_c": 18,
        "condition": "Clear",
        "description": "Clear Sky",
        "morning_temp_c": 11,
        "temp_min_c": 8,
        "temp_max_c": 18,
    }
    _ensure_complete_outfit(
        prop,
        closet,
        weather=weather,
        style_dress_for="smart-casual",
        user_description=desc,
        lang="en",
        occupation="active_onthego",
        respect_occupation=True,
        month=12,
    )
    chosen_ids = {it["closet_item_id"] for it in prop["items"]}
    assert "top_ss" in chosen_ids
    assert "blazer_sc" in chosen_ids
    assert "bomber_cas" not in chosen_ids
    assert "vest_biz" not in chosen_ids


@pytest.mark.anyio
async def test_scheduled_prompt_includes_morning_commute_and_indoor_short_sleeve_guidance():
    """Scheduler prompt exposes morning commute temperature, daily range, and removable commute outerwear rule."""
    from app.services.stylist_scheduler_brain import generate_scheduled_proposals

    desc = "תמיד להשתמש בחולצות T עם שרוול קצר, לעולם לא חולצות ארוכות עם מכנסיים קצרים, לעולם לא לערבב קוד לבוש באותה תלבושת."
    user = {
        "id": "u_commute",
        "preferred_language": "en",
        "gender": "male",
        "occupation": "active_onthego",
        "scheduler_settings": {
            "enabled": True,
            "respect_occupation": True,
            "style_option": "smart-casual",
            "style_dress_for": "smart-casual",
            "description": desc,
        },
    }
    closet = [
        {"id": "top_ss", "title": "White Short-Sleeve Linen-Cotton Shirt", "category": "Top", "dress_code": "smart-casual"},
        {"id": "ow_sc", "title": "Navy Blue Tailored Blazer", "category": "Outerwear", "dress_code": "smart-casual"},
        {"id": "bot_sc", "title": "Burgundy Chino Pants", "category": "Bottom", "dress_code": "smart-casual"},
        {"id": "sh_sc", "title": "Black Leather Chelsea Boots", "category": "Footwear", "dress_code": "smart-casual"},
    ]
    mock_service = MagicMock()
    mock_service.advise = AsyncMock(return_value={
        "reasoning_summary": "Smart casual look.",
        "outfit_recommendations": [{
            "name": "Smart Casual Morning Look",
            "why": "Layered for morning commute.",
            "items": [
                {"closet_item_id": "top_ss", "role": "top", "title": "White Short-Sleeve Linen-Cotton Shirt"},
                {"closet_item_id": "ow_sc", "role": "outerwear", "title": "Navy Blue Tailored Blazer"},
                {"closet_item_id": "bot_sc", "role": "bottom", "title": "Burgundy Chino Pants"},
                {"closet_item_id": "sh_sc", "role": "shoes", "title": "Black Leather Chelsea Boots"},
            ],
        }],
    })
    weather = {
        "temp_c": 18,
        "condition": "Clear",
        "description": "Clear Sky",
        "morning_temp_c": 11,
        "temp_min_c": 8,
        "temp_max_c": 18,
    }
    with patch("app.services.stylist_scheduler_brain._get_scheduler_stylist_service", return_value=mock_service), \
         patch("app.services.stylist_scheduler_brain.get_recent_wardrobe_history", new_callable=AsyncMock, return_value=({}, [])), \
         patch("app.services.stylist_scheduler_brain.get_rotation_prioritized_closet", new_callable=AsyncMock, return_value=closet), \
         patch("app.services.stylist_scheduler_brain.update_suggested_timestamps", new_callable=AsyncMock):
        await generate_scheduled_proposals(user, weather=weather, target_date="2026-12-11")

    prompt_text = mock_service.advise.call_args.kwargs.get("user_text", "")
    assert "morning commute ~11°C" in prompt_text
    assert "daily range 8°C–18°C" in prompt_text
    assert "INDOOR SHORT-SLEEVE BASE + COMMUTE OUTERWEAR" in prompt_text


def test_no_loungewear_dress_code_and_legacy_normalization():
    """Requirement 1: 'loungewear' is eliminated from schemas/ingestion/validation and legacy DB records map to 'casual'."""
    from typing import get_args

    from app.api.v1.closet.ingestion import _OPT_DRESS_CODE_ALLOWED
    from app.models.schemas import DressCode
    from app.services.stylist_scheduler_brain import _canonical_dress_code
    from app.services.vision.validation import _VALID_DRESS_CODE, _coerce_single_garment

    assert "loungewear" not in get_args(DressCode)
    assert "loungewear" not in _OPT_DRESS_CODE_ALLOWED
    assert "loungewear" not in _VALID_DRESS_CODE

    assert _canonical_dress_code({"dress_code": "loungewear"}) == "casual"
    assert _canonical_dress_code({"dress_code": "בגדי בית"}) == "casual"

    coerced = _coerce_single_garment({
        "title": "Fleece Sweatpants",
        "category": "Bottom",
        "sub_category": "Sweatpants",
        "dress_code": "loungewear",
    })
    assert coerced["dress_code"] == "casual"


@pytest.mark.anyio
async def test_beersheba_cold_morning_blocks_capris_baseball_cap_and_hydrates_base_shirt_under_hoodie():
    """Requirements 2, 3, 5, 7: Dec 12 Be'er-Sheva (11°C morning / 9°C min / 18°C max) is cold_full winter:
    blocks capris & baseball cap, swaps in beanie + long pants, promotes legacy-Top hoodie to outerwear, and hydrates base shirt."""
    from app.services.stylist_qa_engine import evaluate_and_authorize_outfit
    from app.services.stylist_scheduler_brain import (
        _enforce_description_pairing_guardrail,
        _ensure_complete_outfit,
    )
    from app.services.thermal_comfort import assess_thermal_comfort, needs_warm_headwear

    weather = {
        "temp_c": 18,
        "morning_temp_c": 11,
        "temp_min_c": 9,
        "temp_max_c": 18,
        "condition": "Clouds",
        "description": "scattered clouds",
    }
    assessment = assess_thermal_comfort(weather, month=12)
    assert assessment is not None
    assert assessment.band == "cold_full"
    assert assessment.target_season == "winter"
    assert assessment.shorts_allowed is False
    assert needs_warm_headwear(assessment, is_rain=False) is True

    closet = [
        {
            "id": "tee-base",
            "title": "חולצת טי קצרה שחורה",
            "category": "Top",
            "sub_category": "T-Shirts",
            "sleeve_length": "short",
            "dress_code": "casual",
            "season": ["all"],
            "tags": ["עבודה"],
        },
        {
            "id": "zip-hoodie",
            "title": "מעיל קפוצ'ון שחור עם רוכסן",
            "category": "Top",  # Legacy SegFormer mis-tag in DB
            "sub_category": "Hoodie",
            "dress_code": "casual",
            "season": ["fall", "winter"],
            "tags": ["עבודה"],
        },
        {
            "id": "winter-coat",
            "title": "מעיל חורף שחור עמיד לרוח",
            "category": "Outerwear",
            "sub_category": "Coats",
            "dress_code": "casual",
            "season": ["winter"],
            "tags": ["עבודה"],
        },
        {
            "id": "capris-bad",
            "title": "Olive Striped Cargo Capris",
            "category": "Bottom",
            "sub_category": "Cargo Pants",
            "dress_code": "casual",
            "season": ["spring", "summer", "fall"],
            "tags": ["עבודה"],
        },
        {
            "id": "sweatpants-legacy",
            "title": "Dark Charcoal Fleece Pants",
            "category": "Bottom",
            "sub_category": "Sweatpants",
            "dress_code": "loungewear",  # Legacy DB value -> must normalize to casual
            "season": ["all"],
            "tags": ["עבודה"],
        },
        {
            "id": "work-boots",
            "title": "מגפי עור אפורים",
            "category": "Footwear",
            "sub_category": "Boots",
            "dress_code": "casual",
            "season": ["fall", "winter"],
            "tags": ["עבודה"],
        },
        {
            "id": "baseball-cap",
            "title": "Black Embroidered Baseball Cap",
            "category": "Accessories",
            "sub_category": "Hats",
            "dress_code": "casual",
            "season": ["all"],
            "tags": ["עבודה"],
        },
        {
            "id": "winter-beanie",
            "title": "כובע גרב צמר שחור",
            "category": "Accessories",
            "sub_category": "Hats",
            "dress_code": "casual",
            "season": ["winter"],
            "tags": [],
        },
    ]

    desc = "תמיד חולצה קצרה, לעולם לא לערבב קודי לבוש באותה תלבושת"
    bad_prop = {
        "name": "מראה שטח קז'ואל",
        "why": "מראה לעבודה.",
        "items": [
            {"closet_item_id": "zip-hoodie", "role": "top", "title": "מעיל קפוצ'ון שחור עם רוכסן"},
            {"closet_item_id": "capris-bad", "role": "bottom", "title": "Olive Striped Cargo Capris"},
            {"closet_item_id": "work-boots", "role": "shoes", "title": "מגפי עור אפורים"},
            {"closet_item_id": "baseball-cap", "role": "accessory", "title": "Black Embroidered Baseball Cap"},
        ],
    }

    _enforce_description_pairing_guardrail(
        bad_prop,
        closet,
        desc,
        style_dress_for="casual",
        is_tags_mode=True,
        weather=weather,
        month=12,
    )
    _ensure_complete_outfit(
        bad_prop,
        closet,
        weather=weather,
        style_dress_for="casual",
        user_description=desc,
        lang="he",
        month=12,
    )

    by_role: dict[str, list[str]] = {}
    for it in bad_prop["items"]:
        by_role.setdefault(it["role"], []).append(it["closet_item_id"])

    assert by_role.get("top") == ["tee-base"], f"Expected base shirt under hoodie, got {by_role}"
    assert "zip-hoodie" in (by_role.get("outerwear") or [])
    assert by_role.get("bottom") == ["sweatpants-legacy"]
    assert "capris-bad" not in {it["closet_item_id"] for it in bad_prop["items"]}
    assert "baseball-cap" not in {it["closet_item_id"] for it in bad_prop["items"]}
    assert by_role.get("accessory") == ["winter-beanie"]

    # Interactive QA engine must enforce the exact same rules on raw LLM output
    qa_payload = {
        "outfit_recommendations": [{
            "name": "Winter Casual",
            "items": [
                {"closet_item_id": "zip-hoodie", "role": "top", "name": "מעיל קפוצ'ון שחור עם רוכסן"},
                {"closet_item_id": "capris-bad", "role": "bottom", "name": "Olive Striped Cargo Capris"},
                {"closet_item_id": "work-boots", "role": "shoes", "name": "מגפי עור אפורים"},
                {"closet_item_id": "baseball-cap", "role": "accessory", "name": "Black Embroidered Baseball Cap"},
            ],
        }]
    }
    reviewed = await evaluate_and_authorize_outfit(
        user_text="לוק יומיומי לעבודה בחורף",
        advice_payload=qa_payload,
        all_closet_items=closet,
        user_profile={"sex": "male", "preferred_language": "he"},
        weather=weather,
    )
    qa_items = reviewed["outfit_recommendations"][0]["items"]
    qa_ids = {it["closet_item_id"] for it in qa_items}
    qa_roles = {it["role"] for it in qa_items}
    assert "tee-base" in qa_ids and "top" in qa_roles
    assert "zip-hoodie" in qa_ids and "outerwear" in qa_roles
    assert "capris-bad" not in qa_ids
    assert "baseball-cap" not in qa_ids
    assert "winter-beanie" in qa_ids


@pytest.mark.parametrize(
    "ow_title,ow_sub",
    [
        ("Classic Wool Overcoat", "Coats"),
        ("Chunky Crewneck Knit Sweater", "Sweaters"),
        ("Waterproof Hooded Raincoat", "Raincoat"),
        ("Lightweight Nylon Windcoat", "Windbreaker"),
        ("Casual Canvas Field Jacket", "Jackets"),
        ("Formal Charcoal Suit Jacket", "Blazer"),
        ("Navy Tailored Jacket", "Blazer"),
        ("Black Biker Leather Jacket", "Leather Jacket"),
        ("Vintage Asymmetric Motorcycle Jacket", "Moto Jacket"),
        ("Fleece Pullover Hoodie", "Hoodie"),
    ],
)
def test_all_outerwear_types_categorize_as_outerwear_and_require_base_shirt_underneath(ow_title: str, ow_sub: str):
    """Requirement 3: Every outerwear family coerces to Outerwear and always requires a base shirt ('top') underneath."""
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit
    from app.services.thermal_comfort import is_outer_or_midlayer_garment, is_true_base_top
    from app.services.vision.validation import _coerce_single_garment

    coerced = _coerce_single_garment({"title": ow_title, "category": "Top", "sub_category": ow_sub})
    assert coerced["category"] == "Outerwear", f"{ow_title} should coerce to Outerwear, got {coerced['category']}"
    assert is_outer_or_midlayer_garment(coerced) is True
    assert is_true_base_top(coerced) is False

    closet = [
        {"id": "base-shirt", "title": "White Cotton Crewneck T-Shirt", "category": "Top", "sub_category": "T-Shirts"},
        {"id": "ow-1", "title": ow_title, "category": "Top", "sub_category": ow_sub},
        {"id": "pants-1", "title": "Dark Blue Straight Jeans", "category": "Bottom", "sub_category": "Jeans"},
        {"id": "shoes-1", "title": "Black Leather Boots", "category": "Footwear", "sub_category": "Boots"},
    ]
    prop = {
        "name": "Layered Look",
        "why": "Warm.",
        "items": [
            {"closet_item_id": "ow-1", "role": "top", "title": ow_title},
            {"closet_item_id": "pants-1", "role": "bottom", "title": "Dark Blue Straight Jeans"},
            {"closet_item_id": "shoes-1", "role": "shoes", "title": "Black Leather Boots"},
        ],
    }
    _ensure_complete_outfit(
        prop,
        closet,
        weather={"temp_c": 13, "condition": "Clouds"},
        style_dress_for="casual",
        month=12,
    )
    roles_map = {it["closet_item_id"]: it["role"] for it in prop["items"]}
    assert roles_map.get("ow-1") == "outerwear"
    assert roles_map.get("base-shirt") == "top"


@pytest.mark.anyio
async def test_fullbody_abaya_galabiya_kurta_requires_base_layer_unless_wool():
    """Requirement 4: Abaya, galabiya, and kurta dresses get a base shirt/thermal layer underneath unless made of wool."""
    from app.services.stylist_qa_engine import evaluate_and_authorize_outfit
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit
    from app.services.thermal_comfort import fullbody_requires_base_layer

    cotton_abaya = {"id": "abaya-c", "title": "Black Crepe Abaya", "category": "Dress", "material": "Polyester"}
    linen_galabiya = {"id": "gal-l", "title": "Embroidered Cotton Galabiya", "category": "Dress", "material": "Cotton"}
    silk_kurta_dress = {"id": "kurta-d", "title": "Long Silk Kurta Dress", "category": "Dress", "material": "Silk"}
    wool_abaya = {
        "id": "abaya-w",
        "title": "Heavy Merino Wool Winter Abaya",
        "category": "Dress",
        "fabric_materials": [{"name": "Merino Wool", "pct": 100}],
    }

    assert fullbody_requires_base_layer(cotton_abaya) is True
    assert fullbody_requires_base_layer(linen_galabiya) is True
    assert fullbody_requires_base_layer(silk_kurta_dress) is True
    assert fullbody_requires_base_layer(wool_abaya) is False

    base_closet = [
        {"id": "thermal-tee", "title": "Long-Sleeve Cotton Thermal Undershirt", "category": "Top", "gender": "female"},
        {"id": "flats", "title": "Black Leather Flats", "category": "Footwear", "gender": "female"},
    ]

    # Non-wool abaya -> base shirt hydrated in both scheduler brain & QA engine
    prop_non_wool = {
        "name": "Modest Traditional Look",
        "why": "Graceful.",
        "items": [
            {"closet_item_id": "abaya-c", "role": "dress", "title": "Black Crepe Abaya"},
            {"closet_item_id": "flats", "role": "shoes", "title": "Black Leather Flats"},
        ],
    }
    _ensure_complete_outfit(prop_non_wool, [cotton_abaya, *base_closet], weather={"temp_c": 16, "condition": "Clear"}, month=12)
    assert {it["role"] for it in prop_non_wool["items"]} >= {"top", "dress", "shoes"}

    qa_reviewed = await evaluate_and_authorize_outfit(
        user_text="Traditional modest outfit",
        advice_payload={"outfit_recommendations": [{"name": "Abaya Look", "items": [
            {"closet_item_id": "abaya-c", "role": "dress", "name": "Black Crepe Abaya"},
            {"closet_item_id": "flats", "role": "shoes", "name": "Black Leather Flats"},
        ]}]},
        all_closet_items=[cotton_abaya, *base_closet],
        user_profile={"sex": "female"},
    )
    assert "top" in {it["role"] for it in qa_reviewed["outfit_recommendations"][0]["items"]}

    # Wool abaya -> thermally self-insulating, does NOT force an extra shirt underneath
    prop_wool = {
        "name": "Wool Abaya Look",
        "why": "Warm wool.",
        "items": [
            {"closet_item_id": "abaya-w", "role": "dress", "title": "Heavy Merino Wool Winter Abaya"},
            {"closet_item_id": "flats", "role": "shoes", "title": "Black Leather Flats"},
        ],
    }
    _ensure_complete_outfit(prop_wool, [wool_abaya, *base_closet], weather={"temp_c": 20, "condition": "Clear"}, month=4)
    assert "top" not in {it["role"] for it in prop_wool["items"]}


def test_capris_and_summer_hats_never_classified_as_all_seasons_or_winter():
    """Requirement 5: Capris and summer sun/baseball caps never retain 'all' or 'winter' seasons."""
    from app.services.stylist_qa_engine import is_shorts_garment
    from app.services.vision.validation import _coerce_single_garment

    for capri_title, capri_lang in (
        ("Olive Striped Cargo Capris", "en"),
        ("Cotton 3/4 Length Pants", "en"),
        ("מכנסי קפרי דגמ\"ח", "he"),
        ("Pantacourt en coton", "fr"),
        ("Damen Caprihose", "de"),
        ("Капри из хлопка", "ru"),
        ("七分裤", "zh"),
        ("カプリパンツ", "ja"),
    ):
        doc = _coerce_single_garment({
            "title": capri_title,
            "category": "Bottom",
            "sub_category": "Pants",
            "season": ["all", "winter"],
        }, language=capri_lang)
        assert "all" not in doc["season"], f"{capri_title} kept 'all': {doc['season']}"
        assert "winter" not in doc["season"], f"{capri_title} kept 'winter': {doc['season']}"
        assert is_shorts_garment(doc) is True, f"{capri_title} must be detected by is_shorts_garment"

    for hat_title, hat_lang in (
        ("Black Embroidered Baseball Cap", "en"),
        ("כובע מצחייה שחור", "he"),
        ("Wide Brim Straw Sun Hat", "en"),
        ("Black Paisley Bandana", "en"),
        ("בנדנה שחורה", "he"),
        ("バンダナ", "ja"),
    ):
        hat_doc = _coerce_single_garment({
            "title": hat_title,
            "category": "Accessories",
            "sub_category": "Headwear",
            "season": ["all", "winter"],
        }, language=hat_lang)
        assert "all" not in hat_doc["season"], f"{hat_title} kept 'all': {hat_doc['season']}"
        assert "winter" not in hat_doc["season"], f"{hat_title} kept 'winter': {hat_doc['season']}"


def test_13_language_mourning_and_ritual_accuracy_without_false_positives():
    """Requirement 6: Mourning/funeral detection works in all 13 DressApp languages with zero false positives."""
    from app.services.fashion_rules_rag import is_mourning_or_funeral_context, retrieve_fashion_axioms

    mourning_queries_13l = {
        "en": "What should I wear to a funeral and condolence visit?",
        "he": "מה ללבוש ללוויה וביקור ניחום אבלים בשבעה?",
        "ar": "ماذا أرتدي لحضور جنازة وبيت عزاء؟",
        "es": "Ropa adecuada para un funeral y dar el pésame",
        "fr": "Tenue appropriée pour un enterrement et des funérailles",
        "de": "Passende Kleidung für eine Beerdigung und Trauerfeier",
        "it": "Cosa indossare per un funerale e condoglianze",
        "pt": "Roupa adequada para um velório e funeral",
        "nl": "Wat draag ik naar een begrafenis en uitvaart?",
        "ru": "Что надеть на похороны и траурную церемонию",
        "zh": "参加葬礼和追悼会应该穿什么衣服",
        "ja": "お葬式とお通夜に着ていく服装",
        "hi": "अंतिम संस्कार और शोक सभा के लिए कपड़े",
    }
    for lang_code, query in mourning_queries_13l.items():
        assert is_mourning_or_funeral_context(query) is True, f"Failed mourning detection for {lang_code}: {query}"
        axioms = retrieve_fashion_axioms(user_text=query, top_k=6)
        axiom_ids = {ax.id for ax in axioms}
        assert axiom_ids & {
            "rule_cultural_mourning_shiva",
            "rule_cultural_east_asian_funeral",
            "rule_cultural_hindu_antyeshti",
        }, f"No mourning axiom retrieved for {lang_code}: {axiom_ids}"

    false_positive_phrases = [
        "אבל אני עובד בבאר שבע בחולצה קצרה",
        "נסיעה למשמר השבעה לעבודה",
        "עבדתי קשה היום בעבודה",
        "חולצה עם חגורה שחורה לעבודה",
        "Schwarzes Kleid für das Büro",
        "Casual outfit for a massage appointment",
    ]
    ritual_rule_ids = {
        "rule_cultural_mourning_shiva",
        "rule_cultural_east_asian_funeral",
        "rule_cultural_hindu_antyeshti_mourning",
        "rule_cultural_jewish_shabbat_yomtov",
        "rule_cultural_eid_festive_etiquette",
        "rule_cultural_christian_church_mass",
        "rule_modesty_religious",
    }
    for phrase in false_positive_phrases:
        assert is_mourning_or_funeral_context(phrase) is False, f"False mourning trigger on: {phrase}"
        axioms = retrieve_fashion_axioms(user_text=phrase, top_k=6)
        fired_rituals = {ax.id for ax in axioms} & ritual_rule_ids
        assert not fired_rituals, f"False ritual trigger {fired_rituals} on everyday phrase: {phrase}"


@pytest.mark.anyio
async def test_winter_acclimatization_and_bandana_excluded_from_prioritized_closet():
    """Winter month acclimatization triggers 'winter' even without morning_temp_c, excludes bandanas/baseball caps,
    and quota slicing never truncates warm beanies out of get_rotation_prioritized_closet."""
    from unittest.mock import MagicMock, patch

    from app.services.stylist_scheduler_brain import get_rotation_prioritized_closet
    from app.services.thermal_comfort import assess_thermal_comfort, is_non_warm_headwear

    w_clear_16 = assess_thermal_comfort({"temp_c": 16, "condition": "Clear"}, month=12)
    assert w_clear_16 is not None
    assert w_clear_16.acclimatization == "winter"
    assert w_clear_16.target_season == "winter"

    # Build a realistic large closet (20 tops, 20 bottoms, 10 shoes, 6 outerwear, tagged bandana + cap, untagged beanies)
    closet: list[dict[str, Any]] = []
    for i in range(20):
        closet.append({"id": f"top-{i}", "title": f"Long-Sleeve Work Shirt {i}", "category": "Top", "dress_code": "casual", "season": ["all"], "tags": ["עבודה"]})
        closet.append({"id": f"bot-{i}", "title": f"Straight Work Jeans {i}", "category": "Bottom", "dress_code": "casual", "season": ["all"], "tags": ["עבודה"]})
    for i in range(10):
        closet.append({"id": f"shoe-{i}", "title": f"Leather Work Boots {i}", "category": "Footwear", "dress_code": "casual", "season": ["fall", "winter"], "tags": ["עבודה"]})
    for i in range(6):
        closet.append({"id": f"ow-{i}", "title": f"Warm Rain Jacket {i}", "category": "Outerwear", "dress_code": "casual", "season": ["fall", "winter"], "tags": ["עבודה"]})
    closet.append({"id": "bandana-1", "title": "Black Paisley Bandana", "category": "Accessories", "sub_category": "Headwear", "item_type": "Bandana", "dress_code": "casual", "season": ["all"], "tags": ["עבודה"]})
    closet.append({"id": "cap-1", "title": "Black Embroidered Baseball Cap", "category": "Accessories", "sub_category": "Headwear", "item_type": "Baseball Cap", "dress_code": "casual", "season": ["all"], "tags": ["עבודה"]})
    closet.append({"id": "beanie-1", "title": "Black Knit Cuffed Beanie", "category": "Accessories", "sub_category": "Headwear", "item_type": "Beanie", "dress_code": "casual", "season": ["fall", "winter"], "tags": []})
    closet.append({"id": "beanie-2", "title": "Grey Knit Rebel Beanie", "category": "Accessories", "sub_category": "Headwear", "item_type": "Beanie", "dress_code": "casual", "season": ["fall", "winter"], "tags": []})

    assert is_non_warm_headwear(closet[-4]) is True

    class _FakeCursor:
        def __init__(self, docs):
            self._docs = list(docs)
        def __aiter__(self):
            async def _gen():
                for d in self._docs:
                    yield d
            return _gen()

    fake_db = MagicMock()
    fake_db.closet_items.find.side_effect = lambda q, *a, **kw: _FakeCursor(
        [] if q.get("group_role") == "member" else closet
    )
    fake_db.daily_proposals.find.return_value = _FakeCursor([])
    fake_db.outfits.find.return_value = _FakeCursor([])

    with patch("app.services.stylist_scheduler_brain.get_db", return_value=fake_db):
        picked = await get_rotation_prioritized_closet(
            user_id="u_test",
            limit=50,
            style_dress_for="עבודה",
            weather={"temp_c": 16, "morning_temp_c": 11, "temp_min_c": 9, "temp_max_c": 16, "condition": "Clear"},
            filter_tags=["עבודה"],
            is_tags_filter=True,
            user_gender="male",
            target_date="2026-12-13",
        )

    picked_ids = {p["id"] for p in picked}
    assert "bandana-1" not in picked_ids
    assert "cap-1" not in picked_ids
    assert "beanie-1" in picked_ids or "beanie-2" in picked_ids


def test_three_layer_terminology_canonicalization_and_classification():
    """Verify Base Layer, Mid Layer, and Outer Layer / Shell normalize cleanly across services while preserving legacy compatibility."""
    from app.services.canonical import canonicalize_category
    from app.services.stylist_scheduler_brain import norm_category
    from app.services.stylist_qa_engine import ROLE_ALLOWED_CATEGORIES
    from app.services.thermal_comfort import (
        is_midlayer_outerwear,
        is_outer_or_midlayer_garment,
        is_true_base_top,
    )

    assert canonicalize_category("Base Layer") == "Base Layer"
    assert canonicalize_category("base_layer") == "Base Layer"
    assert canonicalize_category("שכבת בסיס") == "Base Layer"
    assert canonicalize_category("Mid Layer") == "Mid Layer"
    assert canonicalize_category("mid_layer") == "Mid Layer"
    assert canonicalize_category("שכבת ביניים") == "Mid Layer"
    assert canonicalize_category("Outer Layer / Shell") == "Outer Layer / Shell"
    assert canonicalize_category("outer_layer") == "Outer Layer / Shell"
    assert canonicalize_category("שכבה חיצונית / מעטפת") == "Outer Layer / Shell"

    # Legacy DB/test canonical outputs remain intact
    assert canonicalize_category("outerwear") == "Outerwear"
    assert canonicalize_category("חלק עליון") == "Top"

    # Planner slot normalization routes 3 layers to canonical internal slots
    assert norm_category("Base Layer") == "top"
    assert norm_category("שכבת בסיס") == "top"
    assert norm_category("Mid Layer") == "outerwear"
    assert norm_category("שכבת ביניים") == "outerwear"
    assert norm_category("Outer Layer / Shell") == "outerwear"
    assert norm_category("שכבה חיצונית / מעטפת") == "outerwear"

    base_tee = {"category": "Base Layer", "title": "White Cotton Crew T-Shirt"}
    mid_hoodie = {"category": "Mid Layer", "title": "Heather Fleece Hoodie"}
    shell_jacket = {"category": "Outer Layer / Shell", "title": "Waterproof Shell Coat"}

    assert is_true_base_top(base_tee) is True
    assert is_outer_or_midlayer_garment(base_tee) is False
    assert is_midlayer_outerwear(mid_hoodie) is True
    assert is_outer_or_midlayer_garment(mid_hoodie) is True
    assert is_outer_or_midlayer_garment(shell_jacket) is True
    assert is_midlayer_outerwear(shell_jacket) is False

    assert "base layer" in ROLE_ALLOWED_CATEGORIES["top"]
    assert "mid layer" in ROLE_ALLOWED_CATEGORIES["outerwear"]
    assert "outer layer / shell" in ROLE_ALLOWED_CATEGORIES["outerwear"]


@pytest.mark.anyio
async def test_winter_tagged_baseball_flat_and_newsboy_caps_allowed_and_suggested_in_winter():
    """Baseball caps, flat caps, and newsboy caps with 'winter' in ItemDetails seasons must be allowed and suggested in winter."""
    from unittest.mock import MagicMock, patch
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics
    from app.services.stylist_qa_engine import evaluate_and_authorize_outfit
    from app.services.stylist_scheduler_brain import _ensure_complete_outfit, get_rotation_prioritized_closet
    from app.services.thermal_comfort import (
        assess_thermal_comfort,
        is_item_seasonally_allowed,
        is_non_warm_headwear,
        is_warm_headwear,
        is_winter_eligible_headwear,
        is_winter_style_cap,
        score_item_thermal_preference,
    )

    winter_weather = {"temp_c": 11, "morning_temp_c": 8, "temp_min_c": 7, "temp_max_c": 12, "condition": "Clear"}
    hot_weather = {"temp_c": 29, "condition": "Clear"}
    w_assess = assess_thermal_comfort(winter_weather, month=12)
    h_assess = assess_thermal_comfort(hot_weather, month=7)

    baseball_winter = {
        "id": "cap-bb-win",
        "title": "Black Embroidered Baseball Cap",
        "category": "Accessories",
        "sub_category": "Baseball Cap",
        "season": ["spring", "summer", "fall", "winter"],
        "dress_code": "casual",
    }
    flatcap_winter = {
        "id": "cap-flat-win",
        "title": "Charcoal Tweed Flat Cap",
        "category": "Accessories",
        "sub_category": "Hats",
        "season": ["fall", "winter"],
        "dress_code": "casual",
    }
    newsboy_winter = {
        "id": "cap-nb-win",
        "title": "כובע קסקט אפור",
        "category": "Accessories",
        "sub_category": "Newsboy Cap",
        "season": ["winter"],
        "dress_code": "casual",
    }
    baseball_summer_only = {
        "id": "cap-bb-sum",
        "title": "Blue Cotton Baseball Cap",
        "category": "Accessories",
        "sub_category": "Baseball Cap",
        "season": ["spring", "summer", "fall"],
        "dress_code": "casual",
    }
    straw_with_winter = {
        "id": "hat-straw",
        "title": "Wide Brim Straw Sun Hat",
        "category": "Accessories",
        "sub_category": "Hats",
        "season": ["winter", "summer"],
    }

    for item in (baseball_winter, flatcap_winter, newsboy_winter):
        assert is_winter_style_cap(item) is True, item["id"]
        assert is_winter_eligible_headwear(item) is True, item["id"]
        assert is_non_warm_headwear(item) is False, item["id"]
        assert is_item_seasonally_allowed(item, "winter", w_assess, is_rain=False) is True, item["id"]
        pen, bonus = score_item_thermal_preference(item, "accessory", w_assess, needs_layering=True, is_rain=False)
        assert pen == 0 and bonus == 40, item["id"]

    # Year-round baseball cap (spring+summer+fall+winter) remains non-heavy so summer is still allowed
    assert is_warm_headwear(baseball_winter) is False
    assert is_item_seasonally_allowed(baseball_winter, "summer", h_assess, is_rain=False) is True

    # Baseball cap without 'winter', plus straw sun hats even with 'winter', remain disallowed in cold weather
    assert is_non_warm_headwear(baseball_summer_only) is True
    assert is_item_seasonally_allowed(baseball_summer_only, "winter", w_assess, is_rain=False) is False
    assert is_non_warm_headwear(straw_with_winter) is True
    assert is_item_seasonally_allowed(straw_with_winter, "winter", w_assess, is_rain=False) is False

    # End-to-end aesthetic evaluation, _ensure_complete_outfit, prioritized closet, and QA preserve winter-season caps
    shirt = {"id": "top-1", "title": "Long-Sleeve Cotton Shirt", "category": "Top", "dress_code": "casual", "season": ["fall", "winter"]}
    jacket = {"id": "ow-1", "title": "Canvas Field Jacket", "category": "Outerwear", "dress_code": "casual", "season": ["fall", "winter"]}
    pants = {"id": "bot-1", "title": "Dark Straight Jeans", "category": "Bottom", "dress_code": "casual", "season": ["all"]}
    boots = {"id": "shoe-1", "title": "Brown Leather Boots", "category": "Footwear", "dress_code": "casual", "season": ["fall", "winter"]}
    closet = [shirt, jacket, pants, boots, baseball_winter, flatcap_winter, newsboy_winter]

    eval_res = evaluate_outfit_aesthetics(
        [shirt, jacket, pants, boots, flatcap_winter],
        user_profile={"sex": "male"},
        weather=winter_weather,
        occasion="casual",
    )
    assert not any(iss["title"] == "Summer Hat Unsuitable for Cold Weather" for iss in eval_res["issues"])

    prop = {
        "name": "Winter Style Cap Look",
        "items": [
            {"closet_item_id": "top-1", "role": "top", "title": shirt["title"]},
            {"closet_item_id": "ow-1", "role": "outerwear", "title": jacket["title"]},
            {"closet_item_id": "bot-1", "role": "bottom", "title": pants["title"]},
            {"closet_item_id": "shoe-1", "role": "shoes", "title": boots["title"]},
            {"closet_item_id": "cap-bb-win", "role": "accessory", "title": baseball_winter["title"]},
        ],
    }
    _ensure_complete_outfit(prop, closet, weather=winter_weather, style_dress_for="casual", month=12)
    assert "cap-bb-win" in {it["closet_item_id"] for it in prop["items"]}

    class _FakeCursor:
        def __init__(self, docs):
            self._docs = list(docs)
        def __aiter__(self):
            async def _gen():
                for d in self._docs:
                    yield d
            return _gen()

    fake_db = MagicMock()
    fake_db.closet_items.find.side_effect = lambda q, *a, **kw: _FakeCursor(
        [] if q.get("group_role") == "member" else closet
    )
    fake_db.daily_proposals.find.return_value = _FakeCursor([])
    fake_db.outfits.find.return_value = _FakeCursor([])
    with patch("app.services.stylist_scheduler_brain.get_db", return_value=fake_db):
        picked = await get_rotation_prioritized_closet(
            user_id="u_cap_win",
            limit=40,
            style_dress_for="casual",
            weather=winter_weather,
            user_gender="male",
            target_date="2026-12-16",
        )
    picked_ids = {p["id"] for p in picked}
    assert {"cap-bb-win", "cap-flat-win", "cap-nb-win"} & picked_ids

    qa_res = await evaluate_and_authorize_outfit(
        user_text="casual winter look",
        advice_payload={"outfit_recommendations": [prop]},
        all_closet_items=closet,
        user_profile={"sex": "male", "preferred_language": "en"},
        weather=winter_weather,
    )
    assert "cap-bb-win" in {it["closet_item_id"] for it in qa_res["outfit_recommendations"][0]["items"]}





