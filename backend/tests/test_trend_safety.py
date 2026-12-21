"""Pure zero-mock tests for TrendScout Heuristic Shield & ranking (ADR-0031)."""

from __future__ import annotations

from app.services import trend_safety, trend_scout


def test_reexports_and_extract_json():
    assert trend_scout._clean_url is trend_safety._clean_url
    assert trend_scout.rank_cards_for_user is trend_safety.rank_cards_for_user
    assert trend_safety._extract_json('```json\n{"title": "Linen"}\n```') == {"title": "Linen"}
    assert trend_safety._extract_json("not json") == {}


def test_clean_url_and_country_code():
    assert trend_safety._clean_url("http://example.com/item") is None
    assert trend_safety._clean_url("http://localhost:3000/a") is None
    assert trend_safety._clean_url("not-a-url") is None
    assert (
        trend_safety._clean_url("http://www.gq.com/story/menswear-2026")
        == "https://www.gq.com/story/menswear-2026"
    )
    assert (
        trend_safety._clean_url("https://www.google.com/url?q=https://www.vogue.com/article/mens-coats")
        == "https://www.vogue.com/article/mens-coats"
    )
    assert (
        trend_safety._clean_url("https://r.search.yahoo.com/_ylt=1/RU=https%3A%2F%2Fwww.eco-stylist.com%2Fbrands%2F/RK=2")
        == "https://www.eco-stylist.com/brands/"
    )
    assert trend_safety._clean_url("https://www.zara.com/us/en/shirt-p123.html") is None
    assert trend_safety._clean_url("https://search.yahoo.com/search?q=menswear+influencers+2026") is None
    assert trend_safety._clean_url("https://il.search.yahoo.com/search?q=fashion") is None
    assert trend_safety._clean_url("https://r.search.yahoo.com/_ylt=1/no-ru-param") is None
    assert trend_safety._clean_url("https://www.google.com/search?q=fashion+trends") is None
    assert trend_safety._clean_url("https://www.google.co.il/search?q=fashion") is None
    assert trend_safety._clean_url("https://www.bing.com/search?q=menswear") is None
    assert trend_safety._clean_url("https://duckduckgo.com/?q=menswear") is None
    assert trend_safety.normalize_country_code("Israel") == "IL"
    assert trend_safety.normalize_country_code("United Kingdom") == "GB"
    assert trend_safety.normalize_country_code("") is None


def test_rank_cards_for_user_returns_all_cards():
    cards = [
        {"title": "Global Streetwear", "gender": "male", "bucket": "street-style"},
        {"title": "Tel Aviv Minimal Linen", "gender": "female", "country_code": "IL", "bucket": "local-news"},
    ]
    ranked = trend_safety.rank_cards_for_user(
        cards,
        {"sex": "female", "home_location": {"country_code": "IL"}},
    )
    assert len(ranked) == 2
    assert ranked[0]["title"] == "Tel Aviv Minimal Linen"
