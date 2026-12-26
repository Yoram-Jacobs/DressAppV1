// AUTO-GENERATED (lean mobile projection, without web SVG contour arrays)
// Source: apps/web/src/lib/onboardingDataset.js (origin/main)
export interface OnboardingStarterItem {
  id: string;
  source_dataset_id?: string;
  sex: 'female' | 'male';
  gender?: string;
  silhouette_group: string;
  name: string;
  title: string;
  caption?: string;
  category: string;
  sub_category?: string;
  item_type?: string;
  dress_code?: string;
  conservativeness?: string;
  aesthetics?: string[];
  color?: string;
  hex_color?: string;
  colors?: Array<{ name: string; pct: number }>;
  material?: string;
  fabric_materials?: Array<{ name: string; pct: number }>;
  pattern?: string;
  season?: string[];
  tags?: string[];
  image_url: string;
  avatar_overlay_url?: string;
  is_starter_capsule?: boolean;
}

export const ONBOARDING_STATIC_DATASET: OnboardingStarterItem[] = [
  {
    "id": "w_abaya_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_55789",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "full_body",
    "name": "Black Embroidered Modest Abaya",
    "title": "Black Embroidered Modest Abaya",
    "caption": "Flowing black modest abaya with delicate floral embroidery along the sleeves.",
    "category": "Full Body",
    "sub_category": "Abaya",
    "item_type": "Embroidered Abaya",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "traditional",
      "classic",
      "minimalist"
    ],
    "color": "Black",
    "hex_color": "#1C1C22",
    "colors": [
      {
        "name": "Black",
        "pct": 90
      },
      {
        "name": "Silver",
        "pct": 10
      }
    ],
    "material": "Nida Polyester",
    "fabric_materials": [
      {
        "name": "Nida Polyester",
        "pct": 100
      }
    ],
    "pattern": "floral",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "traditional",
      "classic",
      "minimalist",
      "abaya"
    ],
    "image_url": "/assets/onboarding/w_abaya_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_abaya_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_kaftan_emerald",
    "source_dataset_id": "curated_cultural_sft:emerald_moroccan_kaftan",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "full_body",
    "name": "Emerald Moroccan Kaftan",
    "title": "Emerald Moroccan Kaftan",
    "caption": "Emerald green silk velvet kaftan embroidered with handmade gold sfifa.",
    "category": "Full Body",
    "sub_category": "Kaftan",
    "item_type": "Moroccan Kaftan",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "traditional",
      "classic",
      "boho"
    ],
    "color": "Emerald Green",
    "hex_color": "#145F37",
    "colors": [
      {
        "name": "Emerald Green",
        "pct": 80
      },
      {
        "name": "Gold",
        "pct": 20
      }
    ],
    "material": "Silk Velvet",
    "fabric_materials": [
      {
        "name": "Silk Velvet",
        "pct": 85
      },
      {
        "name": "Gold Zari",
        "pct": 15
      }
    ],
    "pattern": "embroidered",
    "season": [
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "traditional",
      "classic",
      "boho",
      "kaftan",
      "moroccan",
      "takchita"
    ],
    "image_url": "/assets/onboarding/w_kaftan_emerald_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_kaftan_emerald.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_jalabiya_kurta_set",
    "source_dataset_id": "curated_distilled_5k:ashraq_50386",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "full_body",
    "name": "White Embroidered Jalabiya & Kurta Set",
    "title": "White Embroidered Jalabiya & Kurta Set",
    "caption": "Breathable white cotton-silk longline kurta and printed loose trousers set.",
    "category": "Full Body",
    "sub_category": "Kurta Set",
    "item_type": "Jalabiya / Kurta Set",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "traditional",
      "relaxed"
    ],
    "color": "White",
    "hex_color": "#F5F3EE",
    "colors": [
      {
        "name": "White",
        "pct": 70
      },
      {
        "name": "Coral",
        "pct": 30
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "printed",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "traditional",
      "relaxed",
      "kurta set"
    ],
    "image_url": "/assets/onboarding/w_jalabiya_kurta_set_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_jalabiya_kurta_set.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_saree_maroon",
    "source_dataset_id": "curated_distilled_5k:ashraq_49926",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "full_body",
    "name": "Maroon Banarasi Silk Saree",
    "title": "Maroon Banarasi Silk Saree",
    "caption": "Traditional maroon woven silk saree with ornate gold border.",
    "category": "Full Body",
    "sub_category": "Saree",
    "item_type": "Traditional Silk Saree",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "classic",
      "modest"
    ],
    "color": "Maroon",
    "hex_color": "#6E1926",
    "colors": [
      {
        "name": "Maroon",
        "pct": 80
      },
      {
        "name": "Gold",
        "pct": 20
      }
    ],
    "material": "Silk",
    "fabric_materials": [
      {
        "name": "Silk",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "classic",
      "modest",
      "saree",
      "ethnic wear",
      "indian",
      "festive"
    ],
    "image_url": "/assets/onboarding/w_saree_maroon_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_saree_maroon.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_dress_sheath_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_59982",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "full_body",
    "name": "Tailored Black & White Sheath Dress",
    "title": "Tailored Black & White Sheath Dress",
    "caption": "Structured knee-length sheath dress with contrast white neckline trim.",
    "category": "Full Body",
    "sub_category": "Dress",
    "item_type": "Sheath Dress",
    "dress_code": "business",
    "conservativeness": "moderate",
    "aesthetics": [
      "business",
      "classic",
      "minimalist",
      "smart_casual"
    ],
    "color": "Black",
    "hex_color": "#23252A",
    "colors": [
      {
        "name": "Black",
        "pct": 85
      },
      {
        "name": "White",
        "pct": 15
      }
    ],
    "material": "Polyester Blend",
    "fabric_materials": [
      {
        "name": "Polyester Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "minimalist",
      "smart_casual",
      "dress",
      "elegant",
      "sleeveless"
    ],
    "image_url": "/assets/onboarding/w_dress_sheath_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_dress_sheath_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_jumpsuit_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_57078",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "full_body",
    "name": "Tailored Black Wide-Leg Jumpsuit",
    "title": "Tailored Black Wide-Leg Jumpsuit",
    "caption": "Sleek full-length black tailored jumpsuit for effortless evening or smart-casual wear.",
    "category": "Full Body",
    "sub_category": "Jumpsuit",
    "item_type": "Wide-Leg Jumpsuit",
    "dress_code": "smart-casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "minimalist",
      "smart_casual",
      "classic"
    ],
    "color": "Black",
    "hex_color": "#1E2024",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Crepe Polyester",
    "fabric_materials": [
      {
        "name": "Crepe Polyester",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "smart_casual",
      "classic",
      "jumpsuit",
      "elegante",
      "festa",
      "perna larga"
    ],
    "image_url": "/assets/onboarding/w_jumpsuit_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_jumpsuit_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_skirt_pleated_midi",
    "source_dataset_id": "curated_distilled_5k:ashraq_10366",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "skirts",
    "name": "Black Pleated Modest Midi Skirt",
    "title": "Black Pleated Modest Midi Skirt",
    "caption": "Flowing black pleated midi skirt with modest below-the-knee drape.",
    "category": "Bottom",
    "sub_category": "Skirt",
    "item_type": "Pleated Midi Skirt",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "classic",
      "minimalist",
      "dresses_skirts"
    ],
    "color": "Black",
    "hex_color": "#202226",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Polyester Crepe",
    "fabric_materials": [
      {
        "name": "Polyester Crepe",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "classic",
      "minimalist",
      "dresses_skirts",
      "skirt"
    ],
    "image_url": "/assets/onboarding/w_skirt_pleated_midi_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_skirt_pleated_midi.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_skirt_aline_grey",
    "source_dataset_id": "curated_distilled_5k:ashraq_10351",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "skirts",
    "name": "Charcoal A-Line Business Midi Skirt",
    "title": "Charcoal A-Line Business Midi Skirt",
    "caption": "Tailored charcoal grey A-line midi skirt ideal for office and smart-casual styling.",
    "category": "Bottom",
    "sub_category": "Skirt",
    "item_type": "A-Line Midi Skirt",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "modest",
      "dresses_skirts"
    ],
    "color": "Charcoal Grey",
    "hex_color": "#5E6268",
    "colors": [
      {
        "name": "Charcoal Grey",
        "pct": 100
      }
    ],
    "material": "Cotton Blend",
    "fabric_materials": [
      {
        "name": "Cotton Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "modest",
      "dresses_skirts",
      "skirt",
      "midi",
      "comfortabel"
    ],
    "image_url": "/assets/onboarding/w_skirt_aline_grey_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_skirt_aline_grey.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_skirt_denim_pleated",
    "source_dataset_id": "curated_distilled_5k:ashraq_29171",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "skirts",
    "name": "Dark Indigo Pleated Denim Skirt",
    "title": "Dark Indigo Pleated Denim Skirt",
    "caption": "Classic dark indigo pleated denim skirt with versatile casual structure.",
    "category": "Bottom",
    "sub_category": "Skirt",
    "item_type": "Pleated Denim Skirt",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "dresses_skirts",
      "smart_casual",
      "streetwear"
    ],
    "color": "Dark Blue",
    "hex_color": "#273A5A",
    "colors": [
      {
        "name": "Dark Blue",
        "pct": 100
      }
    ],
    "material": "Denim Cotton",
    "fabric_materials": [
      {
        "name": "Denim Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "dresses_skirts",
      "smart_casual",
      "streetwear",
      "skirt",
      "rok",
      "denim",
      "geplooid"
    ],
    "image_url": "/assets/onboarding/w_skirt_denim_pleated_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_skirt_denim_pleated.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_trousers_tailored_grey",
    "source_dataset_id": "curated_distilled_5k:ashraq_26372",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "trousers",
    "name": "Tailored Slate Business Trousers",
    "title": "Tailored Slate Business Trousers",
    "caption": "High-waisted tailored slate grey trousers with clean straight leg.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Tailored Trousers",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "minimalist",
      "classic"
    ],
    "color": "Grey",
    "hex_color": "#64686E",
    "colors": [
      {
        "name": "Grey",
        "pct": 100
      }
    ],
    "material": "Cotton Blend",
    "fabric_materials": [
      {
        "name": "Cotton Blend",
        "pct": 100
      }
    ],
    "pattern": "geometric",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "minimalist",
      "classic",
      "pants",
      "slim-fit",
      "trousers",
      "workwear"
    ],
    "image_url": "/assets/onboarding/w_trousers_tailored_grey_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_trousers_tailored_grey.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_pants_loose_olive",
    "source_dataset_id": "curated_distilled_5k:ashraq_35941",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "trousers",
    "name": "Loose Wide-Leg Forest Linen Pants",
    "title": "Loose Wide-Leg Forest Linen Pants",
    "caption": "Relaxed wide-leg forest green draped trousers for breathable modest comfort.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Wide-Leg Loose Pants",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "relaxed",
      "modest",
      "boho",
      "minimalist"
    ],
    "color": "Dark Green",
    "hex_color": "#294636",
    "colors": [
      {
        "name": "Dark Green",
        "pct": 100
      }
    ],
    "material": "Viscose Linen",
    "fabric_materials": [
      {
        "name": "Viscose Linen",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "relaxed",
      "modest",
      "boho",
      "minimalist",
      "pants",
      "relaxed fit",
      "dropped crotch"
    ],
    "image_url": "/assets/onboarding/w_pants_loose_olive_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_pants_loose_olive.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_chinos_beige",
    "source_dataset_id": "curated_distilled_5k:ashraq_27906",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "trousers",
    "name": "Warm Sand Smart-Casual Chinos",
    "title": "Warm Sand Smart-Casual Chinos",
    "caption": "Versatile beige cotton chinos with clean tailored ankle silhouette.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Chinos",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "smart_casual",
      "minimalist",
      "classic"
    ],
    "color": "Beige",
    "hex_color": "#C8B69E",
    "colors": [
      {
        "name": "Beige",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "minimalist",
      "classic",
      "pants",
      "slim-fit",
      "casual pants",
      "everyday wear"
    ],
    "image_url": "/assets/onboarding/w_chinos_beige_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_chinos_beige.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_jeans_blue",
    "source_dataset_id": "curated_distilled_5k:ashraq_51366",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "trousers",
    "name": "Classic Indigo Straight Denim Jeans",
    "title": "Classic Indigo Straight Denim Jeans",
    "caption": "Everyday mid-wash blue straight denim jeans with classic five-pocket styling.",
    "category": "Bottom",
    "sub_category": "Jeans",
    "item_type": "Straight Jeans",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "smart_casual",
      "streetwear",
      "minimalist"
    ],
    "color": "Blue",
    "hex_color": "#3B597A",
    "colors": [
      {
        "name": "Blue",
        "pct": 100
      }
    ],
    "material": "Denim",
    "fabric_materials": [
      {
        "name": "Denim",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "streetwear",
      "minimalist",
      "jeans",
      "denim",
      "washed",
      "slim-fit"
    ],
    "image_url": "/assets/onboarding/w_jeans_blue_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_jeans_blue.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_tunic_mandarin_green",
    "source_dataset_id": "curated_distilled_5k:ashraq_31890",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "tops",
    "name": "Loose Mandarin-Collar Longline Tunic",
    "title": "Loose Mandarin-Collar Longline Tunic",
    "caption": "Breathable emerald-green longline cotton tunic with standing mandarin collar.",
    "category": "Top",
    "sub_category": "Tunic",
    "item_type": "Mandarin Collar Tunic",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "relaxed",
      "traditional",
      "smart_casual"
    ],
    "color": "Green",
    "hex_color": "#2E6F56",
    "colors": [
      {
        "name": "Green",
        "pct": 90
      },
      {
        "name": "Blue",
        "pct": 10
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "relaxed",
      "traditional",
      "smart_casual",
      "tunic",
      "mandarin collar",
      "three-quarter sleeve"
    ],
    "image_url": "/assets/onboarding/w_tunic_mandarin_green_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_tunic_mandarin_green.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_shirt_buttondown_striped",
    "source_dataset_id": "curated_distilled_5k:ashraq_32395",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "tops",
    "name": "Crisp Tailored Button-Down Shirt",
    "title": "Crisp Tailored Button-Down Shirt",
    "caption": "Classic tailored button-down poplin shirt for business and smart-casual layering.",
    "category": "Top",
    "sub_category": "Shirt",
    "item_type": "Button-Down Shirt",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "minimalist",
      "smart_casual"
    ],
    "color": "Light Grey",
    "hex_color": "#D8DCE2",
    "colors": [
      {
        "name": "Light Grey",
        "pct": 85
      },
      {
        "name": "White",
        "pct": 15
      }
    ],
    "material": "Cotton Poplin",
    "fabric_materials": [
      {
        "name": "Cotton Poplin",
        "pct": 100
      }
    ],
    "pattern": "striped",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "minimalist",
      "smart_casual",
      "shirt",
      "long-sleeve",
      "collared"
    ],
    "image_url": "/assets/onboarding/w_shirt_buttondown_striped_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_shirt_buttondown_striped.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_blouse_stand_collar",
    "source_dataset_id": "curated_distilled_5k:ashraq_23150",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "tops",
    "name": "High-Neck Modest Crepe Blouse",
    "title": "High-Neck Modest Crepe Blouse",
    "caption": "Elegant stand-collar modest blouse with gathered neckline and soft drape.",
    "category": "Top",
    "sub_category": "Blouse",
    "item_type": "Stand Collar Blouse",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "business",
      "classic",
      "dresses_skirts"
    ],
    "color": "Plum Purple",
    "hex_color": "#5C3A6B",
    "colors": [
      {
        "name": "Plum Purple",
        "pct": 100
      }
    ],
    "material": "Polyester Crepe",
    "fabric_materials": [
      {
        "name": "Polyester Crepe",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "business",
      "classic",
      "dresses_skirts",
      "blouse",
      "long sleeve",
      "collared"
    ],
    "image_url": "/assets/onboarding/w_blouse_stand_collar_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_blouse_stand_collar.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_top_white_longsleeve",
    "source_dataset_id": "curated_distilled_5k:ashraq_10003",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "tops",
    "name": "Essential Crisp White Long-Sleeve Top",
    "title": "Essential Crisp White Long-Sleeve Top",
    "caption": "Clean white long-sleeve essential top that pairs effortlessly under blazers or solo.",
    "category": "Top",
    "sub_category": "T-Shirt",
    "item_type": "Long-Sleeve Top",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "minimalist",
      "relaxed",
      "smart_casual",
      "streetwear"
    ],
    "color": "White",
    "hex_color": "#F4F5F7",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Cotton Jersey",
    "fabric_materials": [
      {
        "name": "Cotton Jersey",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "relaxed",
      "smart_casual",
      "streetwear",
      "t-shirt",
      "athletic wear",
      "long sleeve"
    ],
    "image_url": "/assets/onboarding/w_top_white_longsleeve_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_top_white_longsleeve.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_tshirt_white_crew",
    "source_dataset_id": "hf_fashion_900x1200:59403",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "tops",
    "name": "Classic White Cotton Crew-Neck T-Shirt",
    "title": "Classic White Cotton Crew-Neck T-Shirt",
    "caption": "Breathable pure cotton white crew-neck t-shirt for effortless everyday layering.",
    "category": "Top",
    "sub_category": "T-Shirt",
    "item_type": "Crew-Neck T-Shirt",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "minimalist",
      "relaxed",
      "smart_casual",
      "streetwear"
    ],
    "color": "White",
    "hex_color": "#F6F7F9",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "relaxed",
      "smart_casual",
      "streetwear",
      "t-shirt"
    ],
    "image_url": "/assets/onboarding/w_tshirt_white_crew_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_tshirt_white_crew.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_tshirt_black_fitted",
    "source_dataset_id": "hf_fashion_900x1200:2078",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "tops",
    "name": "Essential Black Fitted Cotton T-Shirt",
    "title": "Essential Black Fitted Cotton T-Shirt",
    "caption": "Sleek black fitted short-sleeve cotton t-shirt that pairs cleanly with jeans, skirts, or blazers.",
    "category": "Top",
    "sub_category": "T-Shirt",
    "item_type": "Fitted Crew-Neck T-Shirt",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "minimalist",
      "smart_casual",
      "streetwear",
      "classic"
    ],
    "color": "Black",
    "hex_color": "#1E2024",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Cotton Jersey",
    "fabric_materials": [
      {
        "name": "Cotton Jersey",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "smart_casual",
      "streetwear",
      "classic",
      "t-shirt"
    ],
    "image_url": "/assets/onboarding/w_tshirt_black_fitted_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_tshirt_black_fitted.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_blazer_suit_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_6886",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "outerwear",
    "name": "Tailored Single-Breasted Business Suit Blazer",
    "title": "Tailored Single-Breasted Business Suit Blazer",
    "caption": "Sharp black single-breasted suit blazer with structured lapels.",
    "category": "Outerwear",
    "sub_category": "Blazer",
    "item_type": "Single-Breasted Suit Blazer",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "minimalist"
    ],
    "color": "Black",
    "hex_color": "#1E2025",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Wool Blend",
    "fabric_materials": [
      {
        "name": "Wool Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "minimalist",
      "blazer",
      "business wear",
      "structured",
      "formal"
    ],
    "image_url": "/assets/onboarding/w_blazer_suit_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_blazer_suit_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_trench_coat_cream",
    "source_dataset_id": "curated_distilled_5k:ashraq_6889",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "outerwear",
    "name": "Classic Belted Cream Trench Coat",
    "title": "Classic Belted Cream Trench Coat",
    "caption": "Timeless double-breasted cream trench coat for polished all-weather layering.",
    "category": "Outerwear",
    "sub_category": "Trench Coat",
    "item_type": "Belted Trench Coat",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "classic",
      "business",
      "modest",
      "minimalist"
    ],
    "color": "Cream",
    "hex_color": "#EAE2D3",
    "colors": [
      {
        "name": "Cream",
        "pct": 100
      }
    ],
    "material": "Cotton Gabardine",
    "fabric_materials": [
      {
        "name": "Cotton Gabardine",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "classic",
      "business",
      "modest",
      "minimalist",
      "trench coat",
      "jas",
      "bovenkleding"
    ],
    "image_url": "/assets/onboarding/w_trench_coat_cream_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_trench_coat_cream.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_cardigan_long_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_11368",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "outerwear",
    "name": "Longline Open-Front Modest Cardigan",
    "title": "Longline Open-Front Modest Cardigan",
    "caption": "Soft black longline open-front knit cardigan for relaxed modest layering.",
    "category": "Outerwear",
    "sub_category": "Cardigan",
    "item_type": "Longline Open Cardigan",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "modest",
      "relaxed",
      "minimalist"
    ],
    "color": "Black",
    "hex_color": "#24262B",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Cotton Knit",
    "fabric_materials": [
      {
        "name": "Cotton Knit",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "modest",
      "relaxed",
      "minimalist",
      "cardigan",
      "maglieria",
      "maniche lunghe",
      "abbigliamento femminile"
    ],
    "image_url": "/assets/onboarding/w_cardigan_long_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_cardigan_long_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_sneakers_white_navy",
    "source_dataset_id": "curated_distilled_5k:ashraq_1786",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "footwear",
    "name": "Clean White & Navy Low-Top Sneakers",
    "title": "Clean White & Navy Low-Top Sneakers",
    "caption": "Crisp white leather sneakers with subtle navy trim for everyday versatility.",
    "category": "Footwear",
    "sub_category": "Sneakers",
    "item_type": "Low-Top Sneakers",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "minimalist",
      "smart_casual",
      "relaxed",
      "streetwear"
    ],
    "color": "White",
    "hex_color": "#F2F4F8",
    "colors": [
      {
        "name": "White",
        "pct": 85
      },
      {
        "name": "Navy",
        "pct": 15
      }
    ],
    "material": "Leather",
    "fabric_materials": [
      {
        "name": "Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "smart_casual",
      "relaxed",
      "streetwear",
      "sneakers",
      "athletic",
      "sporty"
    ],
    "image_url": "/assets/onboarding/w_sneakers_white_navy_cutout.png?v=nb2",
    "avatar_overlay_url": "/assets/onboarding/w_sneakers_white_navy.png?v=nb2",
    "is_starter_capsule": true
  },
  {
    "id": "w_heels_pumps_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_15490",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "footwear",
    "name": "Classic Black Closed-Toe Court Heels",
    "title": "Classic Black Closed-Toe Court Heels",
    "caption": "Timeless black closed-toe pumps suited for business suits, dresses, and formal wear.",
    "category": "Footwear",
    "sub_category": "Heels",
    "item_type": "Closed-Toe Court Pumps",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "dresses_skirts",
      "modest"
    ],
    "color": "Black",
    "hex_color": "#1C1D21",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Leather",
    "fabric_materials": [
      {
        "name": "Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "dresses_skirts",
      "modest",
      "heels"
    ],
    "image_url": "/assets/onboarding/w_heels_pumps_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_heels_pumps_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_loafers_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_17963",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "footwear",
    "name": "Polished Black Pointed-Toe Loafers",
    "title": "Polished Black Pointed-Toe Loafers",
    "caption": "Sleek black slip-on loafers combining tailored polish with all-day comfort.",
    "category": "Footwear",
    "sub_category": "Loafers",
    "item_type": "Pointed-Toe Loafers",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "minimalist",
      "smart_casual",
      "classic"
    ],
    "color": "Black",
    "hex_color": "#222428",
    "colors": [
      {
        "name": "Black",
        "pct": 95
      },
      {
        "name": "Pink",
        "pct": 5
      }
    ],
    "material": "Synthetic Leather",
    "fabric_materials": [
      {
        "name": "Synthetic Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "minimalist",
      "smart_casual",
      "classic",
      "loafers",
      "slip-on",
      "comfortable"
    ],
    "image_url": "/assets/onboarding/w_loafers_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_loafers_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "w_sandals_wedge_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_47591",
    "sex": "female",
    "gender": "women",
    "silhouette_group": "footwear",
    "name": "Minimalist Black Wedge Sandals",
    "title": "Minimalist Black Wedge Sandals",
    "caption": "Comfortable black wedge sandals ideal for warm weather, kaftans, and maxi skirts.",
    "category": "Footwear",
    "sub_category": "Sandals",
    "item_type": "Wedge Sandals",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "traditional",
      "modest",
      "relaxed",
      "boho"
    ],
    "color": "Black",
    "hex_color": "#26282C",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Synthetic",
    "fabric_materials": [
      {
        "name": "Synthetic",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "modest",
      "relaxed",
      "boho",
      "sandals",
      "wedge",
      "thong"
    ],
    "image_url": "/assets/onboarding/w_sandals_wedge_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/w_sandals_wedge_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_thobe_white",
    "source_dataset_id": "curated_cultural_sft:saudi_white_thobe",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "full_body",
    "name": "Crisp White Formal Thobe (Dishdasha)",
    "title": "Crisp White Formal Thobe (Dishdasha)",
    "caption": "Ankle-length crisp white formal thobe with structured standing collar and placket.",
    "category": "Full Body",
    "sub_category": "Thobe",
    "item_type": "Formal Thobe / Kandura",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "modest",
      "classic"
    ],
    "color": "White",
    "hex_color": "#FAFAFC",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Cotton Blend",
    "fabric_materials": [
      {
        "name": "Cotton Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "modest",
      "classic",
      "thobe",
      "kandura",
      "dishdasha",
      "white"
    ],
    "image_url": "/assets/onboarding/m_thobe_white_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_thobe_white.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_kurta_set_festive",
    "source_dataset_id": "curated_distilled_5k:ashraq_30733",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "full_body",
    "name": "Traditional Embroidered Kurta & Pyjama Set",
    "title": "Traditional Embroidered Kurta & Pyjama Set",
    "caption": "Complete traditional longline kurta and matching tapered pyjama trousers ensemble.",
    "category": "Full Body",
    "sub_category": "Kurta Set",
    "item_type": "Kurta Pyjama Set",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "modest",
      "classic"
    ],
    "color": "Crimson Red",
    "hex_color": "#8C242B",
    "colors": [
      {
        "name": "Crimson Red",
        "pct": 85
      },
      {
        "name": "Gold",
        "pct": 15
      }
    ],
    "material": "Dupioni Silk",
    "fabric_materials": [
      {
        "name": "Dupioni Silk",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "modest",
      "classic",
      "kurta set"
    ],
    "image_url": "/assets/onboarding/m_kurta_set_festive_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_kurta_set_festive.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_suit_navy_three_piece",
    "source_dataset_id": "curated_distilled_5k:df_MEN_Jackets_Vests_id_00001875_03_1_front",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "full_body",
    "name": "Tailored Navy Business Suit Ensemble",
    "title": "Tailored Navy Business Suit Ensemble",
    "caption": "Complete tailored navy wool business suit with structured lapels and dress trousers.",
    "category": "Full Body",
    "sub_category": "Suit",
    "item_type": "Tailored Business Suit",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "minimalist"
    ],
    "color": "Navy Blue",
    "hex_color": "#1E2B44",
    "colors": [
      {
        "name": "Navy Blue",
        "pct": 90
      },
      {
        "name": "White",
        "pct": 10
      }
    ],
    "material": "Wool",
    "fabric_materials": [
      {
        "name": "Wool",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "minimalist",
      "suit",
      "anzug",
      "businesskleidung",
      "herrenmode"
    ],
    "image_url": "/assets/onboarding/m_suit_navy_three_piece_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_suit_navy_three_piece.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_kurta_lightblue",
    "source_dataset_id": "curated_distilled_5k:ashraq_56689",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Relaxed Sky-Blue Cotton Kurta Tunic",
    "title": "Relaxed Sky-Blue Cotton Kurta Tunic",
    "caption": "Breathable sky-blue straight-cut cotton kurta tunic with mandarin collar.",
    "category": "Top",
    "sub_category": "Kurta",
    "item_type": "Longline Kurta Tunic",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "relaxed",
      "modest"
    ],
    "color": "Light Blue",
    "hex_color": "#8BB8D6",
    "colors": [
      {
        "name": "Light Blue",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "relaxed",
      "modest",
      "kurta"
    ],
    "image_url": "/assets/onboarding/m_kurta_lightblue_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_kurta_lightblue.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_guayabera_linen",
    "source_dataset_id": "curated_cultural_sft:linen_guayabera_shirt",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "White 4-Pocket Pleated Linen Guayabera",
    "title": "White 4-Pocket Pleated Linen Guayabera",
    "caption": "Formal white 100% linen guayabera featuring four pockets and vertical alforza pleats.",
    "category": "Top",
    "sub_category": "Guayabera",
    "item_type": "Pleated Linen Guayabera",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "relaxed",
      "classic",
      "smart_casual"
    ],
    "color": "White",
    "hex_color": "#F3F3EE",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Linen",
    "fabric_materials": [
      {
        "name": "Linen",
        "pct": 100
      }
    ],
    "pattern": "pleated",
    "season": [
      "spring",
      "summer"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "relaxed",
      "classic",
      "smart_casual",
      "guayabera",
      "cuban wedding",
      "linen"
    ],
    "image_url": "/assets/onboarding/m_guayabera_linen_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_guayabera_linen.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_blazer_suit_charcoal",
    "source_dataset_id": "curated_distilled_5k:df_MEN_Jackets_Vests_id_00001875_01_2_side",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "outerwear",
    "name": "Dark Charcoal Single-Breasted Suit Jacket",
    "title": "Dark Charcoal Single-Breasted Suit Jacket",
    "caption": "Sharp dark charcoal single-breasted suit blazer for executive and formal styling.",
    "category": "Outerwear",
    "sub_category": "Blazer",
    "item_type": "Single-Breasted Suit Jacket",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "minimalist"
    ],
    "color": "Dark Grey",
    "hex_color": "#36393F",
    "colors": [
      {
        "name": "Dark Grey",
        "pct": 100
      }
    ],
    "material": "Wool Blend",
    "fabric_materials": [
      {
        "name": "Wool Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "minimalist",
      "blazer",
      "business attire",
      "menswear",
      "tailored"
    ],
    "image_url": "/assets/onboarding/m_blazer_suit_charcoal_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_blazer_suit_charcoal.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_blazer_smart_lightblue",
    "source_dataset_id": "curated_distilled_5k:ashraq_31729",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "outerwear",
    "name": "Unstructured Slate-Blue Smart Blazer",
    "title": "Unstructured Slate-Blue Smart Blazer",
    "caption": "Lightweight tailored slate-blue blazer that pairs effortlessly with chinos or jeans.",
    "category": "Outerwear",
    "sub_category": "Blazer",
    "item_type": "Unstructured Smart Blazer",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "smart_casual",
      "business",
      "classic"
    ],
    "color": "Light Blue",
    "hex_color": "#6F8FAF",
    "colors": [
      {
        "name": "Light Blue",
        "pct": 100
      }
    ],
    "material": "Cotton Linen",
    "fabric_materials": [
      {
        "name": "Cotton Linen",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "business",
      "classic",
      "blazer",
      "jasje",
      "elegant",
      "stijlvol"
    ],
    "image_url": "/assets/onboarding/m_blazer_smart_lightblue_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_blazer_smart_lightblue.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_nehru_waistcoat_black",
    "source_dataset_id": "curated_distilled_5k:ashraq_30739",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "outerwear",
    "name": "Black Mandarin-Collar Bandhgala Waistcoat",
    "title": "Black Mandarin-Collar Bandhgala Waistcoat",
    "caption": "Structured black standing-collar Nehru waistcoat for layering over kurtas or dress shirts.",
    "category": "Outerwear",
    "sub_category": "Waistcoat",
    "item_type": "Nehru Collar Waistcoat",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "business",
      "classic",
      "modest"
    ],
    "color": "Black",
    "hex_color": "#1E2024",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Silk Wool Blend",
    "fabric_materials": [
      {
        "name": "Silk Wool Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "business",
      "classic",
      "modest",
      "waistcoat"
    ],
    "image_url": "/assets/onboarding/m_nehru_waistcoat_black_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_nehru_waistcoat_black.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_achkan_royal_blue",
    "source_dataset_id": "curated_cultural_sft:blue_silk_achkan",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "outerwear",
    "name": "Royal Blue Silk Achkan / Sherwani Coat",
    "title": "Royal Blue Silk Achkan / Sherwani Coat",
    "caption": "Knee-length royal blue raw silk achkan with standing mandarin collar and button placket.",
    "category": "Outerwear",
    "sub_category": "Achkan",
    "item_type": "Ceremonial Achkan Coat",
    "dress_code": "formal",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "modest",
      "classic"
    ],
    "color": "Royal Blue",
    "hex_color": "#192D73",
    "colors": [
      {
        "name": "Royal Blue",
        "pct": 95
      },
      {
        "name": "Gold",
        "pct": 5
      }
    ],
    "material": "Raw Silk",
    "fabric_materials": [
      {
        "name": "Raw Silk",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "fall",
      "winter",
      "spring"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "modest",
      "classic",
      "achkan",
      "sherwani",
      "bandhgala",
      "royal blue"
    ],
    "image_url": "/assets/onboarding/m_achkan_royal_blue_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_achkan_royal_blue.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_trench_coat_khaki",
    "source_dataset_id": "curated_distilled_5k:df_MEN_Jackets_Vests_id_00005943_08_1_front",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "outerwear",
    "name": "Classic Khaki Double-Breasted Trench Coat",
    "title": "Classic Khaki Double-Breasted Trench Coat",
    "caption": "Structured khaki double-breasted overcoat for timeless cold-weather layering.",
    "category": "Outerwear",
    "sub_category": "Trench Coat",
    "item_type": "Double-Breasted Overcoat",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "classic",
      "business",
      "minimalist"
    ],
    "color": "Khaki",
    "hex_color": "#C2B092",
    "colors": [
      {
        "name": "Khaki",
        "pct": 100
      }
    ],
    "material": "Cotton Gabardine",
    "fabric_materials": [
      {
        "name": "Cotton Gabardine",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "classic",
      "business",
      "minimalist",
      "trench coat",
      "jas",
      "bovenkleding",
      "overgangsjas"
    ],
    "image_url": "/assets/onboarding/m_trench_coat_khaki_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_trench_coat_khaki.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_shirt_dress_grey",
    "source_dataset_id": "curated_distilled_5k:ashraq_9427",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Crisp Tailored Long-Sleeve Dress Shirt",
    "title": "Crisp Tailored Long-Sleeve Dress Shirt",
    "caption": "Refined long-sleeve button-down dress shirt ideal for suits and office wear.",
    "category": "Top",
    "sub_category": "Shirt",
    "item_type": "Long-Sleeve Dress Shirt",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "smart_casual",
      "minimalist"
    ],
    "color": "Light Grey",
    "hex_color": "#CFD4DC",
    "colors": [
      {
        "name": "Light Grey",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "patterned",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "smart_casual",
      "minimalist",
      "shirt",
      "collared",
      "long sleeve"
    ],
    "image_url": "/assets/onboarding/m_shirt_dress_grey_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_shirt_dress_grey.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_shirt_relaxed_white",
    "source_dataset_id": "curated_distilled_5k:ashraq_10788",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Relaxed White Linen-Cotton Camp Shirt",
    "title": "Relaxed White Linen-Cotton Camp Shirt",
    "caption": "Breathable loose-fit white woven button-down shirt for warm weather and casual layering.",
    "category": "Top",
    "sub_category": "Shirt",
    "item_type": "Relaxed Short-Sleeve Shirt",
    "dress_code": "smart-casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "relaxed",
      "smart_casual",
      "minimalist"
    ],
    "color": "White",
    "hex_color": "#F1F2F4",
    "colors": [
      {
        "name": "White",
        "pct": 85
      },
      {
        "name": "Grey",
        "pct": 15
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "plaid",
    "season": [
      "spring",
      "summer",
      "fall"
    ],
    "tags": [
      "starter_capsule",
      "relaxed",
      "smart_casual",
      "minimalist",
      "shirt",
      "button-down",
      "collared",
      "short sleeve"
    ],
    "image_url": "/assets/onboarding/m_shirt_relaxed_white_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_shirt_relaxed_white.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_sweater_shawl_knit",
    "source_dataset_id": "curated_distilled_5k:ashraq_18312",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Fine-Knit Shawl-Collar Pullover Sweater",
    "title": "Fine-Knit Shawl-Collar Pullover Sweater",
    "caption": "Warm structured shawl-collar knit sweater for smart-casual autumn and winter days.",
    "category": "Top",
    "sub_category": "Sweater",
    "item_type": "Shawl Collar Sweater",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "classic",
      "smart_casual",
      "minimalist"
    ],
    "color": "Charcoal",
    "hex_color": "#4A4E58",
    "colors": [
      {
        "name": "Charcoal",
        "pct": 70
      },
      {
        "name": "Light Grey",
        "pct": 30
      }
    ],
    "material": "Cotton Wool Knit",
    "fabric_materials": [
      {
        "name": "Cotton Wool Knit",
        "pct": 100
      }
    ],
    "pattern": "striped",
    "season": [
      "fall",
      "winter",
      "spring"
    ],
    "tags": [
      "starter_capsule",
      "classic",
      "smart_casual",
      "minimalist",
      "sweater",
      "knit",
      "long sleeve",
      "shawl collar"
    ],
    "image_url": "/assets/onboarding/m_sweater_shawl_knit_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_sweater_shawl_knit.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_polo_white",
    "source_dataset_id": "curated_distilled_5k:ashraq_2493",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Classic Crisp White Piqué Polo Shirt",
    "title": "Classic Crisp White Piqué Polo Shirt",
    "caption": "Timeless white piqué cotton polo shirt bridging casual comfort and tailored polish.",
    "category": "Top",
    "sub_category": "Polo Shirt",
    "item_type": "Short-Sleeve Polo Shirt",
    "dress_code": "smart-casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "smart_casual",
      "classic",
      "minimalist"
    ],
    "color": "White",
    "hex_color": "#F5F6F8",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Piqué Cotton",
    "fabric_materials": [
      {
        "name": "Piqué Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "classic",
      "minimalist",
      "polo shirt",
      "collared",
      "casual wear",
      "short sleeve"
    ],
    "image_url": "/assets/onboarding/m_polo_white_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_polo_white.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_tshirt_navy",
    "source_dataset_id": "curated_distilled_5k:ashraq_3518",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Essential Navy Crew-Neck Cotton Tee",
    "title": "Essential Navy Crew-Neck Cotton Tee",
    "caption": "Everyday navy 100% cotton crew-neck t-shirt with clean relaxed fit.",
    "category": "Top",
    "sub_category": "T-Shirt",
    "item_type": "Crew-Neck T-Shirt",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "minimalist",
      "relaxed",
      "streetwear",
      "smart_casual"
    ],
    "color": "Navy",
    "hex_color": "#23304A",
    "colors": [
      {
        "name": "Navy",
        "pct": 90
      },
      {
        "name": "White",
        "pct": 10
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "printed",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "relaxed",
      "streetwear",
      "smart_casual",
      "t-shirt",
      "short sleeve",
      "graphic tee"
    ],
    "image_url": "/assets/onboarding/m_tshirt_navy_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_tshirt_navy.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_tshirt_white_crew",
    "source_dataset_id": "hf_fashion_900x1200:20000",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Essential White Crew-Neck Cotton T-Shirt",
    "title": "Essential White Crew-Neck Cotton T-Shirt",
    "caption": "Crisp white 100% cotton crew-neck t-shirt for clean solo wear or layering under jackets.",
    "category": "Top",
    "sub_category": "T-Shirt",
    "item_type": "Crew-Neck T-Shirt",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "minimalist",
      "relaxed",
      "streetwear",
      "smart_casual"
    ],
    "color": "White",
    "hex_color": "#F5F6F8",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "relaxed",
      "streetwear",
      "smart_casual",
      "t-shirt"
    ],
    "image_url": "/assets/onboarding/m_tshirt_white_crew_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_tshirt_white_crew.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_tshirt_black_crew",
    "source_dataset_id": "hf_fashion_900x1200:2048",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "tops",
    "name": "Classic Black Crew-Neck Cotton T-Shirt",
    "title": "Classic Black Crew-Neck Cotton T-Shirt",
    "caption": "Timeless black pure cotton crew-neck t-shirt suited for everyday casual and streetwear looks.",
    "category": "Top",
    "sub_category": "T-Shirt",
    "item_type": "Crew-Neck T-Shirt",
    "dress_code": "casual",
    "conservativeness": "moderate",
    "aesthetics": [
      "minimalist",
      "streetwear",
      "relaxed",
      "smart_casual"
    ],
    "color": "Black",
    "hex_color": "#1D1F23",
    "colors": [
      {
        "name": "Black",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "streetwear",
      "relaxed",
      "smart_casual",
      "t-shirt"
    ],
    "image_url": "/assets/onboarding/m_tshirt_black_crew_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_tshirt_black_crew.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_trousers_dress_charcoal",
    "source_dataset_id": "curated_distilled_5k:ashraq_38983",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "trousers",
    "name": "Tailored Charcoal Straight-Leg Dress Trousers",
    "title": "Tailored Charcoal Straight-Leg Dress Trousers",
    "caption": "Sharp dark grey tailored dress trousers with crisp front crease for business and formal wear.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Straight-Leg Dress Pants",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "minimalist"
    ],
    "color": "Dark Grey",
    "hex_color": "#383B42",
    "colors": [
      {
        "name": "Dark Grey",
        "pct": 100
      }
    ],
    "material": "Wool Blend",
    "fabric_materials": [
      {
        "name": "Wool Blend",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "minimalist",
      "pants",
      "formal wear",
      "trousers",
      "business attire"
    ],
    "image_url": "/assets/onboarding/m_trousers_dress_charcoal_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_trousers_dress_charcoal.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_pants_relaxed_olive",
    "source_dataset_id": "curated_distilled_5k:ashraq_16330",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "trousers",
    "name": "Relaxed Olive Straight-Leg Cotton Trousers",
    "title": "Relaxed Olive Straight-Leg Cotton Trousers",
    "caption": "Comfortable loose straight-leg olive trousers ideal for relaxed and modest daily wear.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Relaxed Straight-Leg Pants",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "relaxed",
      "modest",
      "minimalist",
      "traditional"
    ],
    "color": "Olive",
    "hex_color": "#555B46",
    "colors": [
      {
        "name": "Olive",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "relaxed",
      "modest",
      "minimalist",
      "traditional",
      "pants",
      "comfortable",
      "versatile"
    ],
    "image_url": "/assets/onboarding/m_pants_relaxed_olive_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_pants_relaxed_olive.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_chinos_beige",
    "source_dataset_id": "curated_distilled_5k:ashraq_14688",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "trousers",
    "name": "Sand Beige Tailored Straight Chinos",
    "title": "Sand Beige Tailored Straight Chinos",
    "caption": "Classic beige cotton twill chinos that pair effortlessly with blazers, shirts, or polos.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Straight Chinos",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "smart_casual",
      "classic",
      "business",
      "minimalist"
    ],
    "color": "Beige",
    "hex_color": "#D2C2A8",
    "colors": [
      {
        "name": "Beige",
        "pct": 100
      }
    ],
    "material": "Cotton Twill",
    "fabric_materials": [
      {
        "name": "Cotton Twill",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "classic",
      "business",
      "minimalist",
      "pants",
      "casual pants",
      "straight leg"
    ],
    "image_url": "/assets/onboarding/m_chinos_beige_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_chinos_beige.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_pants_white_linen",
    "source_dataset_id": "curated_distilled_5k:ashraq_15084",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "trousers",
    "name": "Crisp Ivory Cotton-Linen Trousers",
    "title": "Crisp Ivory Cotton-Linen Trousers",
    "caption": "Clean white/ivory tailored cotton trousers suitable for kurtas, achkans, or summer blazers.",
    "category": "Bottom",
    "sub_category": "Pants",
    "item_type": "Tailored Cotton Trousers",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "traditional",
      "classic",
      "smart_casual",
      "modest"
    ],
    "color": "White",
    "hex_color": "#F3F2EE",
    "colors": [
      {
        "name": "White",
        "pct": 100
      }
    ],
    "material": "Cotton",
    "fabric_materials": [
      {
        "name": "Cotton",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "traditional",
      "classic",
      "smart_casual",
      "modest",
      "pants",
      "white",
      "slim"
    ],
    "image_url": "/assets/onboarding/m_pants_white_linen_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_pants_white_linen.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_jeans_dark_indigo",
    "source_dataset_id": "curated_distilled_5k:ashraq_11351",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "trousers",
    "name": "Dark Indigo Straight-Fit Denim Jeans",
    "title": "Dark Indigo Straight-Fit Denim Jeans",
    "caption": "Clean dark indigo straight-leg denim jeans with timeless five-pocket construction.",
    "category": "Bottom",
    "sub_category": "Jeans",
    "item_type": "Straight Jeans",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "smart_casual",
      "minimalist",
      "streetwear",
      "relaxed"
    ],
    "color": "Dark Blue",
    "hex_color": "#26364F",
    "colors": [
      {
        "name": "Dark Blue",
        "pct": 100
      }
    ],
    "material": "Denim",
    "fabric_materials": [
      {
        "name": "Denim",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "minimalist",
      "streetwear",
      "relaxed",
      "jeans",
      "denim",
      "casual wear"
    ],
    "image_url": "/assets/onboarding/m_jeans_dark_indigo_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_jeans_dark_indigo.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_shoes_derby_brown",
    "source_dataset_id": "curated_distilled_5k:ashraq_7216",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "footwear",
    "name": "Polished Brown Leather Derby Dress Shoes",
    "title": "Polished Brown Leather Derby Dress Shoes",
    "caption": "Hand-burnished brown leather lace-up derby shoes for suits, chinos, and formal attire.",
    "category": "Footwear",
    "sub_category": "Shoes",
    "item_type": "Leather Derby Dress Shoes",
    "dress_code": "business",
    "conservativeness": "high",
    "aesthetics": [
      "business",
      "classic",
      "smart_casual"
    ],
    "color": "Brown",
    "hex_color": "#5C3A24",
    "colors": [
      {
        "name": "Brown",
        "pct": 100
      }
    ],
    "material": "Leather",
    "fabric_materials": [
      {
        "name": "Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "business",
      "classic",
      "smart_casual",
      "shoes",
      "formal",
      "dress shoes",
      "laced"
    ],
    "image_url": "/assets/onboarding/m_shoes_derby_brown_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_shoes_derby_brown.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_loafers_leather_brown",
    "source_dataset_id": "curated_distilled_5k:ashraq_21079",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "footwear",
    "name": "Classic Brown Leather Slip-On Loafers",
    "title": "Classic Brown Leather Slip-On Loafers",
    "caption": "Versatile slip-on leather loafers suited for smart-casual trousers, kurtas, and thobes.",
    "category": "Footwear",
    "sub_category": "Loafers",
    "item_type": "Slip-On Leather Loafers",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "smart_casual",
      "traditional",
      "classic",
      "modest"
    ],
    "color": "Brown",
    "hex_color": "#4E3426",
    "colors": [
      {
        "name": "Brown",
        "pct": 100
      }
    ],
    "material": "Leather",
    "fabric_materials": [
      {
        "name": "Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "smart_casual",
      "traditional",
      "classic",
      "modest",
      "loafers",
      "leather",
      "comfortable"
    ],
    "image_url": "/assets/onboarding/m_loafers_leather_brown_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_loafers_leather_brown.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_boots_chelsea_brown",
    "source_dataset_id": "curated_distilled_5k:ashraq_7384",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "footwear",
    "name": "Rich Brown Leather Chelsea Boots",
    "title": "Rich Brown Leather Chelsea Boots",
    "caption": "Sleek ankle-high brown leather Chelsea boots with elastic side gussets.",
    "category": "Footwear",
    "sub_category": "Boots",
    "item_type": "Chelsea Boots",
    "dress_code": "smart-casual",
    "conservativeness": "high",
    "aesthetics": [
      "classic",
      "smart_casual",
      "minimalist"
    ],
    "color": "Brown",
    "hex_color": "#523322",
    "colors": [
      {
        "name": "Brown",
        "pct": 100
      }
    ],
    "material": "Leather",
    "fabric_materials": [
      {
        "name": "Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "fall",
      "winter",
      "spring"
    ],
    "tags": [
      "starter_capsule",
      "classic",
      "smart_casual",
      "minimalist",
      "boots",
      "ankle boots",
      "pointed toe",
      "elastic side"
    ],
    "image_url": "/assets/onboarding/m_boots_chelsea_brown_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_boots_chelsea_brown.png?v=nb1",
    "is_starter_capsule": true
  },
  {
    "id": "m_sneakers_navy_white",
    "source_dataset_id": "curated_distilled_5k:ashraq_4560",
    "sex": "male",
    "gender": "men",
    "silhouette_group": "footwear",
    "name": "Clean Navy & White Low-Top Sneakers",
    "title": "Clean Navy & White Low-Top Sneakers",
    "caption": "Crisp low-top leather sneakers in navy and white for everyday casual and streetwear looks.",
    "category": "Footwear",
    "sub_category": "Sneakers",
    "item_type": "Low-Top Sneakers",
    "dress_code": "casual",
    "conservativeness": "high",
    "aesthetics": [
      "minimalist",
      "streetwear",
      "relaxed",
      "smart_casual"
    ],
    "color": "Navy",
    "hex_color": "#263859",
    "colors": [
      {
        "name": "Navy",
        "pct": 60
      },
      {
        "name": "White",
        "pct": 40
      }
    ],
    "material": "Leather",
    "fabric_materials": [
      {
        "name": "Leather",
        "pct": 100
      }
    ],
    "pattern": "solid",
    "season": [
      "spring",
      "summer",
      "fall",
      "winter"
    ],
    "tags": [
      "starter_capsule",
      "minimalist",
      "streetwear",
      "relaxed",
      "smart_casual",
      "sneakers",
      "athletic",
      "lace-up"
    ],
    "image_url": "/assets/onboarding/m_sneakers_navy_white_cutout.png",
    "avatar_overlay_url": "/assets/onboarding/m_sneakers_navy_white.png?v=nb1",
    "is_starter_capsule": true
  }
];

export const ONBOARDING_DATASET_BY_ID: Record<string, OnboardingStarterItem> =
  ONBOARDING_STATIC_DATASET.reduce<Record<string, OnboardingStarterItem>>((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {});
