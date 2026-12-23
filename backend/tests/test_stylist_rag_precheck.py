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
