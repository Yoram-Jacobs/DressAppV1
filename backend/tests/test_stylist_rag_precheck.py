import pytest

from app.services.fashion_rules_rag import retrieve_fashion_axioms
from app.services.stylist_qa_engine import evaluate_and_authorize_outfit


@pytest.mark.asyncio
async def test_rag_retrieves_odd_jacket_rule_for_generic_hebrew_prompt_with_suit_jacket():
    user_profile = {"sex": "male", "preferred_language": "he"}
    closet = [
        {
            "id": "ow-suit",
            "title": "Tailored Navy Suit Jacket",
            "category": "outerwear",
            "sub_category": "suit jacket",
            "color": "navy",
            "colors": [{"name": "navy", "pct": 100}],
            "material": "wool",
            "dress_code": "formal",
        },
        {
            "id": "bt-chinos",
            "title": "Beige Casual Chinos",
            "category": "bottom",
            "sub_category": "chinos",
            "color": "beige",
            "colors": [{"name": "beige", "pct": 100}],
            "dress_code": "casual",
        },
    ]
    axioms = retrieve_fashion_axioms(
        user_profile=user_profile,
        weather={"temperature_c": 22, "condition": "partly cloudy"},
        user_text="בחירת לבוש לפעילות מחר",
        closet_summary=closet,
        top_k=8,
    )
    axiom_ids = [ax.id for ax in axioms]
    assert "rule_men_style_odd_jacket_separates_contrast" in axiom_ids


@pytest.mark.asyncio
async def test_evaluate_and_authorize_outfit_repairs_orphaned_suit_jacket():
    closet = [
        {
            "id": "top-white-shirt",
            "title": "White Oxford Shirt",
            "name": "White Oxford Shirt",
            "category": "top",
            "sub_category": "shirt",
            "color": "white",
            "colors": [{"name": "white", "pct": 100}],
            "material": "cotton",
            "dress_code": "smart casual",
        },
        {
            "id": "bt-chinos",
            "title": "Khaki Cotton Chinos",
            "name": "Khaki Cotton Chinos",
            "category": "bottom",
            "sub_category": "chinos",
            "color": "beige",
            "colors": [{"name": "beige", "pct": 100}],
            "material": "cotton",
            "dress_code": "casual",
        },
        {
            "id": "ow-suit",
            "title": "Tailored Navy Suit Jacket",
            "name": "Tailored Navy Suit Jacket",
            "category": "outerwear",
            "sub_category": "suit jacket",
            "color": "navy",
            "colors": [{"name": "navy", "pct": 100}],
            "material": "wool",
            "dress_code": "business",
        },
        {
            "id": "ow-cardigan",
            "title": "Grey Cotton Cardigan",
            "name": "Grey Cotton Cardigan",
            "category": "outerwear",
            "sub_category": "cardigan",
            "color": "grey",
            "colors": [{"name": "grey", "pct": 100}],
            "material": "cotton",
            "dress_code": "smart casual",
        },
        {
            "id": "sh-loafers",
            "title": "Brown Leather Loafers",
            "name": "Brown Leather Loafers",
            "category": "shoes",
            "sub_category": "loafers",
            "color": "brown",
            "colors": [{"name": "brown", "pct": 100}],
            "material": "leather",
            "dress_code": "smart casual",
        },
    ]
    advice = {
        "outfit_recommendations": [
            {
                "name": "Smart Casual Tomorrow",
                "why": "Tailored Navy Suit Jacket over Khaki Cotton Chinos with White Oxford Shirt.",
                "items": [
                    {"role": "top", "name": "White Oxford Shirt", "closet_item_id": "top-white-shirt"},
                    {"role": "bottom", "name": "Khaki Cotton Chinos", "closet_item_id": "bt-chinos"},
                    {"role": "outerwear", "name": "Tailored Navy Suit Jacket", "closet_item_id": "ow-suit"},
                    {"role": "shoes", "name": "Brown Leather Loafers", "closet_item_id": "sh-loafers"},
                ],
            }
        ],
        "reasoning_summary": "A sharp smart casual outfit with Tailored Navy Suit Jacket.",
        "spoken_reply": "Here is your outfit for tomorrow.",
        "shopping_suggestions": [],
        "do_dont": [],
    }

    result = await evaluate_and_authorize_outfit(
        user_text="What should I wear tomorrow?",
        advice_payload=advice,
        all_closet_items=closet,
        user_profile={"sex": "male", "preferred_language": "en"},
        weather={"temperature_c": 22, "condition": "clear"},
    )
    rec = result["outfit_recommendations"][0]
    ev = rec.get("aesthetic_evaluation")
    assert ev is not None
    assert ev["is_aesthetic_pass"] is True
    assert ev["issues"] == []
    final_ids = {it["closet_item_id"] for it in rec["items"]}
    assert "ow-suit" not in final_ids
    assert "tailored navy suit jacket" not in str(rec.get("why") or "").lower()


