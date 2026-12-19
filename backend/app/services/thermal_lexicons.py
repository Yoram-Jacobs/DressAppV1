"""Pure, zero-I/O multilingual thermal and outerwear lexicons (ADR-0041).

Extracted verbatim from `app.services.thermal_comfort` and re-imported there
by reference so 13-language garment/weather vocab evolves separately from
ASHRAE 55 comfort physics.
"""
from __future__ import annotations

import re

_HIGH_EXERTION_KEYWORDS = (
    "run", "running", "jog", "jogging", "marathon", "sprint",
    "hike", "hiking", "trail", "trek", "trekking", "brisk walk",
    "gym", "workout", "exercise", "training", "cardio", "cycling",
    "bike", "biking", "sport", "sports", "athletic", "tennis", "soccer",
    "basketball", "fitness",
    "ריצה", "לרוץ", "אימון", "ספורט", "כושר", "טיול", "הליכה מהירה",
)

_WIND_SHADE_KEYWORDS = (
    "wind", "windy", "breeze", "breezy", "gust", "gusty", "gale",
    "overcast", "shade", "shady", "fog", "mist",
    "rain", "drizzle", "shower", "storm", "thunderstorm",
    "רוח", "מעונן", "גשם", "צל",
)

_SUNNY_KEYWORDS = (
    "clear", "sunny", "sun", "sunshine", "bright",
    "בהיר", "שמש", "שמשי",
)

_HEAVY_COAT_KEYWORDS = (
    "puffer", "parka", "overcoat", "wool coat", "down coat", "down jacket",
    "heavy coat", "winter coat", "winter jacket", "thermal jacket", "insulated jacket",
    "tactical jacket", "ski jacket", "snow jacket",
    "shearling", "fur coat", "trench coat",
    "peacoat", "duffle coat", "anorak",
    "מעיל פוך", "מעיל צמר", "מעיל חורף", "מעיל כבד", "מעיל תרמי", "ג'קט חורף", "ז'קט חורף", "פארקה",
    "معطف شتوي", "معطف صوف", "معطف ثقيل",
    "abrigo de invierno", "abrigo de lana", "plumífero",
    "manteau d'hiver", "manteau en laine", "doudoune",
    "wintermantel", "wollmantel", "daunenjacke", "daunenmantel",
    "cappotto invernale", "cappotto di lana", "piumino",
    "casaco de inverno", "sobretudo", "casaco de lã",
    "winterjas", "wollen jas", "donsjas",
    "зимнее пальто", "пуховик", "шуба", "дубленка",
    "羽绒服", "羊毛大衣", "厚外套", "棉服", "派克大衣",
    "ダウンコート", "ダウンジャケット", "ウールコート", "冬用コート",
    "विंटर कोट", "ऊनी कोट", "पफर जैकेट",
)

_LIGHT_LAYER_KEYWORDS = (
    "hoodie", "cardigan", "light jacket", "denim jacket", "bomber",
    "windbreaker", "blazer", "overshirt", "shacket", "zip-up", "pullover",
    "sweater", "sweatshirt", "knit",
    "קפוצ'ון", "קרדיגן", "ג'קט קל", "בלייזר", "סוודר", "סווטשירט",
)

_VEST_WORD_RE = re.compile(r"\bvests?\b", re.IGNORECASE)

_VEST_WAISTCOAT_KEYWORDS = (
    "waistcoat", "gilet", "ווסט", "וסט", "ג'ילט", "ז'ילט",
    "صدرية", "chaleco", "weste", "colete", "жилет", "ベスト", "马甲", "背心",
)

_INSULATED_VEST_KEYWORDS = (
    "puffer", "padded", "quilted", "down", "fleece", "insulated", "thermal",
    "sherpa", "utility", "work", "fishing", "cargo",
    "פוך", "מרופד", "מרופדת", "פליז", "תרמי",
)

_TAILORED_WAISTCOAT_KEYWORDS = (
    "waistcoat", "suit vest", "dress vest", "three-piece", "three piece", "3-piece",
    "tailored", "notched lapel", "lapel", "tuxedo", "blazer", "suit",
    "חליפה", "מחויט", "מחויטת", "דש", "ווסט מחויט", "וסט מחויט", "וסט חליפה",
)

_RAIN_CONDITION_KEYWORDS = (
    "rain", "drizzle", "shower", "storm", "thunderstorm", "wet",
    "גשם", "גשום", "טפטוף", "סערה", "مطر", "غزير",
    "lluvia", "lluvioso", "llovizna", "tormenta",
    "pluie", "pluvieux", "averse", "orage",
    "regen", "regnerisch", "nieselregen", "sturm",
    "pioggia", "piovoso", "temporale",
    "chuva", "chuvoso", "garoa", "tempestade",
    "regenachtig", "motregen", "onweer",
    "дождь", "дождливо", "ливень", "гроза",
    "雨", "下雨", "暴雨", "毛毛雨",
    "小雨", "大雨", "雷雨",
    "बारिश", "वर्षा", "बूंदाबांदी", "तूफान",
)

