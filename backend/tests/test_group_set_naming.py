from app.services.group_set_naming import derive_group_set_name, is_multi_piece_group


def test_three_piece_suit_naming():
    items = [
        {
            "id": "b1",
            "group_role": "host",
            "title": "Men's Black Business Blazer",
            "category": "Outerwear",
            "sub_category": "Blazer",
            "color": "Black",
            "dress_code": "business",
        },
        {
            "id": "v1",
            "group_role": "member",
            "title": "Black V-neck Formal Vest",
            "category": "Outerwear",
            "sub_category": "Vest",
            "color": "Black",
            "dress_code": "formal",
        },
        {
            "id": "p1",
            "group_role": "member",
            "title": "Men's Charcoal Gray Dress Pants",
            "category": "Bottom",
            "sub_category": "Pants",
            "color": "Charcoal Gray",
            "dress_code": "business",
        },
    ]
    assert is_multi_piece_group(items) is True
    assert derive_group_set_name(items) == "Black Business Three-Piece Suit"


def test_tracksuit_naming():
    items = [
        {"id": "t1", "group_role": "host", "title": "Sweatshirt", "category": "Top", "sub_category": "Sweatshirt"},
        {"id": "b1", "group_role": "member", "title": "Sweatpants", "category": "Bottom", "sub_category": "Sweatpants"},
    ]
    assert is_multi_piece_group(items) is True
    assert derive_group_set_name(items) == "Tracksuit"


def test_same_garment_views_not_named_as_set():
    items = [
        {"id": "t1", "group_role": "host", "title": "White Tank Top", "category": "Top", "sub_category": "Tank Top"},
        {"id": "t2", "group_role": "member", "title": "White Tank Top Back", "category": "Top", "sub_category": "Tank Top"},
    ]
    assert is_multi_piece_group(items) is False
    assert derive_group_set_name(items) is None