@pytest.mark.asyncio
async def test_evaluate_and_authorize_outfit_keeps_clean_outfit_unchanged():
    closet = [
        {
            "id": "top-tee",
            "title": "White Cotton Crewneck Tee",
            "name": "White Cotton Crewneck Tee",
            "category": "top",
            "sub_category": "t-shirt",
            "color": "white",
            "colors": [{"name": "white", "pct": 100}],
            "material": "cotton",
            "dress_code": "casual",
        },
        {
            "id": "bt-chinos",
            "title": "Navy Cotton Chinos",
            "name": "Navy Cotton Chinos",
            "category": "bottom",
            "sub_category": "chinos",
            "color": "navy",
            "colors": [{"name": "navy", "pct": 100}],
            "material": "cotton",
            "dress_code": "casual",
        },
        {
            "id": "sh-sneakers",
            "title": "White Leather Sneakers",
            "name": "White Leather Sneakers",
            "category": "shoes",
            "sub_category": "sneakers",
            "color": "white",
            "colors": [{"name": "white", "pct": 100}],
            "material": "leather",
            "dress_code": "casual",
        },
    ]
    advice = {
        "outfit_recommendations": [
            {
                "name": "Crisp Weekend Casual",
                "why": "White Cotton Crewneck Tee paired with Navy Cotton Chinos and White Leather Sneakers.",
                "items": [
                    {"role": "top", "name": "White Cotton Crewneck Tee", "closet_item_id": "top-tee"},
                    {"role": "bottom", "name": "Navy Cotton Chinos", "closet_item_id": "bt-chinos"},
                    {"role": "shoes", "name": "White Leather Sneakers", "closet_item_id": "sh-sneakers"},
                ],
            }
        ],
        "reasoning_summary": "A clean and balanced weekend look.",
        "spoken_reply": "Enjoy this clean casual look.",
        "shopping_suggestions": [],
        "do_dont": [],
    }

    result = await evaluate_and_authorize_outfit(
        user_text="casual weekend outfit",
        advice_payload=advice,
        all_closet_items=closet,
        user_profile={"sex": "male", "preferred_language": "en"},
        weather={"temperature_c": 23, "condition": "sunny"},
    )
    rec = result["outfit_recommendations"][0]
    ev = rec.get("aesthetic_evaluation")
    assert ev is not None
    assert ev["is_aesthetic_pass"] is True
    assert ev["issues"] == []
    assert {it["closet_item_id"] for it in rec["items"]} == {"top-tee", "bt-chinos", "sh-sneakers"}