_WARM_TOP_KEYWORDS = (
    "sweater", "sweatshirt", "hoodie", "pullover", "cardigan", "fleece",
    "knitwear", "turtleneck", "jumper", "thermal", "flannel",
    "long sleeve", "long-sleeve", "longsleeve",
    "סוודר", "סווטשירט", "קפוצ'ון", "קרדיגן", "פליז", "סריג", "גולף",
    "שרוול ארוך", "שרוולים ארוכים", "חולצה ארוכה",
    "كنزة", "سترة", "هودي", "أكمام طويلة",
    "suéter", "sudadera", "manga larga", "pull", "sweat", "manches longues",
    "pullover", "langarm", "maglione", "felpa", "maniche lunghe",
    "свитер", "толстовка", "худи", "длинный рукав", "毛衣", "卫衣", "长袖",
    "セーター", "パーカー", "長袖", "स्वेटर", "हुडी", "फुल स्लीव",
)

_SWEAT_OR_KNIT_KEYWORDS = (
    "sweater", "sweatshirt", "hoodie", "pullover", "cardigan", "fleece",
    "knitwear", "turtleneck", "jumper",
    "סוודר", "סווטשירט", "קפוצ'ון", "קרדיגן", "פליז", "סריג", "גולף",
    "كنزة", "هودي", "suéter", "sudadera", "pull", "sweat", "maglione", "felpa",
    "свитер", "толстовка", "худи", "毛衣", "卫衣", "セーター", "パーカー", "स्वेटर", "हुडी",
)

_SLEEVELESS_KEYWORDS = (
    "tank top", "tank_top", "sleeveless", "crop top", "crop_top",
    "tube top", "tube_top", "camisole", "bralette", "muscle tee",
    "גופייה", "גופיה", "ללא שרוולים", "חולצת בטן", "بدون أكمام",
)

_SHORT_TEE_KEYWORDS = (
    "short sleeve", "short-sleeve", "shortsleeve", "t-shirt", "t shirt",
    "tshirt", "polo", "tee", "שרוול קצר", "שרוולים קצרים", "חולצה קצרה",
    "חולצת טי", "טי שירט", "טישירט", "פולו", "تي شيرت", "تيشيرت", "بولو",
    "أكمام قصيرة", "كم قصير",
)

_EXPLICIT_RAINWEAR_KEYWORDS = (
    # en
    "raincoat", "rain coat", "rain jacket", "rainproof", "rain shell",
    "waterproof", "water-resistant", "water resistant", "storm shell",
    "gore-tex", "goretex", "hardshell", "hard shell",
    # he
    "מעיל גשם", "עמיד למים", "עמיד בגשם", "דוחה מים",
    # ar
    "معطف مطر", "معطف واق من المطر", "جاكيت مطر", "سترة مطر",
    "مقاوم للماء", "ضد الماء", "واقي من المطر",
    # es
    "impermeable", "chubasquero", "chaqueta de lluvia", "chaqueta impermeable",
    # fr
    "imperméable", "k-way", "ciré", "déperlant", "résistant à l'eau",
    # de
    "regenjacke", "regenmantel", "wasserdicht", "wasserabweisend", "hardshelljacke",
    # it
    "impermeabile", "antipioggia", "giacca antipioggia", "idrorepellente",
    # pt
    "impermeável", "impermeavel", "capa de chuva", "jaqueta impermeável", "resistente à água",
    # nl
    "regenjas", "regenjack", "waterdicht", "waterafstotend", "hardshelljas",
    # ru
    "дождевик", "водонепроницаем", "влагозащит", "непромокаем",
    # zh
    "雨衣", "冲锋衣", "防水", "防雨", "硬壳",
    # ja
    "レインコート", "レインジャケット", "カッパ", "防水", "撥水",
    # hi
    "रेनकोट", "बरसाती", "वॉटरप्रूफ", "वाटरप्रूफ", "जलरोधक",
)

_TECHNICAL_WEATHER_SHELL_KEYWORDS = (
    "trench", "windbreaker", "windcoat", "anorak", "parka", "softshell", "soft shell", "shell",
    "מעיל רוח", "פארקה", "טרנץ'",
    "سترة واقية من الرياح", "باركا", "ترنش",
    "gabardina", "cortavientos", "rompevientos",
    "coupe-vent", "windjacke", "funktionsjacke", "softshelljacke",
    "antivento", "giacca a vento", "corta-vento", "anoraque",
    "windjack", "trenchcoat", "softshelljas",
    "ветровка", "плащ", "парка", "анорак", "софтшелл",
    "风衣", "派克大衣", "软壳",
    "ウインドブレーカー", "ウィンドブレーカー", "シェルジャケット", "トレンチコート", "アノラック",
    "विंडब्रेकर",
)

_RAIN_SHELL_KEYWORDS = _EXPLICIT_RAINWEAR_KEYWORDS + _TECHNICAL_WEATHER_SHELL_KEYWORDS + (
    "coat", "jacket", "puffer",
    "מעיל", "ז'קט", "ג'קט",
    "معطف", "جاكيت", "سترة",
    "abrigo", "chaqueta", "cazadora",
    "manteau", "veste", "blouson", "doudoune",
    "übergangsjacke", "mantel", "jacke", "daunenjacke", "steppjacke",
    "cappotto", "giacca", "giubbotto", "piumino",
    "casaco", "jaqueta", "sobretudo",
    "winterjas", "tussenjas", "zomerjas", "overjas", "donsjas", "spijkerjas",
    "куртка", "пальто", "пуховик",
    "外套", "夹克", "大衣", "羽绒服",
    "コート", "ジャケット", "ダウンジャケット",
    "कोट", "जैकेट", "पफर", "ओवरकोट",
)
