import pytest

from app.services import marketplace_search, stylist_widen


def test_dress_tier_code_shirt_do_not_trigger_dress_gap():
    advice = {
        "reasoning_summary": (
            "For your evening reservation at the Sifriya, we are aiming for a Smart Casual dress tier. "
            "Pair a dress shirt with flat-front trousers and dress shoes."
        ),
        "spoken_reply": "Remember the smart casual dress code.",
        "outfit_recommendations": [],
        "shopping_suggestions": [],
    }
    cats = stylist_widen._all_referenced_categories(advice, "Setup an outfit for the Sifriya reservation")
    assert "dress" not in cats
    assert "top" in cats
    assert "bottom" in cats
    assert "shoes" in cats


def test_actual_dress_mention_still_detected():
    advice = {"reasoning_summary": "A midi silk dress would look elegant for the dinner."}
    cats = stylist_widen._all_referenced_categories(advice, "What should I wear to dinner?")
    assert "dress" in cats


@pytest.mark.asyncio
async def test_widen_suppresses_dress_gap_for_male_user(monkeypatch):
    captured_gaps = []

    async def _fake_suggest(*, user, gaps, brief, constraints, per_gap):
        captured_gaps.extend(gaps)
        return []

    async def _fake_scout(user):
        return []

    monkeypatch.setattr(marketplace_search, "suggest_for_gaps", _fake_suggest)
    monkeypatch.setattr(stylist_widen, "_gather_scout", _fake_scout)

    out = await stylist_widen.widen_stylist_response(
        user={"id": "u1", "sex": "male", "preferred_language": "en"},
        user_text="Setup an outfit for the Sifriya reservation",
        advice={
            "reasoning_summary": "Smart Casual dress tier with a blazer and dress shirt.",
            "outfit_recommendations": [],
            "shopping_suggestions": [],
        },
        closet_summary={"items": [{"category": "top"}, {"category": "bottom"}, {"category": "shoes"}]},
    )
    assert "dress" not in out["widened_for"]
    assert all(g["role"] != "dress" for g in captured_gaps)


@pytest.mark.asyncio
async def test_marketplace_search_filters_out_maxi_dress_for_male_user(monkeypatch):
    class _FakeCursor:
        def __init__(self, docs):
            self._docs = docs

        def sort(self, *args, **kwargs):
            return self

        def limit(self, *args, **kwargs):
            return self

        def __aiter__(self):
            self._it = iter(self._docs)
            return self

        async def __anext__(self):
            try:
                return next(self._it)
            except StopIteration:
                raise StopAsyncIteration

    class _FakeListings:
        def find(self, *args, **kwargs):
            return _FakeCursor([
                {
                    "id": "lst-dress",
                    "seller_id": "other",
                    "status": "active",
                    "category": "Dress",
                    "title": "Textured silver sequin knit maxi dress",
                    "price_cents": 10000,
                },
                {
                    "id": "lst-blazer",
                    "seller_id": "other",
                    "status": "active",
                    "category": "Outerwear",
                    "title": "Men's Navy Linen Blazer",
                    "price_cents": 12000,
                },
            ])

    class _FakeDB:
        listings = _FakeListings()

    monkeypatch.setattr(marketplace_search, "get_db", lambda: _FakeDB())

    res = await marketplace_search._suggest_for_role(
        user={"id": "u1", "sex": "male"},
        role="dress",
        brief="evening library smart casual",
        constraints={},
        per_gap=3,
        exclude=set(),
    )
    assert all("maxi dress" not in (r.get("title") or "").lower() for r in res)
    assert all(r.get("listing_id") != "lst-dress" for r in res)