def test_user_exclusions_extract_hebrew_workwear_and_tailored_jackets():
    from app.services.garment_scoring import extract_excluded_concepts, filter_items_by_user_exclusions

    prompt = (
        "מצא לבוש יומיומי מתאים לפעילות שלי מחר, לא בגדי עבודה ולא ג'קטים מחויטים, "
        "מכיוון שעלה לנסוע ברכבת ולרכב על קורקינט חשמלי."
    )
    concepts = extract_excluded_concepts(prompt)
    assert "workwear" in concepts
    assert "tailored_jacket" in concepts
    assert "blazer" not in concepts  # generic jacket/coat must not be excluded

    items = [
        {"id": "ow-blazer", "title": "Grey Single-Breasted Blazer", "category": "outerwear", "dress_code": "business"},
        {"id": "bt-work", "title": "Work Safety Pants", "category": "bottom", "tags": ["workwear"]},
        {"id": "ow-hoodie", "title": "Grey and Navy Zip Hoodie", "category": "outerwear", "dress_code": "casual"},
        {"id": "ow-wind", "title": "Black Windbreaker Jacket", "category": "outerwear", "dress_code": "casual"},
        {"id": "top-tee", "title": "Black Long-Sleeve Graphic Tee", "category": "top", "dress_code": "casual"},
        {"id": "bt-jeans", "title": "Dark Blue Jeans", "category": "bottom", "dress_code": "casual"},
    ]
    kept, removed = filter_items_by_user_exclusions(items, prompt)
    kept_ids = {i["id"] for i in kept}
    removed_ids = {i["id"] for i in removed}
    assert removed_ids == {"ow-blazer", "bt-work"}
    assert kept_ids == {"ow-hoodie", "ow-wind", "top-tee", "bt-jeans"}


def test_evaluate_outfit_aesthetics_flags_mixed_dress_codes_and_casual_tailored():
    from app.services.outfit_aesthetics import evaluate_outfit_aesthetics

    prompt = (
        "מצא לבוש יומיומי מתאים לפעילות שלי מחר, לא בגדי עבודה ולא ג'קטים מחויטים, "
        "מכיוון שעלה לנסוע ברכבת ולרכב על קורקינט חשמלי."
    )
    outfit = [
        {"id": "ow-blazer", "title": "Grey Single-Breasted Blazer", "category": "outerwear", "role": "outerwear", "color": "grey", "dress_code": "business"},
        {"id": "bt-trousers", "title": "Classic Black Flat-Front Trousers", "category": "bottom", "role": "bottom", "color": "black", "dress_code": "business"},
        {"id": "top-tee", "title": "Black Long-Sleeve Graphic Tee", "category": "top", "role": "top", "color": "black", "dress_code": "casual"},
        {"id": "sh-boots", "title": "Grey Leather Boots", "category": "shoes", "role": "shoes", "color": "grey", "dress_code": "casual"},
    ]
    ev = evaluate_outfit_aesthetics(outfit, user_profile={"sex": "male"}, occasion=prompt)
    codes = {i["code"] for i in ev["issues"]}
    assert "event_dresscode_mismatch" in codes
    assert ev["is_aesthetic_pass"] is False


@pytest.mark.asyncio
async def test_evaluate_and_authorize_outfit_enforces_hebrew_exclusions_and_uniform_casual():
    prompt = (
        "מצא לבוש יומיומי מתאים לפעילות שלי מחר, לא בגדי עבודה ולא ג'קטים מחויטים, "
        "מכיוון שעלה לנסוע ברכבת ולרכב על קורקינט חשמלי."
    )
    closet = [
        {"id": "ow-blazer", "title": "Grey Single-Breasted Blazer", "name": "Grey Single-Breasted Blazer", "category": "outerwear", "sub_category": "blazer", "color": "grey", "colors": [{"name": "grey", "pct": 100}], "dress_code": "business"},
        {"id": "bt-trousers", "title": "Classic Black Flat-Front Trousers", "name": "Classic Black Flat-Front Trousers", "category": "bottom", "sub_category": "trousers", "color": "black", "colors": [{"name": "black", "pct": 100}], "dress_code": "business"},
        {"id": "bt-jeans", "title": "Dark Charcoal Casual Jeans", "name": "Dark Charcoal Casual Jeans", "category": "bottom", "sub_category": "jeans", "color": "charcoal", "colors": [{"name": "charcoal", "pct": 100}], "dress_code": "casual"},
        {"id": "top-tee", "title": "Black Long-Sleeve Graphic Tee", "name": "Black Long-Sleeve Graphic Tee", "category": "top", "sub_category": "t-shirt", "color": "black", "colors": [{"name": "black", "pct": 100}], "dress_code": "casual"},
        {"id": "sh-boots", "title": "Grey Leather Boots", "name": "Grey Leather Boots", "category": "shoes", "sub_category": "boots", "color": "grey", "colors": [{"name": "grey", "pct": 100}], "dress_code": "casual"},
        {"id": "bt-work", "title": "Work Safety Pants", "name": "Work Safety Pants", "category": "bottom", "tags": ["workwear"], "color": "navy", "colors": [{"name": "navy", "pct": 100}], "dress_code": "casual"},
    ]
    advice = {
        "outfit_recommendations": [
            {
                "name": "Casual Commute",
                "why": "Comfortable look with Grey Single-Breasted Blazer and Classic Black Flat-Front Trousers.",
                "items": [
                    {"role": "outerwear", "name": "Grey Single-Breasted Blazer", "closet_item_id": "ow-blazer"},
                    {"role": "top", "name": "Black Long-Sleeve Graphic Tee", "closet_item_id": "top-tee"},
                    {"role": "bottom", "name": "Classic Black Flat-Front Trousers", "closet_item_id": "bt-trousers"},
                    {"role": "shoes", "name": "Grey Leather Boots", "closet_item_id": "sh-boots"},
                ],
            }
        ],
        "reasoning_summary": "A casual outfit for riding your scooter tomorrow.",
        "spoken_reply": "Here is your casual commute outfit.",
        "shopping_suggestions": [],
        "do_dont": [],
    }
    res = await evaluate_and_authorize_outfit(
        user_text=prompt,
        advice_payload=advice,
        all_closet_items=closet,
        user_profile={"sex": "male", "preferred_language": "he"},
        weather={"temperature_c": 22, "condition": "partly cloudy"},
    )
    rec = res["outfit_recommendations"][0]
    final_ids = {it["closet_item_id"] for it in rec["items"]}
    assert "ow-blazer" not in final_ids
    assert "bt-work" not in final_ids
    assert "bt-trousers" not in final_ids
    assert "bt-jeans" in final_ids
    assert rec["aesthetic_evaluation"]["is_aesthetic_pass"] is True
    assert rec["aesthetic_evaluation"]["issues"] == []


def test_repair_drops_clashing_necktie_on_casual_tee_and_jeans():
    from app.services.calendar_service import CalendarService
    from app.services.outfit_aesthetics import repair_outfit_aesthetics

    assert CalendarService.infer_formality("23.12.26's birthday") == "casual"

    tee = {
        "id": "tee-1",
        "title": "Black Graphic Crew-Neck T-Shirt",
        "category": "Top",
        "sub_category": "T-Shirt",
        "color": "Black",
        "dress_code": "Casual",
    }
    jeans = {
        "id": "jeans-1",
        "title": "Faded Charcoal Denim Jeans",
        "category": "Bottom",
        "sub_category": "Jeans",
        "color": "Charcoal",
        "dress_code": "Casual",
    }
    boots = {
        "id": "boots-1",
        "title": "Grey Leather Boots",
        "category": "Footwear",
        "sub_category": "Boots",
        "color": "Grey",
        "dress_code": "Casual",
    }
    tie = {
        "id": "tie-1",
        "title": "Ribbed Purple Silk Necktie",
        "category": "Accessories",
        "sub_category": "Necktie",
        "color": "Purple",
        "dress_code": "Formal",
        "role": "necktie",
    }
    repaired, evaluation = repair_outfit_aesthetics(
        [tee, jeans, boots, tie],
        [tee, jeans, boots, tie],
        user_profile={"sex": "male"},
        occasion="casual daily wear with jeans",
        user_description="לבוש יומיומי נעים ונוח לפעילות מחר הכולל מכנסי ג'ינס",
        require_zero_issues=True,
    )
    ids = {str(it.get("id") or it.get("closet_item_id")) for it in repaired}
    assert "tie-1" not in ids
    assert evaluation["is_aesthetic_pass"] is True

