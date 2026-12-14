from __future__ import annotations
import logging
import re
logger = logging.getLogger(__name__)

from typing import Any

_VALID_GENDER = {"men", "women", "unisex", "kids"}
_GENDER_ALIASES = {
    # English
    "male": "men", "man": "men", "men": "men", "m": "men", "masculine": "men", "gentleman": "men", "gentlemen": "men",
    "female": "women", "woman": "women", "women": "women", "f": "women", "w": "women", "feminine": "women", "lady": "women", "ladies": "women",
    "uni": "unisex", "unisex": "unisex", "neutral": "unisex", "genderless": "unisex",
    "kid": "kids", "kids": "kids", "child": "kids", "children": "kids", "boy": "kids", "boys": "kids", "girl": "kids", "girls": "kids", "youth": "kids", "toddler": "kids",

    # Hebrew (he)
    "זכר": "men", "גבר": "men", "גברים": "men",
    "נקבה": "women", "אישה": "women", "נשים": "women",
    "יוניסקס": "unisex", "לשני המינים": "unisex",
    "ילד": "kids", "ילדה": "kids", "ילדים": "kids", "ילדות": "kids", "פעוט": "kids",

    # Arabic (ar)
    "ذكر": "men", "رجل": "men", "رجال": "men", "رجالي": "men",
    "أنثى": "women", "امرأة": "women", "نساء": "women", "نسائي": "women",
    "للجنسين": "unisex", "محايد": "unisex",
    "طفل": "kids", "أطفال": "kids", "ولد": "kids", "أولاد": "kids", "بنت": "kids", "بنات": "kids",

    # Spanish (es)
    "hombre": "men", "hombres": "men", "caballero": "men", "masculino": "men",
    "mujer": "women", "mujeres": "women", "dama": "women", "femenino": "women",
    "niño": "kids", "niña": "kids", "niños": "kids", "niñas": "kids", "infantil": "kids",

    # French (fr)
    "homme": "men", "hommes": "men", "masculin": "men",
    "femme": "women", "femmes": "women", "féminin": "women",
    "enfant": "kids", "enfants": "kids", "garçon": "kids", "fille": "kids",

    # German (de)
    "mann": "men", "männer": "men", "herren": "men", "männlich": "men",
    "frau": "women", "frauen": "women", "damen": "women", "weiblich": "women",
    "geschlechtsneutral": "unisex",
    "kind": "kids", "kinder": "kids", "junge": "kids", "mädchen": "kids",

    # Italian (it)
    "uomo": "men", "uomini": "men", "maschile": "men",
    "donna": "women", "donne": "women", "femminile": "women",
    "bambino": "kids", "bambina": "kids", "bambini": "kids", "bambine": "kids",

    # Portuguese (pt)
    "homem": "men", "homens": "men",
    "mulher": "women", "mulheres": "women",
    "criança": "kids", "crianças": "kids", "menino": "kids", "menina": "kids",

    # Dutch (nl)
    "heren": "men",
    "vrouw": "women", "vrouwen": "women",
    "jongen": "kids",

    # Russian (ru)
    "мужской": "men", "мужчины": "men", "мужчина": "men",
    "женский": "women", "женщины": "women", "женщина": "women",
    "унисекс": "unisex",
    "дети": "kids", "детский": "kids", "детская": "kids", "детское": "kids", "ребенок": "kids", "мальчик": "kids", "девочка": "kids",

    # Chinese (zh)
    "男": "men", "男士": "men", "男性": "men", "男生": "men",
    "女": "women", "女士": "women", "女性": "women", "女生": "women",
    "中性": "unisex", "通用": "unisex",
    "儿童": "kids", "童装": "kids", "小孩": "kids", "童": "kids",

    # Japanese (ja)
    "メンズ": "men", "男性": "men",
    "レディース": "women", "女性": "women",
    "ユニセックス": "unisex", "男女兼用": "unisex",
    "キッズ": "kids", "子供": "kids", "子ども": "kids",

    # Hindi (hi)
    "पुरुष": "men", "आदमी": "men", "पुल्लिंग": "men",
    "महिला": "women", "स्त्री": "women", "औरत": "women", "महिलाएं": "women",
    "यूनिसेक्स": "unisex",
    "बच्चे": "kids", "बच्चा": "kids", "बाल": "kids",
}


def resolve_garment_gender(val: Any) -> str | None:
    """Normalize user object, dict, or raw string to 'men' | 'women' | 'unisex' | 'kids' | None."""
    if not val:
        return None
    if isinstance(val, dict):
        raw = val.get("gender") or val.get("sex") or val.get("avatar_gender")
        if not raw and isinstance(val.get("profile"), dict):
            raw = val["profile"].get("gender") or val["profile"].get("sex")
    else:
        raw = val
    if not raw:
        return None
    s = str(raw).strip().lower()
    if s in _VALID_GENDER:
        return s
    return _GENDER_ALIASES.get(s)


_FEMININE_CUT_KEYWORDS = {
    "skirt", "blouse", "heels", "pumps", "stiletto", "stilettos",
    "sandal", "sandals", "strappy sandals", "heeled sandals", "open-toe sandals", "gladiator sandals",
    "wedges", "wedge sandals", "espadrilles", "mules", "heeled mules", "open-toe", "peep-toe",
    "knee-high boots", "over-the-knee boots", "thigh-high boots",
    "kimono", "robe", "kaftan", "sarong", "pleated skirt", "midi skirt", "maxi skirt",
    "peplum", "sweetheart", "bra", "camisole", "corset", "lingerie", "halter",
    "crop top", "cropped top", "croptop", "crop-top", "crop", "bustier", "bralette",
    "cropped blazer", "crop blazer", "bolero", "shrug", "tights", "stockings", "pantyhose",
    "tunic", "babydoll", "floral crop", "tube top", "slip dress",
    "floral top", "floral print top", "floral print shirt", "floral shirt", "floral blouse",
    "floral tee", "floral t-shirt", "floral print t-shirt", "floral lace",
    "lace top", "lace blouse", "lace shirt", "puff sleeve", "ruffle", "ruffled", "chiffon",
    "scallop", "bell sleeve", "off-shoulder", "off the shoulder", "cold shoulder",
    "handbag", "purse", "clutch", "tote bag", "shoulder bag", "crossbody bag", "satchel", "hobo bag",
    "skinny jeans", "jeggings",
    # Hebrew (he)
    "בלוזה", "שמלה", "חצאית", "עקב", "עקבים", "חזייה", "מחוך", "סנדל", "סנדלים",
    "תיק יד", "תיק צד", "תיק כתף", "קלאץ'", "ארנק", "סקיני", "ג'ינס סקיני",
    "חולצת בטן", "טוניקה", "סטרפלס", "גופיית בטן", "פרחוני", "תחרה", "חולצה פרחונית",
    "גרביונים", "שראג", "בולרו",
    # Arabic (ar)
    "تنورة", "فستان", "بلوزة", "حذاء كعب", "كعب عالي", "حقيبة يد", "حمالة صدر",
    # Spanish (es)
    "falda", "vestido", "blusa", "tacones", "tacón", "bolso", "sujetador",
    # French (fr)
    "jupe", "robe", "blouse", "talons", "sac à main", "soutien-gorge",
    # German (de)
    "rock", "kleid", "bluse", "pumps", "high heels", "handtasche", "bh",
    # Italian (it)
    "gonna", "abito", "camicetta", "tacchi", "borsa a mano", "reggiseno",
    # Portuguese (pt)
    "saia", "vestido", "blusa", "saltos", "bolsa de mão", "sutiã",
    # Dutch (nl)
    "rok", "jurk", "blouse", "hakken", "handtas", "beha",
    # Russian (ru)
    "юбка", "платье", "блузка", "каблуки", "туфли на каблуке", "дамская сумочка", "бюстгальтер",
    # Chinese (zh)
    "半身裙", "连衣裙", "短裙", "女式衬衫", "高跟鞋", "手提包", "文胸",
    # Japanese (ja)
    "スカート", "ワンピース", "ブラウス", "ハイヒール", "パンプス", "ハンドバッグ", "ブラジャー",
    # Hindi (hi)
    "स्कर्ट", "साड़ी", "लहंगा", "ब्लाउज", "ऊँची एड़ी", "हैंडबैग",
}
_MASCULINE_CUT_KEYWORDS = {
    "boxers", "briefs", "tuxedo", "בוקסר", "טוקסידו",
    "بدلة سهرة", "bóxer", "esmoquin", "caleçon", "smoking",
    "boxershorts", "frack", "boxershort", "боксеры", "смокинг",
    "平角裤", "四角裤", "燕尾服", "ボクサーパンツ", "タキシード",
    "बॉक्सर", "टक्सीडो",
    "sherwani", "thobe", "dishdasha", "kandora", "dhoti", "lungi", "kurta",
    "ת'וב", "דשדאשה", "שרוואני", "קורטה", "शेरवानी", "कुर्ता",
}
_UNISEX_CUT_KEYWORDS = {
    "athletic tank top", "athletic tank", "tank top", "singlet", "running tank",
    "gym tank", "sports tank", "workout tank", "גופיית ספורט", "גופיית ריצה",
}


def is_distinctly_feminine_garment(
    cat: str | None,
    sub: str | None,
    itype: str | None,
    name: str | None = None,
    full_text: str | None = None,
    pattern: str | None = None,
) -> bool:
    """Check if a garment is strictly feminine by silhouette/design."""
    cat_l = str(cat or "").strip().lower()
    sub_l = str(sub or "").strip().lower()
    it_l = str(itype or "").strip().lower()
    pat_l = str(pattern or "").strip().lower()
    extra_l = f"{name or ''} {full_text or ''} {pat_l}".lower()
    joined = f"{cat_l} {sub_l} {it_l} {extra_l}"

    # Footwear, tops, bottoms, socks that have "dress" in the name are formal/dressy, NOT dresses
    is_dress_compound = any(
        w in f"{cat_l} {sub_l} {it_l}"
        for w in ("shoe", "shirt", "pant", "trouser", "sock", "vest", "boot", "suit", "jacket", "tie")
    )

    is_dress = (
        (
            cat_l in {"full body", "dress"}
            or sub_l in {"dress", "dresses", "sundress", "gown", "שמלה", "שמלות"}
            or it_l in {"dress", "dresses", "sundress", "gown", "שמלה", "שמלות"}
            or it_l.endswith(" dress")
            or it_l.endswith(" gown")
            or "sundress" in it_l
        )
        and not is_dress_compound
    )
    if is_dress:
        return True

    if any(c in joined for c in _FEMININE_CUT_KEYWORDS):
        return True

    from .wearable_taxonomy import has_specific_hijab_keyword
    if has_specific_hijab_keyword(joined):
        return True

    # Tops, shirts, tees, or blouses with floral patterns or lace styling are distinctly feminine
    if any(w in joined for w in ("floral", "פרחוני", "lace", "תחרה", "ruffle", "ruffles", "frill", "peplum", "sweetheart", "off-shoulder", "puff sleeve", "flutter", "wrap top", "wrap blouse")):
        if any(w in joined for w in ("top", "shirt", "blouse", "crop", "skirt", "cami", "tee", "t-shirt", "chiffon")):
            return True

    if pat_l == "floral" and (cat_l == "top" or any(w in joined for w in ("top", "shirt", "tee", "blouse", "t-shirt"))):
        return True

    return False


def is_distinctly_unisex_garment(
    cat: str | None,
    sub: str | None,
    itype: str | None,
    name: str | None = None,
    full_text: str | None = None,
    pattern: str | None = None,
) -> bool:
    """Check if a garment is distinctly unisex (activewear tanks, singlets, etc.)."""
    cat_l = str(cat or "").strip().lower()
    sub_l = str(sub or "").strip().lower()
    it_l = str(itype or "").strip().lower()
    extra_l = f"{name or ''} {full_text or ''}".lower()
    joined = f"{cat_l} {sub_l} {it_l} {extra_l}"

    # If it has a feminine cut (crop top, floral shirt, camisole, lingerie, etc.), it's not unisex
    if is_distinctly_feminine_garment(cat, sub, itype, name=name, full_text=full_text, pattern=pattern):
        return False
    if any(k in joined for k in _FEMININE_CUT_KEYWORDS):
        return False
    return any(c in joined for c in _UNISEX_CUT_KEYWORDS)


def is_distinctly_masculine_garment(
    cat: str | None,
    sub: str | None,
    itype: str | None,
    name: str | None = None,
    full_text: str | None = None,
) -> bool:
    """Check if a garment is strictly masculine by silhouette/design."""
    sub_l = str(sub or "").strip().lower()
    it_l = str(itype or "").strip().lower()
    name_l = str(name or "").strip().lower()
    full_l = str(full_text or "").strip().lower()
    joined = f"{sub_l} {it_l} {name_l} {full_l}"
    if any(c in joined for c in _MASCULINE_CUT_KEYWORDS):
        # Prevent false matching if explicit female kurti or woman garment
        if not any(fw in joined for fw in ("kurti", "women", "woman", "ladies", "נשים", "לאישה", "نساء")):
            return True
    if any(w in joined for w in (
        "men's", "mens", "for men", "גברים", "לגבר", "للرجال", "رجالي"
    )):
        if not any(fw in joined for fw in ("women", "woman", "ladies", "נשים", "לאישה", "نساء")):
            return True
    return False



_CAPTION_TEMPLATES = {
    "en": {
        "coat": "Tailored {name} with classic silhouette and structured detailing.",
        "footwear": "Classic {name} featuring comfortable everyday styling.",
        "accessories": "{name} adding an essential finishing touch to any look.",
        "default": "{name} in versatile everyday styling.",
        "fallback_name": "garment",
    },
    "he": {
        "coat": "{name} מחויט ומעוצב בגזרה מחמיאה וקלאסית.",
        "footwear": "{name} בעל עיצוב אופנתי ונוח לשימוש יומיומי.",
        "accessories": "{name} המוסיף טאץ' מיוחד וסטייל לכל הופעה.",
        "default": "{name} ורסטילי ונוח בעיצוב מוקפד ונקי.",
        "fallback_name": "פריט",
    },
    "ar": {
        "coat": "{name} مصمم بقصة أنيقة ومتقنة ولمسات كلاسيكية.",
        "footwear": "{name} بتصميم أنيق ومريح للاستخدام اليومي.",
        "accessories": "{name} يضفي لمسة من الأناقة والجاذبية على أي إطلالة.",
        "default": "{name} عملي ومريح بتصميم متقن وعصري.",
        "fallback_name": "قطعة ملابس",
    },
    "de": {
        "coat": "Ein maßgeschneiderter {name} mit eleganter Silhouette und raffinierten Knöpfen.",
        "footwear": "Klassische {name} mit stilvollem Design und hohem Tragekomfort.",
        "accessories": "Ein eleganter {name}, der jedem Outfit eine stilvolle Note verleiht.",
        "default": "Ein vielseitiger {name} mit durchdachter Passform und klarem Design.",
        "fallback_name": "Kleidungsstück",
    },
    "es": {
        "coat": "Un elegante {name} con silueta estructurada y acabados de sastrería.",
        "footwear": "{name} con estilo contemporáneo y confort óptimo para el día a día.",
        "accessories": "Un distinguido {name} que aporta sofisticación a cualquier conjunto.",
        "default": "Un versátil {name} con proporciones equilibradas y diseño impecable.",
        "fallback_name": "prenda",
    },
    "fr": {
        "coat": "Une pièce élégante : {name} à la coupe structurée et aux finitions soignées.",
        "footwear": "{name} au style intemporel offrant confort et élégance au quotidien.",
        "accessories": "Un superbe {name} qui apporte une touche de raffinement à votre tenue.",
        "default": "Un modèle polyvalent : {name} aux proportions harmonieuses et au design épuré.",
        "fallback_name": "vêtement",
    },
    "hi": {
        "coat": "एक आकर्षक {name} जो संरचित बनावट और क्लासिक शैली से तैयार किया गया है।",
        "footwear": "स्टाइलिश और आरामदायक {name}, दैनिक उपयोग के लिए एकदम उपयुक्त।",
        "accessories": "एक सुरुचिपूर्ण {name} जो किसी भी परिधान में परिष्कार जोड़ता है।",
        "default": "एक बहुमुखी और सुंदर {name}, उत्तम फिट और सुरुचिपूर्ण डिज़ाइन के साथ।",
        "fallback_name": "परिधान",
    },
    "it": {
        "coat": "Un capo sartoriale : {name} dal taglio strutturato e dai dettagli ricercati.",
        "footwear": "{name} dallo stile sofisticato, ideale per unire comfort ed eleganza quotidiana.",
        "accessories": "Un elegante {name} che dona un tocco di raffinatezza a qualsiasi look.",
        "default": "Un capo versatile : {name} caratterizzato da linee pulite e proporzioni armoniose.",
        "fallback_name": "capo",
    },
    "ja": {
        "coat": "洗練されたシルエットと上質なディテールが魅力の{name}。",
        "footwear": "スタイリッシュなデザインで日常使いに最適な履き心地の{name}。",
        "accessories": "どんな装いにも洗練されたアクセントを添えるエレガントな{name}。",
        "default": "すっきりとしたプロポーションと汎用性の高いデザインが特徴の{name}。",
        "fallback_name": "アイテム",
    },
    "nl": {
        "coat": "Een getailleerde {name} met een gestructureerd silhouet en verfijnde afwerking.",
        "footwear": "Stijlvolle {name} met een tijdloos ontwerp en optimaal draagcomfort.",
        "accessories": "Een elegante {name} die een verfijnde toets toevoegt aan elke outfit.",
        "default": "Een veelzijdige {name} met doordachte proporties en een strak design.",
        "fallback_name": "kledingstuk",
    },
    "pt": {
        "coat": "Um elegante {name} com corte estruturado e acabamento impecável.",
        "footwear": "{name} clássico, que combina estilo moderno com conforto para o dia a dia.",
        "accessories": "Um charmoso {name} que confere sofisticação a qualquer combinação.",
        "default": "Um versátil {name} projetado com proporções equilibradas e design atemporal.",
        "fallback_name": "peça",
    },
    "ru": {
        "coat": "Элегантный {name} структурированного кроя с утонченными деталями.",
        "footwear": "Стильные {name}, сочетающие современный дизайн и комфорт на каждый день.",
        "accessories": "Изысканный {name}, добавляющий выразительный акцент любому образу.",
        "default": "Универсальный {name} гармоничных пропорций с лаконичным дизайном.",
        "fallback_name": "предмет гардероба",
    },
    "zh": {
        "coat": "版型挺括、剪裁利落的经典款{name}。",
        "footwear": "兼顾时尚设计与日常舒适穿着体验的{name}。",
        "accessories": "为任意穿搭增添优雅与精致细节的{name}。",
        "default": "比例协调、简约百搭的质感{name}。",
        "fallback_name": "单品",
    },
}


def _clean_truncated_caption(caption: str | None) -> str:
    """Ensure caption is a complete, well-formed sentence ending with proper punctuation.
    
    Removes trailing truncated fragments (e.g. 'offers a comfortable and d)')
    and repairs incomplete grammar caused by max_token limits.
    """
    if not caption:
        return ""
    text = str(caption).strip()
    if not text:
        return ""

    # Strip any dangling quotes, trailing commas, dashes, colons, or semicolons
    text = re.sub(r'[\s",\-_:;]+$', '', text)

    # Strip hanging unclosed parentheses/brackets (e.g. "and d)")
    if text.endswith(")") and "(" not in text:
        text = text[:-1].rstrip()
    if text.endswith("]") and "[" not in text:
        text = text[:-1].rstrip()

    # Check if there is already a sentence terminator followed by a broken trailing fragment
    # e.g. "A floral print blouse with soft fabric. It features a relaxed fit and"
    sentence_endings = [m.end() for m in re.finditer(r'[.!?。۔](\s|$)', text)]
    if sentence_endings:
        last_end = sentence_endings[-1]
        trailing = text[last_end:].strip()
        # If there's a trailing fragment without sentence termination, check if it's incomplete
        if trailing:
            trailing_words = trailing.split()
            last_word = trailing_words[-1].lower() if trailing_words else ""
            if len(trailing_words) <= 6 or last_word in ("and", "with", "for", "the", "a", "an", "or", "in", "to", "of", "d", "is", "its", "offers", "ו", "עם", "של"):
                text = text[:last_end].strip()

    # Strip dangling trailing 1-2 letter fragments preceded by conjunction/preposition (e.g. "and d", "with a", "for s")
    text = re.sub(r'\s+(?:and|with|for|or|the|in|on|at|to|of|a|an)\s+[a-zA-Z]{1,2}$', '', text, flags=re.IGNORECASE).rstrip()

    # Strip dangling trailing conjunctions/prepositions
    text = re.sub(r'\s+(?:and|with|for|or|in|on|at|to|of|the|a|an|but|ו|עם|של|ב|ל|על)$', '', text, flags=re.IGNORECASE).rstrip()

    # Sanitize known phonetic garbles
    if "קרוז דומים" in text:
        text = text.replace("קרוז דומים", 'דגמ"ח')

    # If Hebrew caption contains isolated English color, garment terms, or leaked dress_code enums, localize them
    if any("\u0590" <= ch <= "\u05ea" for ch in text):
        _en_to_he_terms = {
            r'[\.\s]*\bsmart-casual\b[\.\s]*': ' אלגנטי ',
            r'[\.\s]*\bsmart casual\b[\.\s]*': ' אלגנטי ',
            r'[\.\s]*(?<!smart[- ])\bcasual\b[\.\s]*': ' יומיומי ',
            r'[\.\s]*\bformal\b[\.\s]*': ' רשמי ',
            r'[\.\s]*\bathletic\b[\.\s]*': ' ספורטיבי ',
            r'[\.\s]*\bbusiness\b[\.\s]*': ' עסקי ',
            r'[\.\s]*\bloungewear\b[\.\s]*': ' נוח ',
            r'\bnavy\b': 'כחול נייבי',
            r'\bblack\b': 'שחור',
            r'\bwhite\b': 'לבן',
            r'\bblue\b': 'כחול',
            r'\bbrown\b': 'חום',
            r'\bgreen\b': 'ירוק',
            r'\bgray\b': 'אפור',
            r'\bgrey\b': 'אפור',
            r'\bbeige\b': "בז'",
            r'\bolive\b': 'זית',
            r'\bkhaki\b': 'חאקי',
            r'\bcamo\b': 'הסוואה',
            r'\bcamouflage\b': 'הסוואה',
            r'\bcargo\b': 'דגמ"ח',
            r'\bjackets?\b': "ז'קט",
            r'\bt-?shirts?\b': 'חולצת טי',
            r'\bshirts?\b': 'חולצה',
            r'\bpants?\b': 'מכנסיים',
            r'\btrousers?\b': 'מכנסיים',
            r'\bjeans?\b': "ג'ינס",
            r'\bshoes?\b': 'נעליים',
            r'\bsneakers?\b': 'סניקרס',
            r'\bboots?\b': 'מגפיים',
            r'\bloafers?\b': 'מוקסינים',
            r'\bhandbags?\b': 'תיק יד',
            r'\bbags?\b': 'תיק',
            r'\bskirts?\b': 'חצאית',
            r'\bdresses?\b': 'שמלה',
        }
        for pat, rep in _en_to_he_terms.items():
            text = re.sub(pat, rep, text, flags=re.IGNORECASE)

        # Fix plural agreement for common Hebrew plurals (ג'ינס, מכנסיים, נעליים, מגפיים, סניקרס)
        if any(w in text for w in ("ג'ינס", "מכנסיים", "נעליים", "מגפיים", "סניקרס", "סנדלים")):
            text = re.sub(r'\bהמתאים\b', 'המתאימים', text)
            text = re.sub(r'\bמתאים\b', 'מתאימים', text)

        # Normalize whitespace and strip bidi-punctuated edges
        text = re.sub(r'\s+', ' ', text).strip()
        text = re.sub(r'^[\.\,\s\-]+|[\.\,\s\-]+$', '', text).strip()

    # Remove any trailing dangling English enum words across all languages (e.g. "style .casual")
    text = re.sub(r'[\.\s\-_]+(?:casual|smart-casual|formal|athletic|business|loungewear)[\.\s\-_]*$', '', text, flags=re.IGNORECASE).strip()

    # Ensure text ends with a single sentence terminator
    if text and text[-1] not in ".!?。۔":
        text += "."

    return text


def _canonical_tag_key(tag: Any) -> str:
    """Return a lowercased, un-punctuated, stemmed canonical key for a tag to detect semantic duplicates."""
    if not tag or not isinstance(tag, str):
        return ""
    s = str(tag).strip().lower()
    s = re.sub(r"[\s\-_]+", " ", s)
    # Strip common plural suffixes
    if s.endswith("ies") and len(s) > 4:
        s = s[:-3] + "y"
    elif s.endswith("es") and len(s) > 3 and not s.endswith(("ss", "us", "is")):
        s = s[:-2]
    elif s.endswith("s") and len(s) > 2 and not s.endswith(("ss", "us", "is")):
        s = s[:-1]

    synonyms = {
        "pant": "trouser",
        "trouser": "trouser",
        "trousers": "trouser",
        "slacks": "trouser",
        "jean": "jeans",
        "tee": "t-shirt",
        "tshirt": "t-shirt",
        "t shirt": "t-shirt",
        "shirt": "shirt",
        "belt": "belt",
        "shoe": "shoe",
        "boot": "boot",
        "sneaker": "sneaker",
        "trainer": "sneaker",
        "sandal": "sandal",
        "sweater": "sweater",
        "jacket": "jacket",
        "coat": "coat",
        "bag": "bag",
        "handbag": "bag",
        "autumn": "fall",
        "gray": "grey",
    }
    return synonyms.get(s, s)


_HE_COLOR_DICT: dict[str, str] = {
    "white": "לבן", "black": "שחור", "grey": "אפור", "gray": "אפור", "light_grey": "אפור בהיר", "light_gray": "אפור בהיר",
    "dark_grey": "אפור כהה", "dark_gray": "אפור כהה", "charcoal": "פחם", "anthracite": "אנתרציט",
    "burgundy": "בורדו", "bordeaux": "בורדו", "maroon": "בורדו", "wine": "בורדו", "brown": "חום",
    "chocolate": "חום שוקולד", "cognac": "קוניאק", "camel": "קאמל", "tan": "חום בהיר", "wheat": "חיטה",
    "sand": "חול", "blue": "כחול", "light_blue": "תכלת", "sky_blue": "תכלת", "baby_blue": "תכלת",
    "powder_blue": "תכלת בהיר", "dark_blue": "כחול כהה", "navy": "כחול נייבי", "navy_blue": "כחול נייבי",
    "midnight_blue": "כחול לילה", "royal_blue": "כחול רויאל", "cobalt": "כחול קובלט", "indigo": "אינדיגו",
    "denim": "דנים", "green": "ירוק", "olive": "זית", "olive_green": "ירוק זית", "dark_green": "ירוק כהה",
    "forest_green": "ירוק יער", "khaki": "חאקי", "emerald": "ברקת", "sage": "מרווה", "mint": "מנטה",
    "lime": "ליים", "seafoam": "קצף ים", "red": "אדום", "crimson": "שני", "scarlet": "שני", "ruby": "רובין",
    "pink": "ורוד", "light_pink": "ורוד בהיר", "dusty_pink": "ורוד עתיק", "fuchsia": "פוקסיה",
    "magenta": "מג'נטה", "coral": "קורל", "salmon": "סלמון", "rose": "ורד", "blush": "בלאש",
    "yellow": "צהוב", "mustard": "חרדל", "gold": "זהב", "orange": "כתום", "rust": "חלודה",
    "copper": "נחושת", "terracotta": "טרקוטה", "peach": "אפרסק", "purple": "סגול", "violet": "סגול כהה",
    "lavender": "לבנדר", "lilac": "לילך", "plum": "שזיף", "mauve": "מוב", "beige": "בז'", "cream": "שמנת",
    "ivory": "שנהב", "off_white": "אוף-ווייט", "ecru": "שמנת", "taupe": "טופ", "silver": "כסף",
    "multicolor": "צבעוני", "multicolored": "צבעוני", "nude": "בז' בהיר", "ניוד": "בז' בהיר", "light_beige": "בז' בהיר",
}
he_color_dict = _HE_COLOR_DICT

_CANONICAL_MATERIAL_MAP: dict[str, str] = {
    # Leather & Faux Leather
    "革": "Leather", "皮革": "Leather", "皮": "Leather",
    "עור": "Leather", "جلد": "Leather", "cuir": "Leather", "leder": "Leather",
    "cuero": "Leather", "couro": "Leather", "pelle": "Leather", "кожа": "Leather", "चमड़ा": "Leather",
    "cuero sintético": "Faux Leather", "cuero sintetico": "Faux Leather", "polipiel": "Faux Leather",
    "similcuero": "Faux Leather", "piel": "Leather", "עור סינתטי": "Faux Leather", "עור מלאכותי": "Faux Leather",
    "דמוי עור": "Faux Leather", "кожзам": "Faux Leather", "искусственная кожа": "Faux Leather",
    # Suede
    "ante": "Suede", "gamuza": "Suede", "gamuza sintética": "Suede", "gamuza sintetica": "Suede",
    "daim": "Suede", "veloursleder": "Suede", "wildleder": "Suede", "rauhleder": "Suede",
    "camoscio": "Suede", "scamosciato": "Suede", "замша": "Suede", "זמש": "Suede",
    "זמש סינתטי": "Suede", "עור הפוך": "Suede",
    # Rubber
    "caucho": "Rubber", "goma": "Rubber", "suela de goma": "Rubber",
    "caoutchouc": "Rubber", "gummi": "Rubber", "gomma": "Rubber", "резина": "Rubber", "גומי": "Rubber",
    # Patent Leather
    "charol": "Patent Leather", "cuero acharolado": "Patent Leather", "cuir verni": "Patent Leather",
    "lackleder": "Patent Leather", "vernice": "Patent Leather", "lucido": "Patent Leather",
    "лакированная кожа": "Patent Leather", "עור לכה": "Patent Leather",
    # Velvet
    "terciopelo": "Velvet", "velours": "Velvet", "samt": "Velvet", "velluto": "Velvet",
    "бархат": "Velvet", "קטיפה": "Velvet",
    # Satin
    "satén": "Satin", "saten": "Satin", "raso": "Satin", "атлас": "Satin", "סאטן": "Satin",
    # Canvas
    "lona": "Canvas", "toile": "Canvas", "leinwand": "Canvas", "tela": "Canvas",
    "холст": "Canvas", "парусина": "Canvas", "קנבס": "Canvas",
    # Corduroy
    "pana": "Corduroy", "velours côtelé": "Corduroy", "cord": "Corduroy",
    "velluto a coste": "Corduroy", "вельвет": "Corduroy", "קורדרוי": "Corduroy",
    # Lace
    "encaje": "Lace", "dentelle": "Lace", "spitze": "Lace", "merletto": "Lace",
    "кружево": "Lace", "תחרה": "Lace",
    # Mesh
    "malla": "Mesh", "maille": "Mesh", "netz": "Mesh", "сетка": "Mesh", "רשת": "Mesh",
    # Cotton
    "כותנה": "Cotton", "قطן": "Cotton", "coton": "Cotton", "baumwolle": "Cotton",
    "algodón": "Cotton", "algodao": "Cotton", "cotone": "Cotton", "хлопок": "Cotton", "कपास": "Cotton", "綿": "Cotton", "棉": "Cotton",
    # Wool
    "צמר": "Wool", "صوف": "Wool", "laine": "Wool", "wolle": "Wool", "lana": "Wool",
    "шерсть": "Wool", "ऊन": "Wool", "ウール": "Wool", "羊毛": "Wool",
    # Silk
    "משי": "Silk", "حرير": "Silk", "soie": "Silk", "seide": "Silk", "seda": "Silk",
    "seta": "Silk", "шелк": "Silk", "шёлк": "Silk", "रेशम": "Silk", "シルク": "Silk", "丝": "Silk",
    # Linen
    "פשתן": "Linen", "كتان": "Linen", "lin": "Linen", "leinen": "Linen", "lino": "Linen",
    "лен": "Linen", "лён": "Linen", "सन": "Linen", "לינן": "Linen", "リネン": "Linen", "亚麻": "Linen",
    # Denim
    "דנים": "Denim", "ג'ינס": "Denim", "גינס": "Denim", "джинс": "Denim", "डेनिम": "Denim", "デニム": "Denim", "牛仔": "Denim",
    # Polyester & Synthetic
    "פוליאסטר": "Polyester", "בוליסטר": "Polyester", "полиэстер": "Polyester", "पॉलिएस्टर": "Polyester", "ポリエステル": "Polyester", "聚酯": "Polyester",
    "ניילון": "Nylon", "ناילון": "Nylon", "нейлон": "Nylon", "नायलॉन": "Nylon", "ナイロン": "Nylon", "锦纶": "Nylon",
    "סינתטי": "Synthetic", "סינטטי": "Synthetic", "synthetic": "Synthetic", "synthetisch": "Synthetic",
    "synthétique": "Synthetic", "sintético": "Synthetic", "sintetico": "Synthetic", "синтетика": "Synthetic",
    "синтетический": "Synthetic", "синтетическое": "Synthetic", "اصطनाعي": "Synthetic", "合成": "Synthetic",
}

_CANONICAL_COLOR_MAP: dict[str, str] = {
    # Spanish
    "negro": "Black", "negra": "Black", "blanco": "White", "blanca": "White",
    "gris": "Grey", "azul": "Blue", "rojo": "Red", "roja": "Red",
    "verde": "Green", "amarillo": "Yellow", "amarilla": "Yellow",
    "marrón": "Brown", "marron": "Brown", "pardo": "Brown", "castaño": "Brown",
    "beige": "Beige", "béis": "Beige", "crema": "Cream",
    "rosa": "Pink", "rosado": "Pink", "rosada": "Pink",
    "morado": "Purple", "morada": "Purple", "violeta": "Purple", "púrpura": "Purple", "purpura": "Purple",
    "naranja": "Orange", "anaranjado": "Orange",
    "dorado": "Gold", "dorada": "Gold", "oro": "Gold",
    "plateado": "Silver", "plateada": "Silver", "plata": "Silver",
    # French
    "noir": "Black", "noire": "Black", "blanc": "White", "blanche": "White",
    "grise": "Grey", "bleu": "Blue", "bleue": "Blue",
    "rouge": "Red", "vert": "Green", "verte": "Green", "jaune": "Yellow",
    "brun": "Brown", "violet": "Purple",
    # German
    "schwarz": "Black", "weiß": "White", "weiss": "White", "grau": "Grey",
    "blau": "Blue", "rot": "Red", "grün": "Green", "gruen": "Green",
    "gelb": "Yellow", "braun": "Brown", "lila": "Purple", "silber": "Silver",
    # Italian
    "nero": "Black", "nera": "Black", "bianco": "White", "bianca": "White",
    "grigio": "Grey", "grigia": "Grey", "blu": "Blue", "azzurro": "Blue",
    "rosso": "Red", "rossa": "Red", "giallo": "Yellow", "gialla": "Yellow",
    "marrone": "Brown", "viola": "Purple",
    # Russian
    "черный": "Black", "чёрный": "Black", "черная": "Black", "чёрная": "Black",
    "белый": "White", "белая": "White", "серый": "Grey", "серая": "Grey",
    "синий": "Blue", "синяя": "Blue", "голубой": "Light Blue",
    "красный": "Red", "красная": "Red", "зеленый": "Green", "зелёный": "Green",
    "желтый": "Yellow", "жёлтый": "Yellow", "коричневый": "Brown",
    "розовый": "Pink", "фиолетовый": "Purple", "оранжевый": "Orange",
    # Hebrew
    "שחור": "Black", "שחורה": "Black", "לבן": "White", "לבנה": "White",
    "אפור": "Grey", "אפורה": "Grey", "כחול": "Blue", "כחולה": "Blue", "תכלת": "Light Blue",
    "אדום": "Red", "אדומה": "Red", "ירוק": "Green", "ירוקה": "Green",
    "צהוב": "Yellow", "צהובה": "Yellow", "חום": "Brown", "חומה": "Brown",
    "ורוד": "Pink", "ורודה": "Pink", "סגול": "Purple", "סגולה": "Purple",
    "כתום": "Orange", "כתומה": "Orange", "זהב": "Gold", "כסף": "Silver", "nude": "Beige", "ניוד": "Beige",
}


_CORRUPTED_COLOR_ALIASES: dict[str, str] = {
    "אlפור": "אפור",
    "אiפור": "אפור",
    "א1פור": "אפור",
    "א|פור": "אפור",
    "lבן": "לבן",
    "iבן": "לבן",
    "שחoר": "שחור",
    "כחoל": "כחול",
}


def _clean_color_name(raw_name: str, language: str | None = None) -> str:
    if not raw_name:
        return ""
    name_clean = str(raw_name).strip()
    norm = _CORRUPTED_COLOR_ALIASES.get(name_clean.lower(), name_clean.lower())
    lang = (language or "en").lower().strip()
    if "ניוד" in norm:
        return "בז' בהיר"
    if lang in ("he", "iw"):
        if norm in ("nude", "בצבע ניוד", "בגוון ניוד", "ניוד בהיר", "nude light"):
            return "בז' בהיר"
        if norm in ("בז", "בז'", "beige"):
            return "בז'"
    if lang in ("en", "eng") or lang not in ("he", "iw", "ar", "es", "fr", "de", "it", "ru", "ja", "zh", "hi", "nl", "pt"):
        mapped = _CANONICAL_COLOR_MAP.get(norm)
        if mapped:
            return mapped
    return _CANONICAL_COLOR_MAP.get(norm, _CORRUPTED_COLOR_ALIASES.get(name_clean.lower(), name_clean.title()))


def _clean_material_name(raw_name: str) -> str:
    if not raw_name:
        return ""
    name_clean = str(raw_name).strip()
    return _CANONICAL_MATERIAL_MAP.get(name_clean.lower(), _CANONICAL_MATERIAL_MAP.get(name_clean, name_clean.title()))


def normalize_weighted_tags(tags: Any, is_color: bool = False, language: str | None = None) -> list[dict[str, Any]]:
    """Normalize a list of tags (strings or {name, pct} dicts) so that:
    1. Every entry is a dict {"name": str, "pct": int}.
    2. Missing, None, or 0 percentages are inferred.
    3. The sum of all percentages is strictly 100%.
    """
    if not tags:
        return []

    if isinstance(tags, str):
        tags = [tags]
    if not isinstance(tags, list):
        return []

    clean_fn = (lambda s: _clean_color_name(s, language=language)) if is_color else _clean_material_name
    clean: list[dict[str, Any]] = []
    for item in tags:
        if isinstance(item, str) and item.strip():
            clean.append({"name": clean_fn(item), "pct": None})
        elif isinstance(item, dict) and item.get("name"):
            pct_val = item.get("pct")
            try:
                pct_int = int(pct_val) if pct_val is not None else None
            except (ValueError, TypeError):
                pct_int = None
            entry = dict(item)
            entry["name"] = clean_fn(str(item.get("name", "")))
            entry["pct"] = pct_int
            clean.append(entry)

    if not clean:
        return []

    if len(clean) == 1:
        clean[0]["pct"] = 100
        return clean

    known_sum = sum(c["pct"] for c in clean if c.get("pct") is not None and c["pct"] > 0)
    unassigned = [c for c in clean if c.get("pct") is None or c.get("pct") <= 0]

    if not unassigned and known_sum == 100:
        return clean

    if known_sum > 0 and known_sum < 100 and unassigned:
        rem = 100 - known_sum
        share = rem // len(unassigned)
        distributed = 0
        for i, c in enumerate(unassigned):
            if i == len(unassigned) - 1:
                c["pct"] = rem - distributed
            else:
                c["pct"] = share
                distributed += share
        return clean

    # All unassigned or invalid sum: distribute sensibly so first is dominant
    if len(clean) == 2:
        clean[0]["pct"] = 70
        clean[1]["pct"] = 30
    elif len(clean) == 3:
        clean[0]["pct"] = 60
        clean[1]["pct"] = 25
        clean[2]["pct"] = 15
    elif len(clean) == 4:
        clean[0]["pct"] = 50
        clean[1]["pct"] = 25
        clean[2]["pct"] = 15
        clean[3]["pct"] = 10
    else:
        share = 100 // len(clean)
        rem = 100 % len(clean)
        for i, c in enumerate(clean):
            c["pct"] = share + (rem if i == 0 else 0)

    return clean


def sanitize_fabric_materials(
    materials: Any,
    *,
    category: str | None = None,
    sub_category: str | None = None,
    item_type: str | None = None,
    full_text: str = "",
) -> list[dict[str, Any]]:
    """Sanitize fabric_materials against physically impossible combinations.

    Guarantees:
    - Footwear (heels/pumps/shoes/boots) never has Cotton (replaced with Leather or Suede).
    - Bags/Purses never default to generic 100% Polyester/Cotton (replaced with Leather or Faux Leather).
    - Knitwear/Sweaters never default to flat 100% Cotton (replaced with realistic knit yarn/blend).
    - Jeans always have Denim.
    - Percentages always sum strictly to 100%.
    """
    normalized = normalize_weighted_tags(materials) if materials else []
    cat_low = (category or "").lower()
    sub_low = (sub_category or "").lower()
    itype_low = (item_type or "").lower()
    text_low = f"{full_text} {sub_low} {itype_low}".lower()

    if not normalized:
        # Fallbacks when completely empty
        if cat_low == "footwear" or any(w in text_low for w in ("shoe", "heel", "pump", "boot", "loafer", "oxford", "sandal", "נעלי", "עקב", "מגפ")):
            return [{"name": "Suede", "pct": 100}] if any(w in text_low for w in ("suede", "זמש")) else [{"name": "Leather", "pct": 70}, {"name": "Rubber", "pct": 30}]
        if any(w in text_low for w in ("hat", "cap", "beanie", "visor", "headwear", "beret", "fedora", "כובע")):
            if any(w in text_low for w in ("beanie", "knit", "winter", "chullo", "pom", "סרוג", "גרב")):
                return [{"name": "Acrylic", "pct": 70}, {"name": "Wool", "pct": 30}]
            return [{"name": "Cotton", "pct": 100}]
        if cat_low in ("bags", "bag") or any(w in text_low for w in ("bag", "handbag", "purse", "clutch", "crossbody", "תיק")):
            return [{"name": "Canvas", "pct": 80}, {"name": "Polyester", "pct": 20}] if any(w in text_low for w in ("canvas", "קנבס", "בד", "tote")) else [{"name": "Leather", "pct": 100}]
        if any(w in text_low for w in ("sweater", "knit", "knitwear", "pullover", "cardigan", "סוודר", "סריג", "סריגים")):
            return [{"name": "Wool", "pct": 70}, {"name": "Acrylic", "pct": 30}]
        if any(w in text_low for w in ("jean", "jeans", "denim", "דנים", "ג'ינס")):
            return [{"name": "Denim", "pct": 100}]
        return [{"name": "Cotton", "pct": 70}, {"name": "Polyester", "pct": 30}]

    # 1. Footwear sanity
    is_footwear = (
        cat_low == "footwear"
        or any(w in text_low for w in ("shoe", "heel", "pump", "boot", "loafer", "oxford", "sandal", "sneaker", "נעלי", "עקב", "מגפ", "סנדל", "מוקסין"))
    )
    if is_footwear:
        is_athletic = any(w in text_low for w in ("sneaker", "running", "athletic", "סניקרס", "ריצה", "ספורט"))
        is_canvas_or_textile = any(w in text_low for w in ("canvas", "קנבס", "בד", "textile", "espadrille", "slipper", "בית", "crocs", "rain boot"))
        has_cotton = any(str(m.get("name", "")).lower() in ("cotton", "כותנה") for m in normalized)
        is_generic_synth_or_poly = all(str(m.get("name", "")).lower() in ("synthetic", "סינתטי", "polyester", "פוליאסטר", "cotton", "כותנה", "fabric", "בד") for m in normalized)
        if (has_cotton or is_generic_synth_or_poly) and not is_canvas_or_textile and not is_athletic:
            if any(w in text_low for w in ("suede", "זמש", "velvet", "קטיפה")):
                return [{"name": "Suede", "pct": 100}]
            return [{"name": "Leather", "pct": 70}, {"name": "Rubber", "pct": 30}]

    # 2. Headwear sanity
    is_headwear = (
        cat_low in ("headwear",)
        or any(w in text_low for w in ("hat", "cap", "beanie", "visor", "headwear", "beret", "fedora", "כובע"))
    )
    if is_headwear:
        is_knit_headwear = any(w in text_low for w in ("beanie", "knit", "winter", "chullo", "pom", "סרוג", "גרב"))
        if is_knit_headwear:
            has_knit_mat = any(str(m.get("name", "")).lower() in ("wool", "acrylic", "cotton", "cashmere", "צמר", "אקריליק", "כותנה") for m in normalized)
            if not has_knit_mat:
                return [{"name": "Acrylic", "pct": 70}, {"name": "Wool", "pct": 30}]
        else:
            has_leather_mat = any(str(m.get("name", "")).lower() in ("leather", "עור", "suede", "זמש", "faux leather", "דמוי עור") for m in normalized)
            has_explicit_leather_cue = any(w in text_low for w in ("leather cap", "leather hat", "כובע עור", "suede cap", "suede hat"))
            if has_leather_mat and not has_explicit_leather_cue:
                return [{"name": "Cotton", "pct": 100}]

    # 3. Bag sanity (strictly bags, never all accessories!)
    is_bag = (
        (cat_low in ("bags", "bag") or any(w in text_low for w in ("bag", "handbag", "purse", "clutch", "crossbody", "tote", "תיק", "ארנק")))
        and not is_headwear
    )
    if is_bag:
        is_canvas_tote = any(w in text_low for w in ("canvas", "קנבס", "בד", "cotton tote", "canvas tote", "fabric tote", "straw", "קש", "wicker", "basket"))
        is_generic_poly_or_cotton = all(str(m.get("name", "")).lower() in ("polyester", "cotton", "כותנה", "פוליאסטר") for m in normalized)
        if is_generic_poly_or_cotton and not is_canvas_tote:
            return [{"name": "Leather", "pct": 100}]

    # 3. Knitwear / Sweaters sanity
    is_knitwear = any(w in text_low for w in ("sweater", "knit", "knitwear", "pullover", "cardigan", "סוודר", "סריג", "סריגים"))
    if is_knitwear:
        is_flat_cotton = all(str(m.get("name", "")).lower() in ("cotton", "כותנה") for m in normalized)
        if is_flat_cotton:
            return [{"name": "Wool", "pct": 70}, {"name": "Acrylic", "pct": 30}]

    # 4. Denim sanity
    is_denim = any(w in text_low for w in ("jean", "jeans", "denim", "דנים", "ג'ינס", "גינס"))
    if is_denim:
        has_denim = any(str(m.get("name", "")).lower() in ("denim", "דנים") for m in normalized)
        if not has_denim:
            return [{"name": "Denim", "pct": 98}, {"name": "Spandex", "pct": 2}]

    # 5. Outerwear / Coat sanity: resolve explicit wool vs. leather contradiction
    is_coat_or_outerwear = (
        cat_low in ("outerwear", "coat", "coats")
        or sub_low in ("coats", "coat", "overcoat", "peacoat", "winter coat", "wool coat", "trench", "blazer")
        or any(w in text_low for w in ("coat", "מעיל", "overcoat", "peacoat", "blazer", "בלייזר"))
    )
    if is_coat_or_outerwear:
        has_explicit_wool_cue = any(w in text_low for w in ("wool", "צמר", "cashmere", "קשמיר", "tweed", "טוויד", "melton", "wool coat", "מעיל צמר"))
        has_explicit_leather_cue = any(w in text_low for w in ("leather", "עור", "suede", "זמש", "shearling", "patent", "vinyl", "pleather", "pu leather", "faux leather", "דמוי עור"))
        has_leather_mat = any(str(m.get("name", "")).lower() in ("faux leather", "leather", "דמוי עור", "עור", "pleather", "pu") for m in normalized)
        # ONLY override if text explicitly specifies wool/cashmere/tweed AND there are NO leather cues anywhere in text!
        if has_leather_mat and has_explicit_wool_cue and not has_explicit_leather_cue:
            return [{"name": "Wool", "pct": 80}, {"name": "Polyester", "pct": 20}]

    return normalized


def _sanitize_sleeve_and_cut_for_non_tops(res: dict[str, Any]) -> None:
    """Strip hallucinated 'Short-Sleeve' / 'Long-Sleeve' from non-tops (Footwear, Bottom, Accessories).

    Also sanitizes Accessories/Sunglasses item_type so it can never be 'Shorts' or 'Shirt'.
    """
    cat_l = str(res.get("category") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    it_l = str(res.get("item_type") or "").strip().lower()

    is_top_or_dress = cat_l in ("top", "outerwear", "dress", "full body") or any(
        w in sub_l for w in ("shirt", "blouse", "sweater", "hoodie", "jacket", "coat", "dress", "top", "tee")
    )
    if not is_top_or_dress:
        sleeve_patterns = [
            r"(?i)\bshort[- ]sleeve\b\s*",
            r"(?i)\blong[- ]sleeve\b\s*",
            r"(?i)\bcap[- ]sleeve\b\s*",
            r"(?i)\bsleeveless\b\s*",
        ]
        for field in ("name", "title", "sub_category", "item_type", "cut"):
            val = res.get(field)
            if isinstance(val, str):
                cleaned = val
                for pat in sleeve_patterns:
                    cleaned = re.sub(pat, "", cleaned)
                cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
                if field == "cut" and not cleaned:
                    res["cut"] = None
                elif cleaned != val:
                    res[field] = cleaned

    # Accessories / Sunglasses: item_type can NEVER be 'Shorts', 'Shirt', 'T-Shirt', 'Pants', 'Garment'
    if cat_l in ("accessories", "accessory") or "sunglass" in sub_l or "glass" in sub_l:
        full_text = f"{res.get('name', '')} {res.get('title', '')} {sub_l} {it_l}".lower()
        if "sunglass" in sub_l or "glass" in sub_l or any(w in full_text for w in ("sunglass", "glasses", "shades", "משקפ")):
            res["category"] = "Accessories"
            res["sub_category"] = "Sunglasses"
            curr_it = str(res.get("item_type") or "").strip().lower()
            if curr_it in ("shorts", "shirt", "t-shirt", "pants", "garment", "clothing", "item", "top", "bottom", "") or "sleeve" in curr_it:
                res["item_type"] = "Classic Sunglasses"


def _sanitize_foreign_token_bleed(res: dict[str, Any], language: str | None = None) -> None:
    """Strip CJK ideographs and Korean Hangul from non-Asian target languages.

    Multilingual quantized models (like Gemma-4 Q3_K_M) occasionally leak
    Korean/Chinese subwords into Hebrew, Arabic, or English text (e.g. '길 색').
    """
    lang = (language or "en").lower().strip()
    if lang in ("zh", "ja", "ko"):
        return

    # Match Hangul syllables, Jamo, and CJK ideographs
    foreign_pattern = re.compile(r"[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f\u4e00-\u9fff\u3040-\u30ff]+")

    for field in ("caption", "name", "title", "item_type", "sub_category", "brand", "cut"):
        val = res.get(field)
        if isinstance(val, str):
            if foreign_pattern.search(val):
                cleaned = foreign_pattern.sub(" ", val)
                cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
                cleaned = re.sub(r"\s+([.,;:!?])", r"\1", cleaned)
                res[field] = cleaned
            # Strip trailing dot-joined artifact tokens like .primetime
            if "." in str(res.get(field, "")):
                res[field] = re.sub(r"\.(?:primetime|clothing|garment|apparel|model|outfit)\b", "", str(res[field]), flags=re.IGNORECASE).strip()

    # Note: Caption translation/synthesis for Hebrew/multilingual is handled after
    # Hebrew title & feature synthesis so visual cues from the model caption are preserved.

    tags = res.get("tags")
    if isinstance(tags, list):
        clean_tags = []
        for t in tags:
            if isinstance(t, str):
                t_clean = foreign_pattern.sub(" ", t)
                t_clean = re.sub(r"\s{2,}", " ", t_clean).strip()
                if t_clean:
                    clean_tags.append(t_clean)
            else:
                clean_tags.append(t)
        res["tags"] = clean_tags

    if lang in ("he", "iw"):
        arabic_fashion_replacements = [
            (re.compile(r"\bدرابيه(?:ات)?\b", re.IGNORECASE), "כיווצים"),
            (re.compile(r"\bدرابية\b", re.IGNORECASE), "כיווצים"),
            (re.compile(r"\bكشكש(?:ة|ات)?\b|\bكشكش(?:ة|ات)?\b", re.IGNORECASE), "כיווצים"),
            (re.compile(r"\bمكشكש\b|\bمكشكش\b", re.IGNORECASE), "מכווץ"),
            (re.compile(r"\bكورسيه\b", re.IGNORECASE), "מחוך"),
            (re.compile(r"\bشيفون\b", re.IGNORECASE), "שיפון"),
            (re.compile(r"\bساتان\b", re.IGNORECASE), "סאטן"),
            (re.compile(r"\bدانتيل\b", re.IGNORECASE), "תחרה"),
            (re.compile(r"\bبليسيه\b", re.IGNORECASE), "פליסה"),
            (re.compile(r"\bبليزر\b|\bبليزار\b", re.IGNORECASE), "בלייזר"),
            (re.compile(r"\bسحاب\b", re.IGNORECASE), "רוכסן"),
            (re.compile(r"\bأزرار\b", re.IGNORECASE), "כפתורים"),
            (re.compile(r"\bتطريز\b|\bتطريז\b", re.IGNORECASE), "רקמה"),
            (re.compile(r"\bمطرز(?:ة)?\b", re.IGNORECASE), "רקום"),
            (re.compile(r"\bياقة\b", re.IGNORECASE), "צווארון"),
        ]
        arabic_script_pattern = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+")

        for field in ("caption", "name", "title", "item_type", "sub_category", "brand", "cut"):
            val = res.get(field)
            if isinstance(val, str) and arabic_script_pattern.search(val):
                cleaned = val
                for pat, repl in arabic_fashion_replacements:
                    cleaned = pat.sub(repl, cleaned)
                # Strip any leftover rogue Arabic characters
                cleaned = arabic_script_pattern.sub(" ", cleaned)
                cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
                cleaned = re.sub(r"\s+([.,;:!?])", r"\1", cleaned)
                res[field] = cleaned

        tags = res.get("tags")
        if isinstance(tags, list):
            clean_tags = []
            for t in tags:
                if isinstance(t, str) and arabic_script_pattern.search(t):
                    t_cleaned = t
                    for pat, repl in arabic_fashion_replacements:
                        t_cleaned = pat.sub(repl, t_cleaned)
                    t_cleaned = arabic_script_pattern.sub(" ", t_cleaned)
                    t_cleaned = re.sub(r"\s{2,}", " ", t_cleaned).strip()
                    if t_cleaned:
                        clean_tags.append(t_cleaned)
                else:
                    clean_tags.append(t)
            res["tags"] = clean_tags

    if lang in ("en", "eng"):
        spanish_leak_pattern = re.compile(
            r"\b(zapatos?|tacón|tacon|de tacón|en ante|con tira|al tobillo|tiras finas|vestido|camisa|pantalón|pantalones|falda|chaqueta|abrigo|sandalias?|botas?|elegantes?|para mujer|para hombre|de cuero|de ante)\b",
            re.IGNORECASE,
        )
        has_spanish = any(
            isinstance(res.get(f), str) and spanish_leak_pattern.search(res[f])
            for f in ("name", "title", "caption")
        )
        if has_spanish:
            res["_spanish_bleed_detected"] = True


def _sanitize_sandals_and_footwear(res: dict[str, Any]) -> None:
    """Ensure strappy/open-toe sandals are classified under Sandals, not Sneakers."""
    cat_l = str(res.get("category") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    it_l = str(res.get("item_type") or "").strip().lower()
    full_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {sub_l} {it_l}".lower()

    is_sandal_cues = any(w in full_text for w in (
        "sandal", "sandals", "סנדל", "סנדלים", "strappy", "open-toe", "open toe",
        "heeled sandal", "slide", "wedge", "espadrille", "gladiator", "peep-toe"
    ))
    if is_sandal_cues or (cat_l == "footwear" and any(w in full_text for w in ("straps", "open toe", "heeled"))):
        res["category"] = "Footwear"
        res["sub_category"] = "Sandals"
        if any(w in full_text for w in ("heel", "heeled", "wedge", "high")):
            res["item_type"] = "Heeled Sandals"
        elif any(w in full_text for w in ("strap", "gladiator")):
            res["item_type"] = "Strappy Sandals"
        elif any(w in full_text for w in ("slide", "slip")):
            res["item_type"] = "Slide Sandals"
        else:
            res["item_type"] = "Open-Toe Sandals"

        for field in ("name", "title"):
            val = res.get(field)
            if isinstance(val, str) and any(w in val.lower() for w in ("sneaker", "sneakers", "סניקרס")):
                cleaned = re.sub(r"(?i)\b(?:white\s+leather\s+)?classic\s+sneakers?\b", "Strappy Sandals", val)
                cleaned = re.sub(r"(?i)\bsneakers?\b", "Sandals", cleaned)
                res[field] = cleaned.strip()

        # Sandals are summer wear, never winter
        res["season"] = ["summer"]
        if str(res.get("dress_code", "")).lower() == "business":
            res["dress_code"] = "casual"

    is_boot_cues = any(w in full_text for w in (
        "boot", "boots", "מגפיים", "מגפונים", "ankle boot", "combat boot", "chelsea boot",
        "lace-up boot", "lace-up", "laces", "lacing", "lug sole", "high top boot"
    ))
    if is_boot_cues and (cat_l == "footwear" or "shoe" in full_text or "loaf" in full_text):
        res["category"] = "Footwear"
        res["sub_category"] = "Boots"
        if any(w in full_text for w in ("combat", "lug", "lace", "שרוכים", "רצועות")):
            res["item_type"] = "Combat Boots"
        elif any(w in full_text for w in ("chelsea", "elastic")):
            res["item_type"] = "Chelsea Boots"
        else:
            res["item_type"] = "Ankle Boots"
        for field in ("name", "title"):
            val = res.get(field)
            if isinstance(val, str) and any(w in val.lower() for w in ("loafer", "loafers", "לופר")):
                cleaned = re.sub(r"(?i)\bloafers?\b", "Boots", val)
                cleaned = re.sub(r"לופרים", "מגפיים", cleaned)
                res[field] = cleaned.strip()


_FOOTWEAR_ANATOMY_ENUMS: dict[str, set[str]] = {
    "silhouette": {
        "t_strap", "thong_flipflop", "slide_single", "slide_double",
        "criss_cross", "ankle_strap", "gladiator", "fisherman",
        "sport_velcro", "slingback", "wedge_sandal", "closed_shoe",
    },
    "sole_type": {
        "flat_leather", "contoured_cork", "flatform", "wedge",
        "block_heel", "stiletto", "lug_sole", "athletic",
    },
    "toe_style": {
        "open_round", "open_square", "open_almond", "thong_post",
        "toe_ring", "peep_toe", "closed_round", "closed_pointed",
    },
    "forefoot_strap": {
        "none", "toe_post_only", "v_thong", "single_band",
        "double_band", "criss_cross", "multi_thin", "caged",
    },
    "instep_strap": {
        "none", "t_stem", "scalloped_v_collar", "buckle_band",
        "double_buckle", "criss_cross", "ring_bridge", "caged",
    },
    "back_style": {
        "open_backless", "slingback", "ankle_strap",
        "open_heel_cup", "closed_heel_counter", "lace_up_calf",
    },
    "strap_width": {"delicate", "medium", "wide"},
}
_FOOTWEAR_HARDWARE_ENUM: set[str] = {
    "none", "micro_studs", "metal_ring", "buckle",
    "ankle_buckle", "chain", "bow", "rhinestones",
}


def _sanitize_footwear_anatomy(res: dict[str, Any]) -> None:
    """Validate and normalize structured ``footwear_anatomy`` metadata."""
    cat_l = str(res.get("category") or "").strip().lower()
    if cat_l != "footwear":
        if "footwear_anatomy" in res:
            res["footwear_anatomy"] = None
        return

    raw_fa = res.get("footwear_anatomy")
    if raw_fa is None:
        return
    if not isinstance(raw_fa, dict):
        res["footwear_anatomy"] = None
        return

    cleaned: dict[str, Any] = {}
    for field, allowed in _FOOTWEAR_ANATOMY_ENUMS.items():
        val = raw_fa.get(field)
        if isinstance(val, str):
            norm = val.strip().lower().replace("-", "_").replace(" ", "_")
            cleaned[field] = norm if norm in allowed else None
        else:
            cleaned[field] = None

    for num_field, lo, hi in (("heel_height_cm", 0.0, 15.0), ("platform_height_cm", 0.0, 8.0)):
        raw_num = raw_fa.get(num_field)
        if raw_num is not None and raw_num != "":
            try:
                num_val = float(raw_num)
                cleaned[num_field] = max(lo, min(hi, round(num_val, 2)))
            except (TypeError, ValueError):
                cleaned[num_field] = None
        else:
            cleaned[num_field] = None

    raw_hw = raw_fa.get("hardware")
    hw_list: list[str] = []
    if isinstance(raw_hw, (list, tuple)):
        seen: set[str] = set()
        for entry in raw_hw:
            if not isinstance(entry, str):
                continue
            tok = entry.strip().lower().replace("-", "_").replace(" ", "_")
            if tok in _FOOTWEAR_HARDWARE_ENUM and tok not in seen:
                seen.add(tok)
                hw_list.append(tok)
    if len(hw_list) > 1 and "none" in hw_list:
        hw_list = [h for h in hw_list if h != "none"]
    cleaned["hardware"] = hw_list

    res["footwear_anatomy"] = cleaned


_GARMENT_ANATOMY_ENUMS: dict[str, set[str]] = {
    "hem_landmark": {
        "cropped", "waist", "high_hip", "hip",
        "upper_thigh", "mid_thigh", "above_knee", "knee",
        "below_knee", "mid_calf", "ankle", "floor",
    },
    "sleeve_length": {
        "sleeveless", "cap", "short", "elbow", "three_quarter", "long",
    },
    "neckline": {
        "crew", "v_neck", "scoop", "square", "collar",
        "mandarin", "turtleneck", "strapless", "sweetheart",
        "halter", "one_shoulder", "open_lapel",
    },
    "silhouette_shape": {
        "fitted", "straight", "a_line", "flared", "mermaid", "boxy", "draped",
    },
    "side_slits": {"none", "short", "knee", "thigh"},
}
_CLOTHING_CATEGORIES_WITH_ANATOMY: set[str] = {"top", "bottom", "outerwear", "full body", "dress"}


def _sanitize_garment_anatomy(res: dict[str, Any]) -> None:
    """Validate and normalize structured ``garment_anatomy`` metadata."""
    cat_l = str(res.get("category") or "").strip().lower()
    if cat_l not in _CLOTHING_CATEGORIES_WITH_ANATOMY:
        if "garment_anatomy" in res:
            res["garment_anatomy"] = None
        return

    raw_ga = res.get("garment_anatomy")
    if raw_ga is None:
        return
    if not isinstance(raw_ga, dict):
        res["garment_anatomy"] = None
        return

    cleaned: dict[str, Any] = {}
    for field, allowed in _GARMENT_ANATOMY_ENUMS.items():
        val = raw_ga.get(field)
        if isinstance(val, str):
            norm = val.strip().lower().replace("-", "_").replace(" ", "_")
            cleaned[field] = norm if norm in allowed else None
        else:
            cleaned[field] = None

    raw_open = raw_ga.get("has_front_opening")
    if isinstance(raw_open, bool):
        cleaned["has_front_opening"] = raw_open
    elif isinstance(raw_open, str):
        low_open = raw_open.strip().lower()
        cleaned["has_front_opening"] = True if low_open in ("true", "yes", "1") else (False if low_open in ("false", "no", "0") else None)
    else:
        cleaned["has_front_opening"] = None

    res["garment_anatomy"] = cleaned


def _sanitize_nude_color_hebrew(res: dict[str, Any], language: str | None = None) -> None:
    """Ensure 'ניוד' (nude) is never used in Hebrew vocabulary.
    
    Replaces all occurrences of 'ניוד' with 'בז' בהיר' (light beige) across
    name, title, caption, color, colors, and tags.
    """
    lang = (language or "en").lower().strip()
    full_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {res.get('color', '')}".lower()
    is_he = (lang in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_text)
    if not is_he:
        return

    nude_pattern_phrase = re.compile(r"(^|[^\u0590-\u05ea])(בצבע|בגוון)\s*ניוד(?=$|[^\u0590-\u05ea])", re.IGNORECASE)
    nude_pattern_single = re.compile(r"(^|[^\u0590-\u05ea])ניוד(?=$|[^\u0590-\u05ea])", re.IGNORECASE)
    nude_pattern_en = re.compile(r"(?i)\bnude\b")

    for field in ("name", "title", "caption", "cut", "item_type", "sub_category", "color"):
        val = res.get(field)
        if isinstance(val, str) and ("ניוד" in val or "nude" in val.lower()):
            cleaned = nude_pattern_phrase.sub(r"\1\2 בז' בהיר", val)
            cleaned = nude_pattern_single.sub(r"\1בז' בהיר", cleaned)
            cleaned = nude_pattern_en.sub("בז' בהיר", cleaned)
            cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
            res[field] = cleaned

    colors = res.get("colors")
    if isinstance(colors, list):
        clean_colors = []
        for c in colors:
            if isinstance(c, dict):
                n = str(c.get("name") or "").strip()
                if "ניוד" in n or n.lower() == "nude":
                    c = {**c, "name": "בז' בהיר"}
                clean_colors.append(c)
            elif isinstance(c, str):
                if "ניוד" in c or c.lower() == "nude":
                    clean_colors.append("בז' בהיר")
                else:
                    clean_colors.append(c)
        res["colors"] = clean_colors

    tags = res.get("tags")
    if isinstance(tags, list):
        clean_tags = []
        for t in tags:
            if isinstance(t, str):
                t_str = nude_pattern_phrase.sub(r"\1\2 בז' בהיר", t)
                t_str = nude_pattern_single.sub(r"\1בז' בהיר", t_str)
                t_str = nude_pattern_en.sub("בז' בהיר", t_str)
                t_str = re.sub(r"\s{2,}", " ", t_str).strip()
                clean_tags.append(t_str)
            else:
                clean_tags.append(t)
        res["tags"] = clean_tags


def _sanitize_hebrew_fashion_hallucinations(res: dict[str, Any], language: str | None = None) -> None:
    """Correct non-existent, hallucinated Hebrew fashion adjectives produced by LLMs.
    
    Example:
      'מנוספת' / 'מנוסף' -> 'מכווצת' / 'מכווץ' (draped/ruched/gathered).
    """
    lang = (language or "en").lower().strip()
    full_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')}".lower()
    is_he = (lang in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_text)
    if not is_he:
        return

    replacements = [
        (re.compile(r"(^|[^\u0590-\u05ea])מנוספת(?=$|[^\u0590-\u05ea])"), r"\1מכווצת"),
        (re.compile(r"(^|[^\u0590-\u05ea])מנוסף(?=$|[^\u0590-\u05ea])"), r"\1מכווץ"),
        (re.compile(r"(^|[^\u0590-\u05ea])מנוספות(?=$|[^\u0590-\u05ea])"), r"\1מכווצות"),
        (re.compile(r"(^|[^\u0590-\u05ea])מנוספים(?=$|[^\u0590-\u05ea])"), r"\1מכווצים"),
    ]

    for field in ("name", "title", "caption", "cut", "item_type", "sub_category"):
        val = res.get(field)
        if isinstance(val, str) and "מנוספ" in val:
            cleaned = val
            for pat, repl in replacements:
                cleaned = pat.sub(repl, cleaned)
            cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
            res[field] = cleaned

    tags = res.get("tags")
    if isinstance(tags, list):
        clean_tags = []
        for t in tags:
            if isinstance(t, str) and "מנוספ" in t:
                cleaned_t = t
                for pat, repl in replacements:
                    cleaned_t = pat.sub(repl, cleaned_t)
                clean_tags.append(cleaned_t.strip())
            else:
                clean_tags.append(t)
        res["tags"] = clean_tags

def _sanitize_hoodie_and_sweatshirts(res: dict[str, Any], language: str | None = None) -> None:
    """Ensure hoodies, sweatshirts, and hooded tops are classified under Hoodie, never T-Shirt or Sweater."""
    cat_l = str(res.get("category") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    it_l = str(res.get("item_type") or "").strip().lower()
    tags_str = " ".join(str(t) for t in (res.get("tags") or []) if t)
    full_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {sub_l} {it_l} {tags_str}".lower()
    is_he = ((language or "").lower() in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_text)

    is_hoodie = any(w in full_text for w in (
        "hoodie", "hooded", "sweatshirt", "קפוצ'ון", "קפוצון", "קפוצ", "סווטשירט", "סווטשרט", "толстовк", "худи"
    ))
    if is_hoodie and cat_l not in ("bottom", "bottoms", "footwear", "accessories", "full body", "dress"):
        res["category"] = "Outerwear"
        res["sub_category"] = "סווטשירטים וקפוצ'ונים" if is_he else "Hoodie"
        is_zip = any(w in full_text for w in ("zip", "zipper", "רוכסן", "רוכסנים"))
        if is_he:
            res["item_type"] = "קפוצ'ון עם רוכסן" if is_zip else "קפוצ'ון"
        else:
            res["item_type"] = "Zip Hoodie" if is_zip else "Hoodie"


def _sanitize_tshirt_and_tops(res: dict[str, Any]) -> None:
    """Ensure crewneck and casual t-shirts are classified under T-Shirt, never Button-Down Shirt."""
    cat_l = str(res.get("category") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    it_l = str(res.get("item_type") or "").strip().lower()
    full_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {sub_l} {it_l}".lower()

    # Never turn a hoodie or sweatshirt into a T-Shirt
    if any(w in full_text for w in ("hoodie", "hooded", "קפוצ", "סווטשירט", "sweatshirt")):
        return

    is_tshirt_cues = any(w in full_text for w in (
        "t-shirt", "t shirt", "tee", "crew neck t-shirt", "crewneck t-shirt", "חולצת טי", "חולצת טי עגולה",
        "short sleeve crew", "crew neck tee"
    ))
    if is_tshirt_cues and not any(w in full_text for w in ("button-down", "button down", "collared", "מכופתר", "oxford")):
        res["category"] = "Top"
        res["sub_category"] = "T-Shirt"
        res["item_type"] = "Crew-Neck T-Shirt" if "crew" in full_text or "עגול" in full_text else "Short-Sleeve T-Shirt"


def _sanitize_sweatpants_and_trainer(res: dict[str, Any]) -> None:
    """Ensure footer/trainer/sweatpants are classified as Sweatpants/Joggers, not Wool Tailored Trousers."""
    cat_l = str(res.get("category") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    it_l = str(res.get("item_type") or "").strip().lower()
    full_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {sub_l} {it_l}".lower()

    is_trainer_sweats = any(w in full_text for w in (
        "trainer", "footer", "sweat", "jogger", "טרנינג", "פוטר", "track pant",
        "sweatpant", "fleece pant", "drawstring", "elastic cuff", "מכנסי אימון"
    ))
    if is_trainer_sweats and (cat_l in ("bottom", "bottoms", "") or sub_l in ("pants", "trousers", "jeans", "sweatpants", "joggers")):
        res["category"] = "Bottom"
        res["sub_category"] = "Pants"
        res["item_type"] = "Sweatpants"
        res["dress_code"] = "casual"

        fabrics = res.get("fabric_materials")
        if not fabrics or any(str(f.get("name", "")).lower() == "wool" for f in fabrics if isinstance(f, dict)):
            res["fabric_materials"] = [{"name": "Cotton", "pct": 80}, {"name": "Polyester", "pct": 20}]

        for field in ("name", "title"):
            val = res.get(field)
            if isinstance(val, str) and any(w in val.lower() for w in ("wool tailored", "tailored trouser", "tailored pant", "wool trouser", "chinos")):
                cleaned = re.sub(r"(?i)\bwool\s+tailored\s+trousers?\b", "Casual Sweatpants", val)
                cleaned = re.sub(r"(?i)\btailored\s+trousers?\b", "Sweatpants", cleaned)
                cleaned = re.sub(r"(?i)\btailored\s+pants?\b", "Sweatpants", cleaned)
                cleaned = re.sub(r"(?i)\bwool\s+trousers?\b", "Fleece Joggers", cleaned)
                cleaned = re.sub(r"(?i)\bchinos?\b", "Sweatpants", cleaned)
                res[field] = cleaned.strip()


_MULTILINGUAL_BOTTOM_TERMS = {
    # Hebrew
    "מכנסיים", "מכנסי", "מכנס", "חצאית", "דגמח", "דגמ\"ח", "טייץ", "שורט", "ברמודה",
    # English
    "pant", "pants", "trouser", "trousers", "jean", "jeans", "skirt", "skirts", "chino", "chinos", "slacks", "legging", "leggings", "shorts",
    # Arabic
    "بنطال", "بنطلون", "سروال", "تنورة", "جينز", "شورت",
    # German
    "hose", "hosen", "stoffhose", "rock", "kurze hose",
    # Spanish
    "pantalón", "pantalon", "pantalones", "falda", "faldas", "vaqueros", "bermudas",
    # French
    "pantalon", "pantalons", "jupe", "jupes", "bermuda",
    # Italian
    "pantalone", "pantaloni", "gonna", "gonne", "bermuda",
    # Portuguese
    "calça", "calças", "calca", "calcas", "saia", "saias", "bermuda",
    # Russian
    "брюки", "штаны", "джинсы", "юбка", "юбки", "шорты",
    # Dutch
    "broek", "broeken", "rok", "rokken",
    # Hindi
    "पतलून", "पैंट", "ट्राउजर", "स्कर्ट", "जींस",
    # Japanese
    "パンツ", "ズボン", "スラックス", "スカート", "ジーンズ", "ボトムス",
    # Chinese
    "裤子", "长裤", "短裤", "裙子", "半身裙", "牛仔裤",
}

_MULTILINGUAL_PANTS_TERMS = {
    "מכנסיים", "מכנסי", "מכנס", "דגמח", "דגמ\"ח", "טייץ",
    "pant", "pants", "trouser", "trousers", "jean", "jeans", "chino", "chinos", "slacks", "legging", "leggings",
    "بنطال", "بنطلون", "سروال", "جينز",
    "hose", "hosen", "stoffhose",
    "pantalón", "pantalon", "pantalones", "vaqueros",
    "pantalon", "pantalons",
    "pantalone", "pantaloni",
    "calça", "calças", "calca", "calcas",
    "брюки", "штаны", "джинсы",
    "broek", "broeken",
    "पतलून", "पैंट", "ट्राउजर",
    "パンツ", "ズボン", "スラックス",
    "裤子", "长裤", "牛仔裤",
}

_MULTILINGUAL_TOP_TERMS = {
    "jacket", "coat", "shirt", "blouse", "sweater", "hoodie", "windbreaker", "cardigan", "top", "tee",
    "ז'קט", "מעיל", "חולצה", "סוודר", "קפוצ'ון", "בלוזה", "סריג",
    "سترة", "جاكيت", "معطف", "قميص", "بلوزة", "كنزة",
    "jacke", "mantel", "hemd", "pullover", "bluse", "oberteil",
    "chaqueta", "abrigo", "camisa", "suéter", "sueter", "blusa",
    "veste", "manteau", "chemise", "pull", "chemisier", "haut",
    "giacca", "cappotto", "camicia", "maglione", "camicetta",
    "jaqueta", "casaco",
    "куртка", "пальто", "рубашка", "свитер", "блузка", "топ",
    "jas", "overhemd", "trui",
    "जैकेट", "कोट", "शर्ट", "स्वेटर", "ब्लाउज", "टॉप",
    "ジャケット", "コート", "シャツ", "セーター", "ブラウス", "トップス",
    "夹克", "大衣", "外套", "衬衫", "毛衣", "上衣",
}

_TOP_CUTS_BY_LANG = {
    "en": {"windbreaker": "Windbreaker Jacket", "sweater": "Casual Sweater", "blouse": "Elegant Blouse", "top": "Casual Top"},
    "he": {"windbreaker": "ז'קט רוח", "sweater": "סריג קז'ואל", "blouse": "בלוזה אלגנטית", "top": "חולצת קז'ואל"},
    "ar": {"windbreaker": "سترة واقية", "sweater": "كنزة كاجوال", "blouse": "بلوزة أنيقة", "top": "قميص كاجوال"},
    "de": {"windbreaker": "Windjacke", "sweater": "Freizeitpullover", "blouse": "Elegante Bluse", "top": "Freizeitoberteil"},
    "es": {"windbreaker": "Chaqueta cortavientos", "sweater": "Suéter casual", "blouse": "Blusa elegante", "top": "Top casual"},
    "fr": {"windbreaker": "Coupe-vent", "sweater": "Pull décontracté", "blouse": "Chemisier élégant", "top": "Haut décontracté"},
    "it": {"windbreaker": "Giacca a vento", "sweater": "Maglione casual", "blouse": "Camicetta elegante", "top": "Top casual"},
    "pt": {"windbreaker": "Jaqueta corta-vento", "sweater": "Suéter casual", "blouse": "Blusa elegante", "top": "Blusa casual"},
    "ru": {"windbreaker": "Ветровка", "sweater": "Повседневный свитер", "blouse": "Элегантная блузка", "top": "Повседневный топ"},
    "nl": {"windbreaker": "Windjack", "sweater": "Casual trui", "blouse": "Elegante blouse", "top": "Casual top"},
    "hi": {"windbreaker": "विंडब्रेकर जैकेट", "sweater": "कैजुअल स्वेटर", "blouse": "सुरुचिपूर्ण ब्लाउज", "top": "कैजुअल टॉप"},
    "ja": {"windbreaker": "ウインドブレーカー", "sweater": "カジュアルセーター", "blouse": "エレガントブラウス", "top": "カジュアルトップス"},
    "zh": {"windbreaker": "防风夹克", "sweater": "休闲毛衣", "blouse": "优雅衬衫", "top": "休闲上衣"},
}

_BOTTOM_CUTS_BY_LANG = {
    "en": {"casual_pants": "Casual Pants", "pants": "Pants"},
    "he": {"casual_pants": "מכנסי קז'ואל", "pants": "מכנסיים"},
    "ar": {"casual_pants": "بنطال كاجوال", "pants": "بنطال"},
    "de": {"casual_pants": "Freizeithose", "pants": "Hose"},
    "es": {"casual_pants": "Pantalón casual", "pants": "Pantalón"},
    "fr": {"casual_pants": "Pantalon décontracté", "pants": "Pantalon"},
    "it": {"casual_pants": "Pantaloni casual", "pants": "Pantaloni"},
    "pt": {"casual_pants": "Calça casual", "pants": "Calça"},
    "ru": {"casual_pants": "Повседневные брюки", "pants": "Брюки"},
    "nl": {"casual_pants": "Casual broek", "pants": "Broek"},
    "hi": {"casual_pants": "कैजुअल पैंट", "pants": "पतलून"},
    "ja": {"casual_pants": "カジュアルパンツ", "pants": "パンツ"},
    "zh": {"casual_pants": "休闲长裤", "pants": "裤子"},
}

_SKIRT_CUTS_BY_LANG = {
    "en": "A-Line Skirt",
    "he": "חצאית A-Line",
    "ar": "تنورة بقصة A-Line",
    "de": "A-Linien-Rock",
    "es": "Falda línea A",
    "fr": "Jupe trapèze",
    "it": "Gonna a ruota",
    "pt": "Saia evasê",
    "ru": "Юбка А-силуэта",
    "nl": "A-lijn rok",
    "hi": "ए-लाइन स्कर्ट",
    "ja": "Aラインスカート",
    "zh": "A字半身裙",
}

_HANDBAG_NAMES_BY_LANG = {
    "en": {"name": "Black Handbag", "item_type": "Handbag"},
    "he": {"name": "תיק צד שחור", "item_type": "תיק יד"},
    "ar": {"name": "حقيبة يد سوداء", "item_type": "حقيبة يد"},
    "de": {"name": "Schwarze Handtasche", "item_type": "Handtasche"},
    "es": {"name": "Bolso de mano negro", "item_type": "Bolso de mano"},
    "fr": {"name": "Sac à main noir", "item_type": "Sac à main"},
    "it": {"name": "Borsa a mano nera", "item_type": "Borsa a mano"},
    "pt": {"name": "Bolsa de mão preta", "item_type": "Bolsa de mão"},
    "ru": {"name": "Черная сумка", "item_type": "Сумка"},
    "nl": {"name": "Zwarte handtas", "item_type": "Handtas"},
    "hi": {"name": "काला हैंडबैग", "item_type": "हैंडबैग"},
    "ja": {"name": "黒のハンドバッグ", "item_type": "ハンドバッグ"},
    "zh": {"name": "黑色手提包", "item_type": "手提包"},
}


def _sanitize_cross_category_contamination(res: dict[str, Any], language: str | None = None) -> None:
    """Purge cross-category and anatomical contradictions across category, name, item_type, and caption across all 13 supported languages.
    
    Prevents hallucinated KV-cache bleed such as:
    - A Top/Outerwear/Jacket having item_type='מכנסיים ארוכים' / 'Pants' or caption mentioning pants
    - A Skirt having caption='מכנסיים גבריים...' / 'Men's pants...'
    - A Footwear item having sub_category='פיקוס' / nonsense
    - A Bag having item_type='נימוציד' / 'wall cover' or tag='# שקר'
    """
    if not isinstance(res, dict):
        return

    cat_l = str(res.get("category") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    name_str = str(res.get("name") or res.get("title") or "").strip()
    name_l = name_str.lower()
    cap_str = str(res.get("caption") or "").strip()
    cap_l = cap_str.lower()
    itype_str = str(res.get("item_type") or "").strip()
    itype_l = itype_str.lower()

    # Determine target language code
    lang_code = "en"
    if language:
        l_norm = language.strip().lower().replace("_", "-").split("-")[0]
        if l_norm in ("iw", "he"):
            lang_code = "he"
        elif l_norm in _CAPTION_TEMPLATES:
            lang_code = l_norm
    else:
        combined_txt = f"{name_str} {cap_str} {itype_str}"
        if any("\u0590" <= ch <= "\u05ea" for ch in combined_txt):
            lang_code = "he"
        elif any("\u0600" <= ch <= "\u06ff" for ch in combined_txt):
            lang_code = "ar"
        elif any("\u0400" <= ch <= "\u04ff" for ch in combined_txt):
            lang_code = "ru"
        elif any("\u0900" <= ch <= "\u097f" for ch in combined_txt):
            lang_code = "hi"
        elif any("\u3040" <= ch <= "\u30ff" for ch in combined_txt):
            lang_code = "ja"
        elif any("\u4e00" <= ch <= "\u9fff" for ch in combined_txt):
            lang_code = "zh"

    is_he = lang_code == "he"
    top_cuts = _TOP_CUTS_BY_LANG.get(lang_code, _TOP_CUTS_BY_LANG["en"])

    # 0a. HANGER-INDUCED POLO MISCLASSIFICATION CORRECTION:
    # A triangular wooden/plastic hanger in an open neckline/cape/poncho/knit drape frequently
    # tricks vision models into predicting "Polo" / "חולצת פולו" when the item actually has fringe,
    # cape/poncho drape, or sleeveless knit construction with no real polo collar or button placket.
    all_garment_txt = f"{name_str} {cap_str} {itype_str} {sub_l} {' '.join(res.get('tags') or [])}".lower()
    is_polo = any(w in all_garment_txt for w in ("polo", "פולו"))
    has_fringe_or_poncho = any(w in all_garment_txt for w in ("fringe", "fringes", "פרנז", "גדיל", "poncho", "פונצ", "cape", "שכמי", "shawl", "של ", "שכמיה"))
    if is_polo and has_fringe_or_poncho:
        res["category"] = "Outerwear"
        res["sub_category"] = "שכמיות ופונצ'ו" if is_he else "Capes & Ponchos"
        res["item_type"] = "פונצ'ו סרוג עם פרנזים" if is_he else "Knit Fringe Poncho"
        col_str = ""
        if res.get("colors") and isinstance(res["colors"], list):
            c0 = str(res["colors"][0].get("name", "")).strip()
            if c0.lower() not in ("unknown", "other"):
                col_str = c0
        if is_he:
            col_he = _HE_COLOR_DICT.get(col_str.lower(), col_str) if col_str else "שמנת"
            if col_he.lower() in ("קרם", "cream", "white", "לבן", "שמנת"):
                col_he = "שמנת"
            new_title = f"פונצ'ו סרוג {col_he}".strip()
            res["name"] = new_title
            res["title"] = new_title
            res["caption"] = f"{new_title} עם פרנזים מעוצב ונוח לעונות מעבר ולחורף."
        else:
            c_en = col_str or "Cream"
            new_title = f"{c_en} Knit Fringe Poncho".strip()
            res["name"] = new_title
            res["title"] = new_title
            res["caption"] = f"{c_en} knit fringe poncho with draped silhouette and textured weave."
        res["_category_overridden_by"] = "hanger-polo-to-poncho"
        logger.warning(
            "garment_vision: auto-corrected hanger-induced polo to %s (category=%s)",
            res["name"], res["category"],
        )
        cat_l = str(res.get("category") or "").strip().lower()
        sub_l = str(res.get("sub_category") or "").strip().lower()
        name_str = str(res.get("name") or res.get("title") or "").strip()
        name_l = name_str.lower()
        cap_str = str(res.get("caption") or "").strip()
        cap_l = cap_str.lower()
        itype_str = str(res.get("item_type") or "").strip()
        itype_l = itype_str.lower()

    # 0b. CATEGORY INTEGRITY GUARD:
    # Apparel items (polo shirts, tees, tops, knitwear, sweaters, outerwear, ponchos, pants, skirts, dresses)
    # must NEVER be assigned category='Accessories'!
    if cat_l in ("accessories", "accessory"):
        comb_check = f"{sub_l} {itype_l} {name_l} {cap_l}".lower()
        if any(w in comb_check for w in (
            "polo", "פולו", "shirt", "חולצ", "tee", "t-shirt", "sweater", "סוודר", "סריג", "cardigan",
            "hoodie", "קפוצ", "jacket", "ז'קט", "מעיל", "coat", "poncho", "פונצ'ו", "cape", "שכמייה",
            "blazer", "blouse", "בלוז", "pants", "מכנסי", "trousers", "jeans", "ג'ינס", "skirt", "חצאית", "dress", "שמלה"
        )):
            if any(w in comb_check for w in ("coat", "jacket", "מעיל", "ז'קט", "poncho", "פונצ'ו", "cape", "שכמייה", "blazer")):
                res["category"] = "Outerwear"
            elif any(w in comb_check for w in ("pants", "מכנסי", "trousers", "jeans", "ג'ינס", "skirt", "חצאית", "shorts", "שורט")):
                res["category"] = "Bottom"
            elif any(w in comb_check for w in ("dress", "שמלה", "abaya", "עבאיה", "jumpsuit")):
                res["category"] = "Full Body"
            else:
                res["category"] = "Top"
            logger.warning(
                "garment_vision: Corrected apparel misclassified as Accessories -> category=%s (item=%s)",
                res["category"], res.get("name") or res.get("sub_category"),
            )
            cat_l = str(res.get("category") or "").strip().lower()
            sub_l = str(res.get("sub_category") or "").strip().lower()
            name_str = str(res.get("name") or res.get("title") or "").strip()
            name_l = name_str.lower()
            cap_str = str(res.get("caption") or "").strip()
            cap_l = cap_str.lower()
            itype_str = str(res.get("item_type") or "").strip()
            itype_l = itype_str.lower()

    # 1. Top / Outerwear cleanup
    is_top_cat = (
        (cat_l in ("top", "outerwear") or any(w in sub_l or w in name_l for w in _MULTILINGUAL_TOP_TERMS))
        and cat_l not in ("bottom", "footwear", "accessories", "accessory")
        and not any(w in sub_l for w in _MULTILINGUAL_BOTTOM_TERMS)
    )
    if is_top_cat:
        if any(w in itype_l for w in _MULTILINGUAL_BOTTOM_TERMS):
            if any(w in name_l or w in sub_l for w in ("jacket", "coat", "windbreaker", "ז'קט", "מעיל", "جاكيت", "jacke", "chaqueta", "veste", "куртка")):
                res["item_type"] = top_cuts["windbreaker"]
            elif any(w in name_l or w in sub_l for w in ("sweater", "cardigan", "hoodie", "סוודר", "סריג", "קפוצ", "كنزة", "pullover", "suéter", "pull", "свитер")):
                res["item_type"] = top_cuts["sweater"]
            elif any(w in name_l or w in sub_l for w in ("blouse", "בלוז", "بلوزة", "bluse", "chemisier", "блузка")):
                res["item_type"] = top_cuts["blouse"]
            else:
                res["item_type"] = top_cuts["top"]

        if any(w in cap_l for w in _MULTILINGUAL_BOTTOM_TERMS):
            if is_he:
                cleaned = re.sub(r"^(?:מכנסיים\s+(?:אדומים|שחורים|גבריים|נשיים)?|מכנסי\s+|מכנס\s+|חצאית\s+)", f"{name_str or 'זקט'} ", cap_str).strip()
                cleaned = re.sub(r"\b(מכנסיים|מכנסי|מכנס)\b", "ז'קט" if ("ז'קט" in name_l or "מעיל" in name_l) else "חולצה", cleaned)
                if any(w in cleaned for w in ("מכנסיים", "מכנסי", "מכנס")):
                    cleaned = f"{name_str or 'זקט'} מעוצב ונוח לשימוש יומיומי."
                res["caption"] = cleaned
            else:
                tpls = _CAPTION_TEMPLATES.get(lang_code, _CAPTION_TEMPLATES["en"])
                template_key = "coat" if ("jacket" in name_l or "coat" in name_l or cat_l == "outerwear") else "default"
                res["caption"] = tpls[template_key].format(name=name_str or tpls["fallback_name"])

    # 2. Skirt cleanup
    elif "skirt" in sub_l or "חצאית" in sub_l or "skirt" in itype_l or "חצאית" in itype_l or any(w in sub_l for w in ("تنورة", "falda", "jupe", "gonna", "saia", "rok", "юбка", "स्कर्ट", "スカート", "半身裙")):
        if any(w in itype_l for w in _MULTILINGUAL_PANTS_TERMS):
            res["item_type"] = _SKIRT_CUTS_BY_LANG.get(lang_code, _SKIRT_CUTS_BY_LANG["en"])
        if any(w in cap_l for w in _MULTILINGUAL_PANTS_TERMS):
            if is_he:
                cleaned = re.sub(r"^(?:מכנסיים\s+(?:גבריים|נשיים)?|מכנסי\s+|מכנס\s+)", "חצאית ", cap_str).strip()
                cleaned = re.sub(r"\b(מכנסיים|מכנסי|מכנס)\b", "חצאית", cleaned)
                if "מכנסי" in cleaned or "מכנס" in cleaned:
                    cleaned = f"{name_str or 'חצאית'} מחמיאה ואלגנטית להופעה יומיומית."
                res["caption"] = cleaned
            else:
                tpls = _CAPTION_TEMPLATES.get(lang_code, _CAPTION_TEMPLATES["en"])
                res["caption"] = tpls["default"].format(name=name_str or tpls["fallback_name"])

    # 3. Footwear cleanup (e.g. 'פיקוס', 'פקקים')
    elif cat_l == "footwear" or any(w in sub_l or w in name_l for w in ("shoe", "sneaker", "boot", "sandal", "heel", "נעלי", "סניקרס", "מגפ", "סנדל", "حذاء", "schuh", "zapato", "chaussure", "scarpa", "обувь", "鞋")):
        valid_fw_subs = {
            "shoes", "sneakers", "sandals", "boots", "loafers", "heels", "flats", "oxfords", "derbies",
            "נעליים", "סניקרס", "סנדלים", "מגפיים", "נעלי עקב", "מוקסינים",
            "أحذية", "سنيكرز", "صنادل", "أحذية بكعب", "لوفر",
            "schuhe", "stiefel", "sandalen", "sneaker",
            "zapatos", "botas", "sandalias", "zapatillas",
            "chaussures", "bottes", "sandales", "baskets",
            "scarpe", "stivali", "sandali",
            "sapatos", "botas", "sandálias", "tênis",
            "обувь", "ботинки", "сапоги", "сандалии", "кроссовки", "туфли",
            "schoenen", "laarzen",
            "जूते", "बूट", "सैंडल", "स्नीकर्स",
            "靴", "ブーツ", "サンダル", "スニーカー",
            "鞋", "鞋子", "靴子", "凉鞋", "运动鞋",
        }
        if sub_l not in valid_fw_subs:
            res["sub_category"] = "Shoes"
        tags = res.get("tags")
        if isinstance(tags, list):
            res["tags"] = [t for t in tags if str(t).strip().lower() not in ("# פקקים", "פקקים", "# שקר", "שקר", "lie", "fake", "# lie", "# fake")]

    # 4. Bags / Accessories cleanup (e.g. 'כיסוי קיר', 'נימוציד', '# שקר')
    elif cat_l in ("accessories", "accessory") or "bag" in sub_l or "תיק" in sub_l:
        if any(w in name_l for w in ("כיסוי קיר", "וילון", "wall cover", "curtain", "rideau", "vorhang", "cortina")):
            bag_meta = _HANDBAG_NAMES_BY_LANG.get(lang_code, _HANDBAG_NAMES_BY_LANG["en"])
            res["name"] = bag_meta["name"]
            res["title"] = bag_meta["name"]
            res["sub_category"] = "Handbag"
        if itype_str in ("נימוציד", "nimodicide") or not itype_str or itype_l == "accessories":
            bag_meta = _HANDBAG_NAMES_BY_LANG.get(lang_code, _HANDBAG_NAMES_BY_LANG["en"])
            res["item_type"] = bag_meta["item_type"]
        if any(w in cap_l for w in ("כיסוי קיר", "וילון", "wall cover", "curtain", "rideau", "vorhang", "cortina")):
            tpls = _CAPTION_TEMPLATES.get(lang_code, _CAPTION_TEMPLATES["en"])
            res["caption"] = tpls["accessories"].format(name=res.get("name") or tpls["fallback_name"])
        tags = res.get("tags")
        if isinstance(tags, list):
            res["tags"] = [t for t in tags if str(t).strip().lower() not in ("# שקר", "שקר", "lie", "fake", "# פקקים", "פקקים", "# lie", "# fake")]

    # 5. Bottoms / Pants cleanup (purge top / shirt terms hallucinated onto pants)
    elif cat_l == "bottom" or any(w in sub_l for w in _MULTILINGUAL_PANTS_TERMS) or any(w in itype_l for w in _MULTILINGUAL_PANTS_TERMS):
        if any(w in itype_l for w in _MULTILINGUAL_TOP_TERMS):
            bottom_cuts = _BOTTOM_CUTS_BY_LANG.get(lang_code, _BOTTOM_CUTS_BY_LANG["en"])
            res["item_type"] = bottom_cuts["casual_pants"]
        if any(w in name_l for w in _MULTILINGUAL_TOP_TERMS):
            if is_he:
                cleaned_name = re.sub(r"(?i)\b(חולצה\s+מכופתרת|חולצת\s+טי|חולצה|מעיל|ז'קט|סוודר)\b", "מכנסיים", name_str).strip()
                cleaned_name = re.sub(r"\bלבנה\b", "לבנים", cleaned_name)
                cleaned_name = re.sub(r"\bשחורה\b", "שחורים", cleaned_name)
                res["name"] = cleaned_name or "מכנסי קז'ואל"
                res["title"] = res["name"]
            else:
                cleaned_name = re.sub(r"(?i)\b(button-up\s+shirt|t-shirt|shirt|coat|jacket|sweater|blouse|hoodie)\b", "Pants", name_str).strip()
                res["name"] = cleaned_name or "Casual Pants"
                res["title"] = res["name"]
        if any(w in cap_l for w in _MULTILINGUAL_TOP_TERMS):
            if is_he:
                res["caption"] = f"{res.get('name') or 'מכנסיים'} נוחים ומחמיאים בעיצוב איכותי ליומיום."
            else:
                tpls = _CAPTION_TEMPLATES.get(lang_code, _CAPTION_TEMPLATES["en"])
                res["caption"] = tpls["default"].format(name=res.get("name") or tpls["fallback_name"])


def _norm_str(v: Any) -> str | None:
    if not isinstance(v, str):
        return None
    return v.strip().lower().replace("_", "-")


def _coerce_enum_field(
    parsed: dict[str, Any],
    key: str,
    valid: set[str],
    *,
    aliases: dict[str, str] | None = None,
    default: str | None = None,
) -> None:
    """Normalise ``parsed[key]`` to a value in ``valid`` (or ``None``).

    Steps: strip → lower via ``_norm_str`` → remap via ``aliases`` →
    accept only if in ``valid``. When the coerced value is invalid the
    field is set to ``default`` (typically ``None``) so Pydantic's
    optional-enum validators stay happy.
    """
    value = _norm_str(parsed.get(key))
    if value and aliases:
        value = aliases.get(value, value)
    parsed[key] = value if value in valid else default


def _coerce_seasons(parsed: dict[str, Any]) -> None:
    """Coerce ``parsed['season']`` to a validated list. Incurs a context-aware default if empty,
    and enforces strict seasonal realism (e.g. no summer for heavy outerwear/knitwear,
    no winter for shorts/sandals/swimwear, and eliminates indiscriminate 4-season tagging).
    """
    allowed = {"spring", "summer", "fall", "autumn", "winter", "all"}
    raw = parsed.get("season") or []
    if isinstance(raw, str):
        raw = [raw]
    seasons: list[str] = []
    for entry in raw:
        tok = _norm_str(entry)
        if tok == "autumn":
            tok = "fall"
        if tok in allowed and tok not in seasons:
            seasons.append(tok)

    cat_lower = (parsed.get("category") or "").strip().lower()
    sub_lower = (parsed.get("sub_category") or "").strip().lower()
    itype = (parsed.get("item_type") or "").strip().lower()
    txt = f"{cat_lower} {sub_lower} {itype} {parsed.get('name', '')} {parsed.get('title', '')} {parsed.get('caption', '')}".lower()

    from .wearable_taxonomy import has_specific_hijab_keyword
    if (
        has_specific_hijab_keyword(txt)
        or sub_lower in ("hijab", "sheila", "shayla", "khimar", "niqab", "al-amira", "jilbab", "chador")
        or itype in ("hijab", "hijab / sheila", "sheila", "shayla", "khimar", "niqab", "al-amira", "jilbab", "chador")
    ):
        # Hijabs are worn year-round across every season.
        parsed["season"] = ["all"]
        return

    is_heavy_cold = any(w in txt for w in (
        "coat", "jacket", "outerwear", "parka", "overcoat", "puffer", "down jacket", "fleece",
        "wool", "sweater", "cardigan", "knit", "knitwear", "hoodie", "hooded", "heavy",
        "מעיל", "ז'קט", "סוודר", "סריג", "קפוצ'ון", "צמר", "חורף", "פליז", "מגפיים", "boot"
    ))
    is_hot_summer = any(w in txt for w in (
        "shorts", "sandal", "sandals", "slide", "slides", "flip flop", "flip-flop",
        "swim", "bikini", "tank", "sleeveless", "crop top", "linen shorts", "cargo shorts",
        "sun hat", "straw hat", "visor", "legionnaire",
        "סנדל", "סנדלים", "כפכף", "כפכפים", "בגד ים", "מכנסיים קצרים", "גופיה", "גופייה", "שורט", "כובע שמש", "כובע קש",
        "صندل", "شبشب", "شورت", "قبعة شمس",
        "sandalia", "chancla", "pantalón corto", "pantalon corto", "sombrero de sol",
        "sandale", "tong", "maillot de bain", "chapeau de soleil", "chapeau de paille",
        "sandalen", "badehose", "kurze hose", "sonnenhut", "strohhut",
        "sandalo", "sandali", "costume da bagno", "pantaloncini", "cappello di paglia",
        "sandália", "chinelo", "calção", "chapéu de sol",
        "sandaal", "slippers", "korte broek", "zonnehoed",
        "сандалии", "шлепанцы", "шорты", "панама",
        "凉鞋", "拖鞋", "短裤", "泳装", "草帽", "遮阳帽",
        "サンダル", "ショートパンツ", "水着", "麦わら帽子",
        "सैंडल", "शॉर्ट्स"
    ))
    is_non_winter_warm = any(w in txt for w in (
        "capri", "capris", "3/4 length", "3/4 pant", "3/4 pants", "cropped pant", "cropped pants", "cropped cargo", "pedal pusher",
        "baseball cap", "trucker cap", "snapback", "mesh cap", "hiking hat", "boonie",
        "bandana", "bandanas", "headscarf", "kerchief", "durag", "do-rag",
        "קפרי", "מכנסי שלושת רבעי", "שלושת רבעי", "כובע מצחייה", "מצחייה", "כובע טיולים", "בנדנה",
        "كابري", "قبعة بيسبول", "باندانا", "منديل رأس",
        "pantacourt", "casquette", "bandana",
        "caprihose", "3/4-hose", "baseballkappe", "basecap", "kopftuch",
        "pinocchietto", "cappellino", "foulard",
        "boné", "lenço",
        "baseballpet",
        "капри", "бриджи", "бейсболка", "кепка", "бандана",
        "七分裤", "棒球帽", "鸭舌帽", "头巾", "方巾",
        "カプリ", "ベースボールキャップ", "バンダナ",
        "कैपरी", "बेसबॉल कैप", "बंदाना"
    ))

    # Strip 'all' if heavy cold, hot summer, or non-winter warm (capris, summer caps)
    if "all" in seasons:
        seasons.remove("all")
        if not seasons:
            if is_heavy_cold:
                seasons = ["fall", "winter"]
            elif is_hot_summer:
                seasons = ["spring", "summer"]
            else:
                seasons = ["spring", "summer", "fall"]

    # If empty, assign realistic seasons based on garment type
    if not seasons:
        if is_heavy_cold:
            seasons = ["fall", "winter"]
        elif is_hot_summer:
            seasons = ["spring", "summer"]
        else:
            seasons = ["spring", "summer", "fall"]

    # Rule 1: Heavy outerwear & knitwear & boots MUST NEVER include summer
    if is_heavy_cold and not (is_hot_summer or is_non_winter_warm):
        seasons = [s for s in seasons if s != "summer"]
        if not seasons:
            seasons = ["fall", "winter"]

    # Rule 2: Shorts, capris, baseball/sun caps, sandals, swimwear, sleeveless MUST NEVER include winter or 'all'
    if is_hot_summer or is_non_winter_warm:
        seasons = [s for s in seasons if s not in ("winter", "all")]
        if not seasons:
            seasons = ["spring", "summer"] if is_hot_summer else ["spring", "summer", "fall"]

    # Rule 3: Eliminate indiscriminate 4-season check (spring, summer, fall, winter)
    if set(seasons) >= {"spring", "summer", "fall", "winter"}:
        if is_heavy_cold and not (is_hot_summer or is_non_winter_warm):
            seasons = ["fall", "winter", "spring"]
        elif is_hot_summer:
            seasons = ["spring", "summer"]
        else:
            seasons = ["spring", "summer", "fall"]

    order = ["spring", "summer", "fall", "winter"]
    parsed["season"] = [s for s in order if s in seasons]


# ---------------------------------------------------------------------------
# Multilingual pattern, headwear, text & emblem lexicons
# Covering all 13 DressApp languages: EN, HE, AR, ES, FR, DE, IT, PT, NL, RU, ZH, JA, HI
# ---------------------------------------------------------------------------

_MULTILINGUAL_HEADWEAR_KEYWORDS = (
    # EN
    "cap", "hat", "baseball", "headwear", "beanie", "beret", "fedora", "bucket hat", "visor", "snapback",
    "turban", "yarmulke", "kippah", "keffiyeh", "kuffiyeh", "shemagh", "ghutra", "hijab", "shayla",
    "mitpachat", "tichel", "shtreimel", "spodik", "dastar", "pagri", "fez", "tarboosh", "kufi", "taqiyah", "agal",
    # HE
    "כובע", "מצחייה", "ברט", "מגבעת", "כיפה", "יארמולקה", "כאפייה", "שמאג", "טורבן", "דסטאר",
    "מטפחת", "טיכל", "שטריימל", "ספודיק", "חיג'אב", "תרבוש",
    # AR
    "قبعة", "طاقية", "كاب", "بيريه", "كوفية", "شماغ", "غترة", "عمامة", "حجاب", "طربوش", "عقال", "شيلة",
    # ES
    "gorra", "sombrero", "gorro", "boina", "visera", "turbante", "quipá", "velo", "hiyab",
    # FR
    "casquette", "chapeau", "bonnet", "béret", "visière", "turban", "kippa", "keffieh", "voile", "hijab",
    # DE
    "mütze", "kappe", "hut", "barett", "schirmmütze", "turban", "kippa", "kopftuch",
    # IT
    "cappellino", "cappello", "berretto", "cuffia", "visiera", "turbante", "kippah", "velo",
    # PT
    "boné", "chapéu", "gorro", "boina", "viseira", "turbante", "quipá", "véu",
    # NL
    "pet", "hoed", "muts", "baret", "klep", "tulband", "keppeltje", "hoofddoek",
    # RU
    "кепка", "бейсболка", "шапка", "шляпа", "берет", "козырек", "тюрбан", "кипа", "ермолка", "хиджаб", "куфия",
    # ZH
    "帽子", "棒球帽", "鸭舌帽", "贝雷帽", "针织帽", "礼帽", "头巾", "包头巾",
    # JA
    "帽子", "キャップ", "ハット", "ベレー帽", "ニット帽", "キャスケット", "ターバン", "ヒジャブ",
    # HI
    "टोपी", "कैप", "हैट", "बेरी", "पगड़ी", "दस्तार", "साफा", "हिजाब"
)

_MULTILINGUAL_TEXT_KEYWORDS = (
    # EN
    "word", "words", "letter", "letters", "lettering", "text", "slogan", "typography", "statement", "quote",
    # HE
    "כיתוב", "מילה", "מילים", "אותיות", "סלוגן", "טקסט",
    # AR
    "كتابة", "نص", "كلمات", "كلمة", "حروف", "شعار", "عبارة",
    # ES
    "texto", "palabra", "palabras", "letras", "letra", "lema", "eslogan", "tipografía",
    # FR
    "texte", "mot", "mots", "lettres", "lettre", "slogan", "typographie",
    # DE
    "text", "wort", "wörter", "buchstaben", "buchstabe", "slogan", "schriftzug",
    # IT
    "testo", "parola", "parole", "lettere", "lettera", "slogan", "scritta",
    # PT
    "texto", "palavra", "palavras", "letras", "letra", "slogan", "escrita", "tipografia",
    # NL
    "tekst", "woord", "woorden", "letters", "letter", "leus", "slogan", "belettering",
    # RU
    "текст", "слово", "слова", "буквы", "буква", "надпись", "лозунг", "слоган",
    # ZH
    "文字", "字母", "标语", "口号", "单词", "字体", "字样",
    # JA
    "文字", "テキスト", "レタリング", "スローガン", "ロゴ文字", "ワード",
    # HI
    "शब्द", "अक्षर", "टेक्स्ट", "नारा", "स्लोगन", "लिखावट"
)

_MULTILINGUAL_EMBLEM_KEYWORDS = (
    # EN
    "patch", "patches", "emblem", "crest", "badge", "flag", "insignia", "shield",
    # HE
    "פאץ'", "פאצ'", "סמל", "דגל", "תג",
    # AR
    "شارة", "رقعة", "شعار", "رمز", "علم", "وسام",
    # ES
    "parche", "parches", "emblema", "escudo", "insignia", "bandera",
    # FR
    "écusson", "patch", "emblème", "badge", "drapeau", "insigne",
    # DE
    "aufnäher", "patch", "emblem", "wappen", "abzeichen", "fahne", "flagge",
    # IT
    "toppa", "patch", "stemma", "emblema", "distintivo", "bandiera",
    # PT
    "patch", "retalho", "emblema", "brasão", "distintivo", "bandeira",
    # NL
    "patch", "embleem", "wapen", "badge", "vlag",
    # RU
    "нашивка", "патч", "эмблема", "герб", "шеврон", "флаг", "значок",
    # ZH
    "补丁", "徽章", "标志", "刺绣贴", "旗帜", "队标",
    # JA
    "ワッペン", "パッチ", "エンブレム", "紋章", "バッジ", "国旗",
    # HI
    "पैच", "प्रतीक", "बैज", "झंडा", "निशान"
)

_MULTILINGUAL_EMBROIDERED_KEYWORDS = (
    # EN
    "embroidered", "embroidery", "needlework", "stitched", "stitching", "stitch", "threaded",
    # HE
    "רקמה", "רקום", "רקומה", "רקומי", "תפירה", "תפור", "תפורה",
    # AR
    "تطريز", "مطرز", "مطرزة", "غرزة", "درزة", "منسوج بخيوط",
    # ES
    "bordado", "bordada", "bordados", "costura", "cosido", "pespunte",
    # FR
    "brodé", "brodée", "broderie", "cousu", "piqûre",
    # DE
    "bestickt", "stickerei", "gesteppt", "naht", "genäht",
    # IT
    "ricamato", "ricamata", "ricamo", "cucito", "cucitura",
    # PT
    "bordado", "bordada", "bordados", "costura", "costurado",
    # NL
    "geborduurd", "borduurwerk", "gestikt", "stiksel",
    # RU
    "вышивка", "вышитый", "вышитая", "строчка", "вышитое", "прошитый",
    # ZH
    "刺绣", "刺绣花纹", "缝线", "针织刺绣", "挑花",
    # JA
    "刺繍", "刺しゅう", "ステッチ", "縫い取り",
    # HI
    "कढ़ाई", "कढ़ाईदार", "सिलाई", "कसीदाकारी", "कशीदाकारी"
)

_MULTILINGUAL_CAMO_KEYWORDS = (
    # EN
    "camo", "camouflage", "camouflaged",
    # HE
    "צבאי", "הסוואה", "קמופלאז", "קמופלאז'",
    # AR
    "تمويه", "مموه", "عسكري",
    # ES
    "camuflaje", "camuflado", "militar",
    # FR
    "camouflage", "camouflé", "treillis",
    # DE
    "tarnung", "tarnmuster", "camouflage",
    # IT
    "mimetico", "mimetica", "camouflage",
    # PT
    "camuflagem", "camuflado",
    # NL
    "camouflage", "camouflerend",
    # RU
    "камуфляж", "камуфляжный", "милитари",
    # ZH
    "迷彩", "伪装色",
    # JA
    "迷彩", "カモフラージュ", "カモフラ",
    # HI
    "छलावरण", "कैमोफ्लेज", "सैन्य"
)

_MULTILINGUAL_PRINTED_KEYWORDS = (
    # EN
    "print", "printed", "graphic", "logo", "lettering", "artwork", "illustration", "slogan", "screen-print", "screenprint",
    # HE
    "הדפס", "הדפסה", "גרפי", "לוגו", "איור", "כיתוב",
    # AR
    "طباعة", "مطبوع", "مطبوعة", "جرافيك", "رسم", "شعار",
    # ES
    "estampado", "estampada", "gráfico", "logo", "serigrafía", "ilustración",
    # FR
    "imprimé", "imprimée", "graphisme", "graphique", "logo", "sérigraphie", "illustration",
    # DE
    "bedruckt", "druck", "grafik", "logo", "aufdruck", "illustration",
    # IT
    "stampato", "stampata", "grafica", "logo", "serigrafia", "stampa",
    # PT
    "estampado", "estampada", "gráfico", "logo", "serigrafia", "estampa",
    # NL
    "bedrukt", "print", "grafisch", "logo", "opdruk",
    # RU
    "принт", "напечатанный", "рисунок", "логотип", "графика", "печать",
    # ZH
    "印花", "印刷", "图案", "图标", "标志", "印字",
    # JA
    "プリント", "グラフィック", "ロゴ", "イラスト",
    # HI
    "प्रिंट", "प्रिंटेड", "ग्राफिक", "लोगो", "चित्र", "छपाई"
)

_MULTILINGUAL_GEOMETRIC_KEYWORDS = (
    # EN
    "geometric", "geometry", "texture", "textured", "weave", "waffle", "jacquard", "pique",
    "dot", "dots", "polka", "eyelet", "perforated", "mesh", "ribbed", "subtle",
    # HE
    "גיאומטרי", "מרקם", "טקסטורה", "נקודות", "עיגולים", "מחורר", "דוגמה", "ריב",
    # AR
    "هندسي", "منقط", "نسيج", "ملمس", "مضلع", "مشبك", "نقاط",
    # ES
    "geométrico", "textura", "texturizado", "lunares", "topos", "calado", "rejilla", "acanalado",
    # FR
    "géométrique", "texture", "texturé", "pois", "ajouré", "résille", "côtelé",
    # DE
    "geometrisch", "textur", "strukturiert", "punkte", "gepunktet", "mesh", "gerippt", "wabenmuster",
    # IT
    "geometrico", "trama", "strutturato", "pois", "traforato", "a coste", "retinato",
    # PT
    "geométrico", "textura", "texturizado", "poá", "bolinhas", "furadinho", "canelado",
    # NL
    "geometrisch", "textuur", "gestructureerd", "stippen", "geribbeld", "gaas",
    # RU
    "геометрический", "текстура", "фактура", "горошек", "сетка", "рубчик", "перфорация", "узор",
    # ZH
    "几何", "纹理", "提花", "圆点", "波点", "镂空", "网眼", "螺纹",
    # JA
    "幾何学", "テクスチャ", "ドット", "水玉", "メッシュ", "リブ", "ワッフル",
    # HI
    "ज्यामितीय", "बनावट", "पोल्का डॉट", "जालीदार", "रिब्ड", "बूंदी"
)

_MULTILINGUAL_STRIPE_KEYWORDS = (
    # EN
    "stripe", "striped", "stripes", "zebra", "pinstripe",
    # HE
    "פסים", "מפוספס", "זברה",
    # AR
    "مخطط", "مقلم", "خطوط", "حمار وحشي",
    # ES
    "rayas", "rayado", "líneas", "cebra",
    # FR
    "rayé", "rayures", "lignes", "zèbre",
    # DE
    "gestreift", "streifen", "zebra", "nadelstreifen",
    # IT
    "righe", "a righe", "strisce", "zebrato",
    # PT
    "listrado", "listras", "riscas", "zebra",
    # NL
    "gestreept", "strepen", "zebra",
    # RU
    "полоска", "полосатый", "в полоску", "зебра",
    # ZH
    "条纹", "斑马纹", "细条纹",
    # JA
    "ストライプ", "ボーダー", "縞模様", "ゼブラ",
    # HI
    "धारीदार", "धारियां", "ज़ेबरा"
)

_MULTILINGUAL_PLAID_KEYWORDS = (
    # EN
    "plaid", "check", "checker", "checkered", "tartan", "gingham",
    # HE
    "משובץ", "משבצות", "טרטאן", "גינגהאם",
    # AR
    "مربعات", "كاروهات", "تارتان",
    # ES
    "cuadros", "a cuadros", "tartán", "vichy",
    # FR
    "carreaux", "à carreaux", "tartan", "vichy",
    # DE
    "kariert", "schottenmuster", "gingham", "karomuster",
    # IT
    "a quadri", "scozzese", "quadretti",
    # PT
    "xadrez", "quadriculado", "tartã",
    # NL
    "geruit", "ruitjes", "tartan",
    # RU
    "клетка", "клетчатый", "в клетку", "тартан",
    # ZH
    "格子", "方格", "苏格兰格", "格纹",
    # JA
    "チェック", "格子柄", "タータン", "ギンガム",
    # HI
    "चेक", "चेक्स", "चौखाने"
)

_MULTILINGUAL_FLORAL_KEYWORDS = (
    # EN
    "floral", "flower", "flowers", "botanical", "blossom",
    # HE
    "פרח", "פרחוני", "פרחים",
    # AR
    "زهري", "ورد", "أزهار", "ورود", "مشجر",
    # ES
    "floral", "flores", "flor", "estampado floral",
    # FR
    "floral", "fleur", "fleurs", "fleuri",
    # DE
    "blumig", "blumen", "floral", "blumenmuster",
    # IT
    "floreale", "fiori", "fiore",
    # PT
    "floral", "flores", "florido",
    # NL
    "bloemen", "bloemig", "floraal",
    # RU
    "цветочный", "цветы", "в цветочек", "растительный",
    # ZH
    "碎花", "花朵", "花卉", "印花花",
    # JA
    "花柄", "フラワー", "ボタニカル",
    # HI
    "फ्लोरल", "फूल", "फूलों"
)


def _infer_glove_item_type(full_text: str, *, is_he: bool = False) -> str:
    """Return a natural, specific glove item_type based on item text."""
    txt = (full_text or "").lower()
    if any(w in txt for w in ("ski", "snow", "סקי", "שלג", "waterproof", "עמידות במים")):
        return "כפפות סקי" if is_he else "Ski Gloves"
    if any(w in txt for w in ("sport", "athletic", "running", "gym", "touch", "ספורט", "ריצה", "מגע", "כושר")):
        return "כפפות ספורט" if is_he else "Athletic Gloves"
    if any(w in txt for w in ("leather", "suede", "עור", "זמש")):
        return "כפפות עור" if is_he else "Leather Gloves"
    if any(w in txt for w in ("mitten", "mittens")):
        return "כפפות חורף" if is_he else "Mittens"
    if any(w in txt for w in ("winter", "knit", "wool", "fleece", "insulated", "חורף", "צמר", "סרוג", "פליז", "מבודד")):
        return "כפפות חורף" if is_he else "Winter Gloves"
    return "כפפות קלאסיות" if is_he else "Classic Gloves"


def _normalize_glove_fields(
    analysis: dict[str, Any],
    *,
    language: str | None = None,
    label: str | None = None,
    kind: str | None = None,
) -> bool:
    """Detect and normalize genuine gloves/mittens onto Accessories/Gloves, preventing
    SegFormer or accessory-schema fallbacks from reclassifying them as Bags, Headwear, Bottoms, or Shoes.
    """
    from .wearable_taxonomy import has_glove_keyword

    curr_low = str(analysis.get("category") or "").strip().lower()
    sub_low = str(analysis.get("sub_category") or "").strip().lower()
    item_low = str(analysis.get("item_type") or "").strip().lower()
    name_low = str(analysis.get("name") or "").strip().lower()
    title_low = str(analysis.get("title") or "").strip().lower()
    desc_low = str(analysis.get("description") or "").strip().lower()
    cap_low = str(analysis.get("caption") or "").strip().lower()
    tags_list = analysis.get("tags") if isinstance(analysis.get("tags"), list) else []
    tags_txt = " ".join(str(t) for t in tags_list if t).lower()
    glove_txt = f"{curr_low} {sub_low} {item_low} {name_low} {title_low} {desc_low} {cap_low} {tags_txt}"
    lbl_low = (label or "").lower()
    kind_low = (kind or "").lower()
    is_explicit_bag_lbl = ("bag" in lbl_low or kind_low == "bag") and any(
        w in name_low or w in title_low
        for w in ("bag", "tote", "handbag", "purse", "backpack", "clutch", "תיק", "תרמיל")
    )
    if is_explicit_bag_lbl or not has_glove_keyword(glove_txt):
        return False

    is_he = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in glove_txt)
    analysis["is_clothing"] = True
    analysis["category"] = "Accessories"
    analysis["sub_category"] = "כפפות" if is_he else "Gloves"
    if (
        not item_low
        or item_low in {
            "gloves", "כפפות", "headwear", "כובע קלאסי", "bag", "bags", "handbag", "תיק",
            "תיק יד", "belt", "belts", "חגורת עור", "shorts", "pants", "shoes", "upper_clothes",
            "non-clothing", "non_clothing", "accessories", "accessory", "garment", "item",
        }
        or any(b in item_low for b in ("skirt", "pant", "short", "shoe", "boot", "bag", "תיק", "כובע", "חצאית", "מכנס", "חולצה", "קלאסי כפפות"))
    ):
        analysis["item_type"] = _infer_glove_item_type(glove_txt, is_he=is_he)
    for fld in ("name", "title"):
        val_g = str(analysis.get(fld) or "").strip()
        if val_g and not has_glove_keyword(val_g) and any(
            b in val_g.lower() for b in ("תיק", "bag", "handbag", "purse", "shorts", "pants", "מכנסי", "חצאית", "כובע")
        ):
            analysis[fld] = analysis["item_type"]
    return True


def _normalize_hijab_headwear_fields(
    analysis: dict[str, Any],
    *,
    language: str | None = None,
    label: str | None = None,
    kind: str | None = None,
) -> bool:
    """Detect and normalize hijabs, headscarves, and head wraps onto
    Accessories / Headwear / Hijab so they are never misfiled under
    Scarves & Wraps (which maps 3D avatars to NECKTIE instead of headwear).
    """
    from .wearable_taxonomy import has_headscarf_hijab_keyword, has_specific_hijab_keyword

    sub_low = str(analysis.get("sub_category") or "").strip().lower()
    item_low = str(analysis.get("item_type") or "").strip().lower()
    name_low = str(analysis.get("name") or "").strip().lower()
    title_low = str(analysis.get("title") or "").strip().lower()
    desc_low = str(analysis.get("description") or "").strip().lower()
    cap_low = str(analysis.get("caption") or "").strip().lower()
    tags_list = analysis.get("tags") if isinstance(analysis.get("tags"), list) else []
    tags_txt = " ".join(str(t) for t in tags_list if t).lower()
    lbl_low = (label or "").strip().lower()
    kind_low = (kind or "").strip().lower()

    hijab_txt = f"{sub_low} {item_low} {name_low} {title_low} {desc_low} {cap_low} {tags_txt} {lbl_low}"
    if not has_headscarf_hijab_keyword(hijab_txt):
        return False

    # Do not reclassify a full-body abaya/dress/kaftan crop merely because its styling caption mentions a hijab.
    title_name_txt = f"{name_low} {title_low}"
    if (
        kind_low != "headwear"
        and "hijab" not in lbl_low
        and any(d in title_name_txt for d in ("abaya", "kaftan", "caftan", "jalabiya", "galabiya", "dress", "gown", "שמלה", "עבאיה", "קפטן"))
        and not has_headscarf_hijab_keyword(title_name_txt)
    ):
        return False

    is_he = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in hijab_txt)
    is_specific_hijab = has_specific_hijab_keyword(hijab_txt) or "hijab" in lbl_low
    is_turban = ("turban" in hijab_txt or "טורבן" in hijab_txt or "توربان" in hijab_txt) and not is_specific_hijab

    if is_specific_hijab:
        canon_item = "חיג'אב" if is_he else "Hijab"
    elif is_turban:
        canon_item = "טורבן" if is_he else "Turban"
    else:
        canon_item = "כיסוי ראש" if is_he else "Headscarf"

    analysis["is_clothing"] = True
    analysis["category"] = "Accessories"
    analysis["sub_category"] = "כובעים" if is_he else "Headwear"

    bad_item_tokens = (
        "scarf", "scarves", "shawl", "wrap", "cape", "poncho", "headwear",
        "hat", "classic hat", "accessories", "accessory", "garment", "item",
        "non-clothing", "non_clothing", "צעיף", "כובע קלאסי", "שאל", "שכמייה",
    )
    if not item_low or any(t in item_low for t in bad_item_tokens):
        analysis["item_type"] = canon_item

    curr_dc = str(analysis.get("dress_code") or "").strip().lower()
    if not curr_dc or curr_dc == "casual":
        analysis["dress_code"] = "traditional"
    if is_specific_hijab:
        if not str(analysis.get("tradition") or "").strip():
            analysis["tradition"] = "איסלאמית" if is_he else "Islamic"
        analysis["gender"] = "women"
        analysis["season"] = ["all"]

    for fld in ("name", "title"):
        val_h = str(analysis.get(fld) or "").strip()
        if not val_h or has_headscarf_hijab_keyword(val_h):
            continue
        if is_he:
            updated = re.sub(r"\b(צעיף|שאל|שכמייה|כובע)\b", canon_item, val_h).strip()
        else:
            updated = re.sub(r"(?i)\b(scarf|scarves|shawl|wrap|cape|poncho|hat)\b", canon_item, val_h).strip()
        analysis[fld] = updated if updated != val_h else f"{val_h} {canon_item}".strip()

    return True


def _coerce_single_garment(
    parsed: dict[str, Any] | list[dict[str, Any]],
    user_gender: str | None = None,
    language: str | None = None,
    *,
    model_gender: str | None = None,
) -> dict[str, Any]:
    """Collapse a list-of-garments response into the single-item contract.

    Eyes v3 (Gemma 4) sometimes returns ``[{...}, {...}]`` when a crop
    accidentally bundles two garments, or in the already-cropped fast
    path. ``analyze()`` is contractually single-garment, so we pick the
    first entry (model orders by prominence) and log so we can monitor
    how often this happens.
    """
    if isinstance(parsed, list):
        items = [x for x in parsed if isinstance(x, dict)]
        if not items:
            return {}
        if len(items) > 1:
            logger.info(
                "Eyes returned %d garments in one call; using the first "
                "(consider tightening crop or upgrading to multi-item path)",
                len(items),
            )
        res = dict(items[0])
    elif isinstance(parsed, dict):
        res = dict(parsed)
    else:
        return {}

    from .wearable_taxonomy import has_glove_keyword, _rescue_misflagged_wearable
    _rescue_misflagged_wearable(res, language=language)

    _sanitize_sleeve_and_cut_for_non_tops(res)
    _sanitize_sandals_and_footwear(res)
    _sanitize_footwear_anatomy(res)
    _sanitize_garment_anatomy(res)
    _sanitize_sweatpants_and_trainer(res)
    _sanitize_hoodie_and_sweatshirts(res, language=language)
    _sanitize_foreign_token_bleed(res, language=language)
    _sanitize_cross_category_contamination(res, language=language)

    norm_model = resolve_garment_gender(model_gender)
    cat_lower = (res.get("category") or "").strip().lower()
    sub_lower = (res.get("sub_category") or "").strip().lower()
    tags_list = res.get("tags") if isinstance(res.get("tags"), list) else []
    tags_text = " ".join(str(t) for t in tags_list if t).lower()
    full_text = f"{res.get('item_type', '')} {res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {tags_text}".lower()
    from .wearable_taxonomy import has_headscarf_hijab_keyword
    is_he = ((language or "").lower() in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_text)

    # Ensure gloves, headwear and accessories are properly rooted in Accessories
    is_glove_item = has_glove_keyword(f"{full_text} {sub_lower}")
    is_hijab_or_headscarf = (not is_glove_item) and _normalize_hijab_headwear_fields(res, language=language)
    is_headwear_item = (
        not is_glove_item
        and (
            is_hijab_or_headscarf
            or bool(re.search(r"\b(hats?|caps?|beanies?|visors?|headwear|berets?|fedora|chullo)\b", f"{full_text} {sub_lower}"))
            or "כובע" in full_text
            or "כובע" in sub_lower
        )
        and not (
            not is_hijab_or_headscarf
            and any(w in sub_lower or w in full_text for w in ("cape", "poncho", "capes & ponchos", "שכמי", "פונצ'ו"))
        )
    )
    is_belt_item = (not is_glove_item) and any(w in full_text or w in sub_lower for w in ("belt", "חגור"))
    if is_glove_item:
        _normalize_glove_fields(res, language=language)
        cat_lower = "accessories"
        sub_lower = (res.get("sub_category") or "").strip().lower()
    elif is_headwear_item:
        res["category"] = "Accessories"
        cat_lower = "accessories"
        if is_hijab_or_headscarf:
            sub_lower = (res.get("sub_category") or "").strip().lower()
        elif not sub_lower or sub_lower in {"top", "tops", "bottom", "bottoms", "shirt", "pants", "trousers", "t-shirt", "scarves & wraps"}:
            res["sub_category"] = "Headwear"
            sub_lower = "headwear"
    elif is_belt_item:
        res["category"] = "Accessories"
        cat_lower = "accessories"
        if not sub_lower or sub_lower in {"top", "tops", "bottom", "bottoms", "shirt", "pants", "trousers", "skirt"}:
            res["sub_category"] = "Belts"
            sub_lower = "belts"
    elif not cat_lower:
        # If category is completely missing, infer from full_text or default to Top
        if any(w in full_text for w in ("jean", "pant", "short", "skirt", "trouser", "legging")):
            res["category"] = "Bottom"
            cat_lower = "bottom"
        elif any(w in full_text for w in (
            "coat", "jacket", "parka", "blazer", "cardigan", "sweater", "pullover", "knitwear",
            "hoodie", "sweatshirt", "raincoat", "windbreaker", "windcoat",
            "מעיל", "ז'קט", "ג'קט", "בלייזר", "סוודר", "סריג", "קרדיגן", "קפוצ'ון", "סווטשירט",
        )):
            res["category"] = "Outerwear"
            cat_lower = "outerwear"
        elif any(w in full_text for w in ("dress", "gown")):
            res["category"] = "Dress"
            cat_lower = "dress"
        elif any(w in full_text for w in ("shoe", "sneaker", "boot", "heel", "sandal")):
            res["category"] = "Footwear"
            cat_lower = "footwear"
        elif any(w in full_text for w in ("sunglass", "glasses", "bag", "scarf", "משקפ", "תיק", "צעיף")) or is_glove_item:
            res["category"] = "Accessories"
            cat_lower = "accessories"
        else:
            res["category"] = "Top"
            cat_lower = "top"

    # Subcategory collision prevention: NEVER allow sub_category to be identical to category or generic "Top"/"Tops"/"Bottom"/"Bottoms"
    if sub_lower in {"top", "tops", "bottom", "bottoms", "outerwear", "full body", "dress", "dresses", "footwear", "accessories", "clothing", "garment", ""} or sub_lower == cat_lower:
        if cat_lower == "top":
            if any(w in full_text for w in ("hoodie", "sweatshirt", "hooded", "קפוצ'ון", "קפוצון", "קפוצ", "סווטשירט", "סווטשרט", "худи", "толстовк")):
                res["sub_category"] = "Hoodie"
            elif any(w in full_text for w in ("blouse", "בלוזה", "cap-sleeve", "cap sleeve", "flutter")) and norm_model != "men":
                res["sub_category"] = "Blouse"
            elif any(w in full_text for w in ("sweater", "cardigan", "knit", "סוודר")) and not any(w in full_text for w in ("hoodie", "sweatshirt", "קפוצ", "סווטשירט")):
                res["sub_category"] = "Sweater"
            elif any(w in full_text for w in ("tank", "camisole", "גופיי")):
                res["sub_category"] = "Tank Top"
            elif any(w in full_text for w in ("t-shirt", "t_shirt", "tshirt", "חולצת טי", "חולצות טי", "טי-שירט", "טישירט")) or re.search(r"\btee\b|\btees\b|\bטי\b", full_text):
                res["sub_category"] = "T-Shirt"
            else:
                res["sub_category"] = "Shirt" if norm_model == "men" else ("Blouse" if (res.get("gender") == "women" or norm_model == "women") else "Shirt")
        elif cat_lower == "bottom":
            if any(w in full_text for w in ("chino", "chinos", "צ'ינו", "slacks", "trouser", "trousers", "pleat", "tailored pant", "dress pant")):
                res["sub_category"] = "Pants"
            elif any(w in full_text for w in ("jean", "denim", "גינס")) and not any(w in full_text for w in ("chino", "chinos", "צ'ינו")):
                res["sub_category"] = "Jeans"
            elif any(w in full_text for w in ("short", "שורט", "קצר")):
                res["sub_category"] = "Shorts"
            elif any(w in full_text for w in ("skirt", "חצאית")):
                res["sub_category"] = "Skirt"
            elif any(w in full_text for w in ("legging", "טייץ")):
                res["sub_category"] = "Leggings"
            else:
                res["sub_category"] = "Pants"
        elif cat_lower == "outerwear":
            if any(w in full_text for w in ("hoodie", "sweatshirt", "hooded", "קפוצ'ון", "קפוצון", "קפוצ", "סווטשירט", "סווטשרט", "худи", "толстовк")):
                res["sub_category"] = "Hoodie"
            elif any(w in full_text for w in ("cardigan", "קרדיגן")):
                res["sub_category"] = "Cardigan"
            elif any(w in full_text for w in ("sweater", "pullover", "knitwear", "jumper", "סוודר", "סריג", "סריגים")):
                res["sub_category"] = "Sweater"
            elif any(w in full_text for w in ("blazer", "בלייזר")):
                res["sub_category"] = "Blazer"
            elif any(w in full_text for w in ("coat", "מעיל", "parka", "trench", "overcoat", "raincoat")):
                res["sub_category"] = "Coats"
            else:
                res["sub_category"] = "Jackets"
        elif cat_lower in ("full body", "dress"):
            res["sub_category"] = "Dresses"
        elif cat_lower == "footwear":
            if any(w in full_text for w in ("sandal", "סנדל", "open-toe", "strappy", "wedge", "espadrille")):
                res["sub_category"] = "Sandals"
            elif any(w in full_text for w in ("heel", "pump", "עקב", "stiletto")):
                res["sub_category"] = "Heels"
            elif any(w in full_text for w in ("monk", "oxford", "derby", "brogue", "wingtip", "dress shoe")):
                res["sub_category"] = "Shoes"
            elif any(w in full_text for w in ("boot", "מגף", "מגפיים")):
                res["sub_category"] = "Boots"
            elif any(w in full_text for w in ("sneaker", "סניקרס", "running", "athletic")):
                res["sub_category"] = "Sneakers"
            elif any(w in full_text for w in ("loafer", "מוקסין", "slip-on", "flat")):
                res["sub_category"] = "Loafers"
            elif any(w in full_text for w in ("slide", "flip-flop", "כפכף", "clog")):
                res["sub_category"] = "Slides"
            else:
                res["sub_category"] = "Shoes"
        elif cat_lower in ("accessories", "accessory"):
            if has_glove_keyword(full_text):
                res["sub_category"] = "כפפות" if is_he else "Gloves"
            elif any(w in full_text for w in ("sunglass", "glasses", "shades", "eyewear", "משקפ")):
                res["sub_category"] = "Sunglasses"
            elif has_headscarf_hijab_keyword(full_text) or any(w in full_text for w in ("hat", "cap", "beanie", "trapper", "beret", "fedora", "כובע")):
                res["sub_category"] = "Headwear"
            elif any(w in full_text for w in ("bag", "backpack", "tote", "purse", "clutch", "handbag", "תיק")):
                res["sub_category"] = "Bags"
            elif any(w in full_text for w in ("belt", "חגורה")):
                res["sub_category"] = "Belts"
            elif any(w in full_text for w in ("scarf", "shawl", "wrap", "צעיף")):
                res["sub_category"] = "Scarves & Wraps"
            else:
                res["sub_category"] = "Headwear"
        else:
            res["sub_category"] = "T-Shirt" if cat_lower == "top" else "Garment"
        sub_lower = (res.get("sub_category") or "").strip().lower()

    if cat_lower == "footwear" or sub_lower in {"shoes", "shoe", "casual shoes", "sneaker", "sneakers", "boots", "boot", "נעליים", "סניקרס"}:
        if any(w in full_text for w in ("sandal", "סנדל", "open-toe", "strappy", "wedge", "espadrille")):
            res["sub_category"] = "סנדלים" if is_he else "Sandals"
            sub_lower = "sandal" if not is_he else "סנדלים"
        elif any(w in full_text for w in ("monk", "oxford", "derby", "brogue", "wingtip", "dress shoe")) and not any(w in full_text for w in ("combat", "hiking", "timberland", "winter boot", "cowboy")):
            res["sub_category"] = "נעליים" if is_he else "Shoes"
            sub_lower = "shoes"
            if "monk" in full_text:
                res["item_type"] = "Double Monk Strap Shoes" if "double" in full_text else "Monk Strap Shoes"
            elif "oxford" in full_text:
                res["item_type"] = "Oxford Shoes"
            elif "derby" in full_text:
                res["item_type"] = "Derby Shoes"
            elif "brogue" in full_text:
                res["item_type"] = "Brogues"

    # Guarantee item_type is never blank or equal to category
    itype_lower = (res.get("item_type") or "").strip().lower()
    if not res.get("item_type") or itype_lower in {"top", "tops", "bottom", "bottoms", "outerwear", "full body", "footwear", "accessories", "clothing", "garment", ""} or itype_lower == cat_lower:
        res["item_type"] = res.get("sub_category") or "Shirt"
        itype_lower = (res["item_type"] or "").strip().lower()

    # Guarantee item_type and sub_category are distinct, aligned, and specific
    contradictory_footwear = (any(w in sub_lower for w in ("sandal", "סנדל")) and any(w in itype_lower for w in ("sneaker", "boot", "loafer", "shoe", "סניקרס", "מגף", "נעלי")))
    contradictory_bottom = (any(w in full_text for w in ("sweat", "jogger", "trainer", "טרנינג", "פוטר", "footer")) and any(w in itype_lower for w in ("tailor", "chino", "slacks", "suit", "צ'ינו")))
    if itype_lower == sub_lower or contradictory_footwear or contradictory_bottom:
        full_text_itype = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')}".lower()
        is_summer = any(s in res.get("season", []) for s in ("summer", "spring")) or any(w in full_text_itype for w in ("short", "cap", "summer", "קצר", "קיץ"))
        if any(w in sub_lower for w in ("hoodie", "sweatshirt", "קפוצ", "סווטשירט")):
            is_zip = any(w in full_text_itype for w in ("zip", "zipper", "רוכסן"))
            res["item_type"] = ("קפוצ'ון עם רוכסן" if is_zip else "קפוצ'ון") if is_he else ("Zip Hoodie" if is_zip else "Hoodie")
        elif any(w in sub_lower for w in ("t-shirt", "t_shirt", "tshirt", "חולצת טי", "חולצות טי", "טי-שירט", "טישירט")) or re.search(r"\btee\b|\btees\b|\bטי\b", sub_lower):
            if is_summer or any(w in full_text_itype for w in ("cap", "flutter", "short")):
                res["item_type"] = "חולצת טי שרוול קצר" if is_he else "Short-Sleeve T-Shirt"
            elif any(w in full_text_itype for w in ("long", "ארוך")):
                res["item_type"] = "חולצת טי שרוול ארוך" if is_he else "Long-Sleeve T-Shirt"
            else:
                res["item_type"] = "חולצת טי שרוול קצר" if is_he else "Short-Sleeve T-Shirt"
        elif any(w in sub_lower for w in ("shirt", "מכופתרת")):
            res["item_type"] = ("חולצה קצרה" if is_summer else "חולצה מכופתרת") if is_he else ("Short-Sleeve Shirt" if is_summer else "Button-Down Shirt")
        elif any(w in sub_lower for w in ("blouse", "בלוזה")):
            res["item_type"] = ("בלוזה קצרה" if is_summer else "בלוזה אלגנטית") if is_he else ("Cap-Sleeve Blouse" if is_summer else "Casual Blouse")
        elif any(w in sub_lower for w in ("jeans", "ג'ינס", "גינס")):
            if any(w in full_text_itype for w in ("chino", "chinos", "צ'ינו", "slacks")):
                res["sub_category"] = "מכנסיים" if is_he else "Pants"
                res["item_type"] = "מכנסי צ'ינו" if is_he else "Chinos"
            else:
                res["item_type"] = "ג'ינס גזרה ישרה" if is_he else "Straight Jeans"
        elif any(w in sub_lower for w in ("pants", "trousers", "מכנסי")):
            is_athletic_sweats = any(w in full_text_itype for w in (
                "sweat", "jogger", "trainer", "טרנינג", "פוטר", "fleece", "drawstring", "elastic", "track", "lounge", "sweatpant", "footer"
            ))
            if is_athletic_sweats:
                res["sub_category"] = "מכנסיים" if is_he else "Pants"
                res["item_type"] = "מכנסי טרנינג" if is_he else "Sweatpants"
                res["dress_code"] = "casual"
                fabrics = res.get("fabric_materials")
                if not fabrics or any(str(f.get("name", "")).lower() == "wool" for f in fabrics if isinstance(f, dict)):
                    res["fabric_materials"] = [{"name": "Cotton", "pct": 80}, {"name": "Polyester", "pct": 20}]
                for fld in ("name", "title"):
                    if res.get(fld):
                        val_s = str(res[fld])
                        cleaned_val = re.sub(r"(?i)\bwool\s+tailored\s+trousers?\b", "מכנסי טרנינג" if is_he else "Casual Sweatpants", val_s)
                        cleaned_val = re.sub(r"(?i)\btailored\s+trousers?\b", "מכנסי טרנינג" if is_he else "Sweatpants", cleaned_val)
                        cleaned_val = re.sub(r"(?i)\btailored\s+pants?\b", "מכנסי טרנינג" if is_he else "Sweatpants", cleaned_val)
                        cleaned_val = re.sub(r"(?i)\bwool\s+trousers?\b", "מכנסי טרנינג" if is_he else "Fleece Joggers", cleaned_val)
                        cleaned_val = re.sub(r"(?i)\bchinos?\b", "מכנסי טרנינג" if is_he else "Sweatpants", cleaned_val)
                        res[fld] = cleaned_val.strip()
            elif any(w in full_text_itype for w in (
                "capri", "capris", "3/4 length", "3/4 pant", "3/4 pants", "pedal pusher", "pantacourt",
                "caprihose", "pinocchietto", "капри", "бриджи", "七分裤", "カプリ", "कैपरी", "קפרי", "שלושת רבעי", "كابري"
            )):
                res["item_type"] = "מכנסי קפרי" if is_he else ("Cargo Capris" if any(w in full_text_itype for w in ("cargo", "קארגו", "דגמח")) else "Capris")
            elif any(w in full_text_itype for w in ("chino", "chinos", "צ'ינו")):
                res["item_type"] = "מכנסי צ'ינו" if is_he else "Chinos"
            elif any(w in full_text_itype for w in ("cargo", "קארגו", "דגמח")):
                res["item_type"] = "מכנסי דגמ\"ח" if is_he else "Cargo Pants"
            elif any(w in full_text_itype for w in ("tailor", "suit", "formal", "dress pant", "crease", "pleat")):
                res["item_type"] = "מכנסיים מחויטים" if is_he else "Tailored Trousers"
                res["dress_code"] = "business"
            elif any(w in full_text_itype for w in ("cotton", "twill", "khaki", "tan", "beige")):
                res["item_type"] = "מכנסי צ'ינו" if is_he else "Chinos"
            else:
                res["item_type"] = "מכנסי קז'ואל" if is_he else "Casual Pants"
        elif any(w in sub_lower for w in ("sandal", "סנדל")):
            if any(w in full_text_itype for w in ("heel", "heeled", "wedge", "high")):
                res["item_type"] = "סנדלי עקב" if is_he else "Heeled Sandals"
            elif any(w in full_text_itype for w in ("strap", "gladiator")):
                res["item_type"] = "סנדלי רצועות" if is_he else "Strappy Sandals"
            elif any(w in full_text_itype for w in ("slide", "slip")):
                res["item_type"] = "כפכפי סלייד" if is_he else "Slide Sandals"
            else:
                res["item_type"] = ("סנדלים פתוחים" if any(w in full_text_itype for w in ("open", "toe", "pattern", "print")) else "סנדלים שטוחים") if is_he else ("Open-Toe Sandals" if any(w in full_text_itype for w in ("open", "toe", "pattern", "print")) else "Flat Sandals")
        elif any(w in sub_lower for w in ("sneaker", "סניקרס")):
            if any(w in full_text_itype for w in ("high-top", "high top")):
                res["item_type"] = "סניקרס גבוהות" if is_he else "High-Top Sneakers"
            elif any(w in full_text_itype for w in ("running", "athletic", "sport")):
                res["item_type"] = "סניקרס ריצה" if is_he else "Running Sneakers"
            else:
                res["item_type"] = "סניקרס נמוכות" if is_he else "Low-Top Sneakers"
        elif any(w in sub_lower for w in ("shoe", "נעלי")):
            res["item_type"] = "נעלי קז'ואל" if is_he else "Casual Shoes"
        elif any(w in sub_lower for w in ("sunglass", "glasses", "shades", "משקפ")):
            res["item_type"] = "משקפי שמש קלאסיים" if is_he else "Classic Sunglasses"
        elif any(w in sub_lower for w in ("coat", "מעיל")):
            res["item_type"] = "מעיל מחויט" if is_he else "Tailored Coat"
        elif any(w in sub_lower for w in ("jacket", "ג'קט")):
            res["item_type"] = "ג'קט קז'ואל" if is_he else "Casual Jacket"
        elif any(w in sub_lower for w in ("hoodie", "sweatshirt", "קפוצ", "סווטשירט")):
            is_zip = any(w in full_text_itype for w in ("zip", "zipper", "רוכסן"))
            res["item_type"] = ("קפוצ'ון עם רוכסן" if is_zip else "קפוצ'ון") if is_he else ("Zip Hoodie" if is_zip else "Hoodie")
        elif any(w in sub_lower for w in ("sweater", "סוודר", "סריג")):
            res["item_type"] = "סוודר צווארון עגול" if is_he else "Crew-Neck Sweater"
        elif any(w in sub_lower for w in ("skirt", "חצאית")):
            res["item_type"] = "חצאית A-Line" if is_he else "A-Line Skirt"
        elif any(w in sub_lower for w in ("dress", "שמלה")):
            res["item_type"] = "שמלת מידי" if is_he else "Midi Dress"
        elif any(w in sub_lower for w in ("headwear", "hat", "cap", "beanie", "כובע")):
            if "beanie" in full_text_itype:
                res["item_type"] = "כובע גרב" if is_he else "Beanie"
            elif any(w in full_text_itype for w in ("cap", "baseball", "visor", "מצחייה")):
                res["item_type"] = "כובע מצחייה" if is_he else "Baseball Cap"
            elif "trapper" in full_text_itype:
                res["item_type"] = "כובע טרפר" if is_he else "Trapper Hat"
            else:
                res["item_type"] = "כובע קלאסי" if is_he else "Classic Hat"
        elif any(w in sub_lower for w in ("bag", "תיק")):
            res["item_type"] = "תיק יד" if is_he else "Handbag"
        elif any(w in sub_lower for w in ("belt", "חגורה")):
            res["item_type"] = "חגורת עור" if is_he else "Leather Belt"
        elif any(w in sub_lower for w in ("scarf", "צעיף")):
            res["item_type"] = "צעיף סרוג" if is_he else "Knit Scarf"
        elif has_glove_keyword(sub_lower):
            res["item_type"] = _infer_glove_item_type(full_text_itype, is_he=is_he)
        else:
            fallback_sub = res.get("sub_category") or ("פריט" if is_he else "Item")
            if cat_lower in ("top", "tops") or any(w in sub_lower for w in ("shirt", "top", "tee", "blouse")):
                res["item_type"] = ("חולצה קצרה" if is_summer else "חולצה קלאסית") if is_he else (f"Short-Sleeve {fallback_sub}" if is_summer else f"Classic {fallback_sub}")
            else:
                res["item_type"] = f"{fallback_sub} קלאסי" if is_he else f"Classic {fallback_sub}"
        itype_lower = (res["item_type"] or "").strip().lower()

    _sanitize_sleeve_and_cut_for_non_tops(res)
    _sanitize_sandals_and_footwear(res)
    _sanitize_footwear_anatomy(res)
    _sanitize_garment_anatomy(res)
    _sanitize_sweatpants_and_trainer(res)
    _sanitize_hoodie_and_sweatshirts(res, language=language)
    _sanitize_tshirt_and_tops(res)
    cat_lower = (res.get("category") or "").strip().lower()
    sub_lower = (res.get("sub_category") or "").strip().lower()
    itype_lower = (res.get("item_type") or "").strip().lower()

    # Footwear pluralization and localization
    if cat_lower == "footwear" or sub_lower in {"boot", "shoe", "sneaker", "heel", "loafer", "sandal", "pump", "clog", "slide", "נעליים", "סנדלים", "כפכפים", "מגפיים"}:
        plural_map = {
            "boot": "Boots",
            "shoe": "Shoes",
            "sneaker": "Sneakers",
            "heel": "Heels",
            "loafer": "Loafers",
            "sandal": "Sandals",
            "pump": "Pumps",
            "ankle boot": "Ankle Boots",
            "knee-high boot": "Knee-High Boots",
            "leather boot": "Leather Boots",
            "clog": "Clogs",
            "slide": "Slides",
        }
        if is_he:
            he_footwear_map = {
                "boot": "מגפיים", "boots": "מגפיים", "ankle boot": "מגפונים", "ankle boots": "מגפונים",
                "shoe": "נעליים", "shoes": "נעליים", "casual shoe": "נעלי קז'ואל", "casual shoes": "נעלי קז'ואל",
                "sneaker": "סניקרס", "sneakers": "סניקרס", "heel": "נעלי עקב", "heels": "נעלי עקב",
                "loafer": "לופרים", "loafers": "לופרים", "sandal": "סנדלים", "sandals": "סנדלים",
                "clog": "כפכפים", "clogs": "כפכפים", "slide": "כפכפים", "slides": "כפכפים",
                "flopper": "כפכפים", "floppers": "כפכפים", "slipper": "נעלי בית", "slippers": "נעלי בית",
                "flat": "נעליים שטוחות", "flats": "נעליים שטוחות", "dress shoe": "נעליים אלגנטיות", "dress shoes": "נעליים אלגנטיות",
            }
            if sub_lower in he_footwear_map:
                res["sub_category"] = he_footwear_map[sub_lower]
            if itype_lower in he_footwear_map:
                res["item_type"] = he_footwear_map[itype_lower]
            if res.get("sub_category") and str(res.get("sub_category")).lower() in he_footwear_map:
                res["sub_category"] = he_footwear_map[str(res.get("sub_category")).lower()]
            if res.get("item_type") and str(res.get("item_type")).lower() in he_footwear_map:
                res["item_type"] = he_footwear_map[str(res.get("item_type")).lower()]
        else:
            if sub_lower in plural_map:
                res["sub_category"] = plural_map[sub_lower]
            elif res.get("sub_category") and not str(res.get("sub_category")).endswith("s"):
                res["sub_category"] = f"{res['sub_category']}s"

            if itype_lower in plural_map:
                res["item_type"] = plural_map[itype_lower]
            elif res.get("item_type") and not str(res.get("item_type")).endswith("s"):
                res["item_type"] = f"{res['item_type']}s"

    # Gender inference: analyze tailoring intent and respect user gender fallback
    norm_user = resolve_garment_gender(user_gender)
    norm_model = resolve_garment_gender(model_gender) or resolve_garment_gender(res.get("model_gender"))
    raw_g = (res.get("gender") or "").strip().lower()
    g_val = _GENDER_ALIASES.get(raw_g, raw_g)

    pat_val = (res.get("pattern") or "").strip().lower()
    item_display_name = res.get("name") or res.get("title")
    is_fem_cut = is_distinctly_feminine_garment(cat_lower, sub_lower, itype_lower, name=item_display_name, full_text=full_text, pattern=pat_val)
    is_masc_cut = is_distinctly_masculine_garment(cat_lower, sub_lower, itype_lower, name=item_display_name, full_text=full_text)
    is_unisex_cut = is_distinctly_unisex_garment(cat_lower, sub_lower, itype_lower, name=item_display_name, full_text=full_text, pattern=pat_val)

    # Feminine tops with floral prints or feminine cuts should NEVER be "Tailored Shirts"
    if is_fem_cut or res.get("gender") == "women" or any(w in full_text for w in ("floral", "flower", "פרח", "blouse", "בלוזה")):
        if sub_lower in ("tailored shirts", "tailored shirt", "tailored_shirts", "tailored_shirt"):
            res["sub_category"] = "Blouse"
            sub_lower = "blouse"
        if itype_lower in ("tailored shirts", "tailored shirt", "crew-neck t-shi", "crew-neck t-shirt", "crew neck t-shirt") and any(w in full_text for w in ("floral", "flower", "פרח")):
            res["item_type"] = "Floral Print Blouse" if "blouse" in full_text else "Floral Print Short-Sleeve Top"
            itype_lower = res["item_type"].lower()

    if itype_lower.endswith("-shi") or itype_lower.endswith(" t-shi"):
        res["item_type"] = res["item_type"].replace("-shi", "-Shirt").replace(" t-shi", " T-Shirt")
        itype_lower = res["item_type"].lower()

    # Strict 3-step gender determination hierarchy:
    # 1. Human Model Gender: If an identifiable human model is detected in the photo, align with the model's gender.
    # 2. Garment Criteria (Singlet analysis): If no model (flat lay, hanger, product), analyze garment silhouette, cut, pattern, and LLM vision prediction.
    # 3. Uncertain basics: If the garment is a neutral basic without clear gender cues, fall back to user's profile gender.
    # RULE: NEVER use a default gender; NEVER default to "men".
    if norm_model in ("men", "women"):
        res["gender"] = norm_model
        if norm_model == "men":
            if sub_lower == "blouse":
                res["sub_category"] = "Shirt"
            if itype_lower in ("cap-sleeve blouse", "casual blouse", "blouse"):
                res["item_type"] = "Short-Sleeve Shirt" if any(w in full_text for w in ("short", "summer", "קצר")) else "Button-Down Shirt"
    elif is_fem_cut:
        res["gender"] = "women"
    elif is_masc_cut:
        res["gender"] = "men"
    elif is_unisex_cut or g_val == "unisex":
        res["gender"] = "unisex"
    elif g_val == "kids":
        res["gender"] = "kids"
    elif norm_user in ("men", "women"):
        # Anchor uncertain/neutral basics without clear gender cues to user's profile gender
        res["gender"] = norm_user
    elif g_val in ("women", "men"):
        # Honor model's visual prediction when no user profile gender
        res["gender"] = g_val
    elif g_val in _VALID_GENDER:
        res["gender"] = g_val
    else:
        # No model, no garment cues, and no user profile gender — safe neutral is unisex
        res["gender"] = "unisex"

    from .wearable_taxonomy import has_specific_hijab_keyword
    if has_specific_hijab_keyword(f"{sub_lower} {itype_lower} {full_text}"):
        res["gender"] = "women"

    # Color refinement: upgrade generic "blue" / "כחול" to specific fine-grained shade if hinted
    full_color_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {' '.join(res.get('tags') or [])}".lower()
    is_he = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in full_color_text)

    # Refine string color if present
    c_str = str(res.get("color") or "").strip().lower()
    if c_str in {"blue", "כחול"}:
        if any(w in full_color_text for w in ("light blue", "sky blue", "baby blue", "cyan", "turquoise", "תכלת", "כחול בהיר", "שמיים")):
            res["color"] = "תכלת" if is_he else "Light Blue"
    elif c_str in {"green", "ירוק"}:
        if any(w in full_color_text for w in ("olive", "זית")):
            res["color"] = "ירוק זית" if is_he else "Olive Green"
        elif any(w in full_color_text for w in ("mint", "sage", "מנטה")):
            res["color"] = "מנטה" if is_he else "Mint Green"

    colors = res.get("colors")
    if isinstance(colors, list) and colors:
        for c in colors:
            if isinstance(c, dict):
                c_name = str(c.get("name", "")).strip().lower()
                if c_name in {"blue", "כחול"}:
                    if any(w in full_color_text for w in ("light blue", "sky blue", "baby blue", "cyan", "turquoise", "תכלת", "כחול בהיר", "שמיים")):
                        c["name"] = "תכלת" if is_he else "Light Blue"
                        c["hex"] = "#7dd3fc"
                elif c_name in {"green", "ירוק"}:
                    if any(w in full_color_text for w in ("olive", "זית")):
                        c["name"] = "ירוק זית" if is_he else "Olive Green"
                        c["hex"] = "#808000"
                    elif any(w in full_color_text for w in ("mint", "sage", "מנטה")):
                        c["name"] = "מנטה" if is_he else "Mint Green"
                        c["hex"] = "#6ee7b7"

    # Guarantee valid percentages summing strictly to 100%
    raw_colors = res.get("colors") or res.get("color")
    if not raw_colors:
        _COLOR_KEYWORDS = [
            ("light blue", "Light Blue", "תכלת"),
            ("sky blue", "Light Blue", "תכלת"),
            ("navy", "Navy", "כחול כהה"),
            ("blue", "Blue", "כחול"),
            ("olive", "Olive Green", "ירוק זית"),
            ("mint", "Mint Green", "מנטה"),
            ("green", "Green", "ירוק"),
            ("burgundy", "Burgundy", "בורדו"),
            ("red", "Red", "אדום"),
            ("yellow", "Yellow", "צהוב"),
            ("orange", "Orange", "כתום"),
            ("pink", "Pink", "ורוד"),
            ("purple", "Purple", "סגול"),
            ("brown", "Brown", "חום"),
            ("nude", "Light Beige", "בז' בהיר"),
            ("ניוד", "Light Beige", "בז' בהיר"),
            ("beige", "Beige", "בז'"),
            ("tan", "Tan", "בז'"),
            ("cream", "Cream", "קרם"),
            ("khaki", "Khaki", "חאקי"),
            ("white", "White", "לבן"),
            ("black", "Black", "שחור"),
            ("grey", "Gray", "אפור"),
            ("gray", "Gray", "אפור"),
        ]
        found_c = None
        for kw, en_col, he_col in _COLOR_KEYWORDS:
            if kw in full_color_text or (is_he and he_col in full_color_text):
                found_c = he_col if is_he else en_col
                break
        if not found_c:
            if any(w in full_color_text for w in ("jean", "denim")):
                found_c = "כחול" if is_he else "Blue"
            elif any(w in full_color_text for w in ("sneaker", "athletic shoe", "running shoe")):
                found_c = "לבן" if is_he else "White"
            else:
                found_c = "אפור" if is_he else "Gray"
        raw_colors = [{"name": found_c, "pct": 100}]

    if raw_colors:
        res["colors"] = normalize_weighted_tags(raw_colors, is_color=True, language=language)
        if res["colors"] and not res.get("color"):
            res["color"] = res["colors"][0].get("name")
    if res.get("color"):
        res["color"] = _clean_color_name(str(res["color"]), language=language)

    # Unique name guarantee: ensure name is not generic ("בגד", "בגד ירוק", "Garment") and respects grammar & localization
    if not res.get("name") and res.get("title"):
        res["name"] = res["title"]
    name_str = (res.get("name") or res.get("title") or "").strip()
    sub_str = (res.get("sub_category") or "").strip()
    caption_str = (res.get("caption") or "").strip()
    has_hebrew_chars = any("\u0590" <= ch <= "\u05ea" for ch in name_str)
    has_latin_chars = any("a" <= ch.lower() <= "z" for ch in name_str)

    _generic_cat_words_he = {"בגד", "מכנסיים", "חולצה", "חולצת", "נעליים", "נעלי", "מעיל", "ז'קט", "שמלה", "חצאית", "סוודר", "תיק", "פריט"}
    _generic_cat_words_en = {"garment", "clothing", "item", "piece", "pants", "shirt", "shoes", "shoe", "coat", "jacket", "dress", "skirt", "sweater", "bag"}
    _color_words_all = {
        "black", "white", "grey", "gray", "blue", "green", "red", "yellow", "brown", "beige", "navy", "pink", "orange", "purple", "olive",
        "שחור", "לבן", "אפור", "כחול", "ירוק", "אדום", "צהוב", "חום", "בז'", "ורוד", "כתום", "סגול", "זית",
        "שחורה", "לבנה", "אפורה", "כחולה", "ירוקה", "אדומה", "צהובה", "חומה", "ורודה", "כתומה", "סגולה",
        "שחורים", "לבנים", "אפורים", "כחולים", "ירוקים", "אדומים", "צהובים", "חומים", "ורודים", "כתומים", "סגולים",
        "שחורות", "לבנות", "אפורות", "כחולות", "ירוקות", "אדומות", "צהובות", "חומות", "ורודות", "כתומות", "סגולות",
    }
    itype_str = (res.get("item_type") or "").strip()
    name_words = name_str.lower().split()
    is_bare_cat_color = (
        len(name_words) == 2
        and (
            (name_words[0] in _generic_cat_words_he and name_words[1] in _color_words_all)
            or (name_words[0] in _color_words_all and name_words[1] in _generic_cat_words_en)
            or (name_words[0] in _generic_cat_words_en and name_words[1] in _color_words_all)
        )
    )

    is_generic_name = (
        not name_str
        or name_str.lower() in (
            "בגד", "בגד ירוק", "בגד חום", "בגד שחור", "בגד לבן", "בגד כחול", "בגד אפור",
            "בגד צהוב", "בגד אדום", "בגד ורוד", "בגד כתום", "בגד סגול",
            "garment", "green garment", "brown garment", "black garment", "white garment",
            "blue garment", "gray garment", "grey garment", "clothing", "item", "solid shoes",
            "נעלי עקב", "נעליים", "מגפיים", "חולצה", "מכנסיים", "שמלה"
        )
        or name_str.startswith("בגד ")
        or name_str.lower().startswith("garment ")
        or name_str.lower() == sub_str.lower()
        or (len(name_words) < 2 and not any("\u4e00" <= ch <= "\u9fff" or "\u3040" <= ch <= "\u30ff" or "\u0900" <= ch <= "\u097f" for ch in name_str))
        or is_bare_cat_color
        or (is_he and (not has_hebrew_chars or (has_latin_chars and has_hebrew_chars)))
        or (any(w in f"{itype_str} {sub_str}".lower() for w in ("boot", "מגפ")) and any(w in name_str for w in ("נעלי עקב", "נעליים")))
        or res.pop("_spanish_bleed_detected", False)
    )

    if is_generic_name:
        color_name = ""
        colors = res.get("colors")
        if isinstance(colors, list) and colors and isinstance(colors[0], dict):
            color_name = colors[0].get("name", "")
        elif res.get("color"):
            color_name = str(res.get("color"))
        mat_name = ""
        mats = res.get("fabric_materials")
        if isinstance(mats, list) and mats and isinstance(mats[0], dict):
            m_val = mats[0].get("name", "")
            if m_val.lower() not in {"unknown", "n/a", "other", "none"}:
                mat_name = m_val
        itype = res.get("item_type") or sub_str or ""
        cat_lower = str(res.get("category") or "").strip().lower()

        if is_he:
            # Hebrew grammar: Noun first, followed by adjective (color/material) with proper gender agreement
            he_item_dict = {
                # Footwear cuts
                "oxford shoes": "נעלי אוקספורד",
                "oxford shoe": "נעלי אוקספורד",
                "oxfords": "נעלי אוקספורד",
                "oxford": "נעלי אוקספורד",
                "derby shoes": "נעלי דרבי",
                "derby shoe": "נעלי דרבי",
                "derbies": "נעלי דרבי",
                "derby": "נעלי דרבי",
                "monk strap shoes": "נעלי מאנק סטרפ",
                "monk strap": "נעלי מאנק סטרפ",
                "double monk strap shoes": "נעלי דאבל מאנק סטרפ",
                "double monk strap": "נעלי דאבל מאנק סטרפ",
                "brogues": "נעלי ברוג",
                "brogue shoes": "נעלי ברוג",
                "loafers": "לופרים",
                "loafer": "נעלי לופר",
                "round-toe loafers": "נעלי לופר",
                "moccasins": "מוקסינים",
                "moccasin": "מוקסין",
                "dress shoes": "נעליים אלגנטיות",
                "solid shoes": "נעליים אלגנטיות",
                "shoes": "נעליים",
                "casual shoes": "נעלי קז'ואל",
                "sneakers": "סניקרס",
                "running shoes": "נעלי ריצה",
                "low-top sneakers": "סניקרס נמוכות",
                "high-top sneakers": "סניקרס גבוהות",
                "sandals": "סנדלים",
                "platform sandals": "סנדלי פלטפורמה",
                "strappy sandals": "סנדלי רצועות",
                "boots": "מגפיים",
                "ankle boots": "מגפונים",
                "ankle_boots": "מגפונים",
                "combat boots": "מגפיים",
                "combat_boots": "מגפיים",
                "chelsea boots": "מגפוני צ'לסי",
                "flats": "נעליים שטוחות",
                "heels": "נעלי עקב",
                "pumps": "נעלי עקב",
                "clogs": "קבקבים",
                "slides": "כפכפים",
                "slippers": "נעלי בית",
                # Tops
                "printed skirt": "חצאית מודפסת",
                "skirt": "חצאית",
                "mini skirt": "חצאית מיני",
                "midi skirt": "חצאית מידי",
                "maxi skirt": "חצאית מקסי",
                "pleated skirt": "חצאית פליסה",
                "crew-neck t-shirt": "חולצת טי עגולה",
                "crew_neck_t_shirt": "חולצת טי עגולה",
                "short-sleeve t-shirt": "חולצת טי",
                "short_sleeve_t_shirt": "חולצת טי",
                "t-shirt": "חולצת טי",
                "v-neck t-shirt": "חולצת וי",
                "polo shirt": "חולצת פולו",
                "polo": "חולצת פולו",
                "capes & ponchos": "שכמיות ופונצ'ו",
                "cape": "שכמייה",
                "poncho": "פונצ'ו",
                "knit poncho": "פונצ'ו סרוג",
                "fringe poncho": "פונצ'ו עם פרנזים",
                "knit fringe poncho": "פונצ'ו סרוג עם פרנזים",
                "shawl": "של",
                "tank top": "גופייה",
                "blouse": "בלוזה",
                "shirt": "חולצה",
                "button-down shirt": "חולצה מכופתרת",
                "dress shirt": "חולצה מכופתרת",
                "crew-neck sweater": "סוודר צווארון עגול",
                "crew neck sweater": "סוודר צווארון עגול",
                "sweater": "סוודר",
                "pullover": "סוודר",
                "cardigan": "קרדיגן",
                "hoodie": "קפוצ'ון",
                # Bottoms
                "cargo": "מכנסי דגמ\"ח",
                "cargos": "מכנסי דגמ\"ח",
                "cargo pants": "מכנסי דגמ\"ח",
                "cargo_pants": "מכנסי דגמ\"ח",
                "sweatpants": "מכנסי טרנינג",
                "joggers": "מכנסי ג'וגר",
                "pants": "מכנסיים",
                "trousers": "מכנסיים",
                "chinos": "מכנסי צ'ינו",
                "chino": "מכנסי צ'ינו",
                "shorts": "מכנסיים קצרים",
                "bermuda shorts": "ברמודה",
                "jeans": "ג'ינס",
                "straight jeans": "ג'ינס גזרה ישרה",
                "skinny jeans": "ג'ינס סקיני",
                # Outerwear & Dresses
                "jacket": "ז'קט",
                "blazer": "בלייזר",
                "sherwani": "שרוואני",
                "achkan": "אצ'קאן",
                "bandhgala": "בנדגאלה",
                "nehru jacket": "ז'קט נהרו",
                "kurta": "קורטה",
                "thobe": "ת'וב",
                "abaya": "עבאיה",
                "kaftan": "כפתן",
                "coat": "מעיל",
                "trench coat": "מעיל טרנץ'",
                "dress": "שמלה",
                # Bags & Accessories
                "bag": "תיק",
                "bags": "תיקים",
                "handbag": "תיק יד",
                "crossbody bag": "תיק צד",
                "crossbody_bag": "תיק צד",
                "tote bag": "תיק טוט",
                "tote_bag": "תיק טוט",
                "clutch": "תיק קלאץ'",
                "belt": "חגורה",
                "sunglasses": "משקפי שמש",
                "hat": "כובע",
                "scarf": "צעיף",
                "cargo shorts": 'מכנסי דגמ"ח קצרים',
                "cargo_shorts": 'מכנסי דגמ"ח קצרים',
                "heeled boots": "מגפי עקב",
                "heeled ankle boots": "מגפוני עקב",
                "high heel boots": "מגפי עקב",
                "high heel ankle boots": "מגפוני עקב",
                "platform boots": "מגפי פלטפורמה",
                "platform ankle boots": "מגפוני פלטפורמה",
                "midi dress": "שמלת מידי",
                "maxi dress": "שמלת מקסי",
                "mini dress": "שמלת מיני",
                "peplum dress": "שמלת פפלום",
                "wrap dress": "שמלת מעטפת",
                "shirt dress": "שמלת חולצה",
                "slip dress": "שמלת סליפ",
                "skirt suit": "חליפת חצאית",
                "high heel pump": "נעלי עקב",
                "high heel pumps": "נעלי עקב",
                "high heels": "נעלי עקב",
                "pumps": "נעלי עקב",
                "long sleeve sv": "סוודר שרוול ארוך",
                "long sleeve sweater": "סוודר שרוול ארוך",
                "knit sweater": "סוודר סריג",
                "knitwear": "סריג",
                "casual jacket": "ז'קט קז'ואל",
                "hooded jacket": "ז'קט עם קפוצ'ון",
            }
            he_color_dict = {
                "white": "לבן", "grey": "אפור", "gray": "אפור", "black": "שחור",
                "blue": "כחול", "green": "ירוק", "yellow": "צהוב", "red": "אדום",
                "brown": "חום", "beige": "בז'", "navy": "כחול נייבי", "pink": "ורוד",
                "orange": "כתום", "purple": "סגול", "olive": "זית",
            }
            noun_he = None
            combined_txt = f"{itype} {sub_str} {caption_str}".lower()
            
            # 1. High-priority specific cuts from caption or itype
            # Footwear: Boots & Ankle boots (with or without heels) must take precedence over generic נעלי עקב
            is_ankle_boot = any(w in combined_txt for w in ("ankle boot", "ankle_boot", "מגפונ", "bootie", "chelsea"))
            is_boot = is_ankle_boot or any(w in combined_txt for w in ("boot", "מגפ"))
            has_heel = any(w in combined_txt for w in ("high heel", "heel", "pump", "עקב", "stiletto", "block heel"))

            if ("cargo" in combined_txt or "דגמח" in caption_str or 'דגמ"ח' in caption_str) and ("short" in combined_txt or "קצר" in combined_txt or "שורט" in combined_txt):
                noun_he = 'מכנסי דגמ"ח קצרים'
            elif "דגמח" in caption_str or 'דגמ"ח' in caption_str or "cargo" in combined_txt:
                noun_he = 'מכנסי דגמ"ח'
            elif is_ankle_boot and has_heel:
                noun_he = "מגפוני עקב"
            elif is_boot and has_heel:
                noun_he = "מגפי עקב"
            elif is_ankle_boot:
                noun_he = "מגפונים"
            elif is_boot:
                noun_he = "מגפיים"
            elif has_heel:
                noun_he = "נעלי עקב"
            elif any(w in combined_txt for w in ("long sleeve sv", "long sleeve sweater", "knit sweater", "סוודר סריג")):
                noun_he = "סוודר סריג"
            elif "אוקספורד" in caption_str or "oxford" in combined_txt:
                noun_he = "נעלי אוקספורד"
            elif "דרבי" in caption_str or "derby" in combined_txt:
                noun_he = "נעלי דרבי"
            elif "מאנק" in caption_str or "monk" in combined_txt:
                noun_he = "נעלי מאנק סטרפ"
            elif "ברוג" in caption_str or "brogue" in combined_txt:
                noun_he = "נעלי ברוג"
            elif "מוקסין" in caption_str:
                noun_he = "מוקסינים"
            elif "לופר" in caption_str or "loafer" in combined_txt:
                noun_he = "נעלי לופר"
            elif "סנדל" in caption_str or "sandal" in combined_txt:
                noun_he = "סנדלים"
            elif "סניקר" in caption_str or "sneaker" in combined_txt:
                noun_he = "סניקרס"
            elif any(w in combined_txt for w in ("peplum dress", "שמלת פפלום")):
                noun_he = "שמלת פפלום"
            elif any(w in combined_txt for w in ("midi dress", "שמלת מידי")):
                noun_he = "שמלת מידי"
            elif any(w in combined_txt for w in ("maxi dress", "שמלת מקסי")):
                noun_he = "שמלת מקסי"
            elif any(w in combined_txt for w in ("mini dress", "שמלת מיני")):
                noun_he = "שמלת מיני"
            elif any(w in combined_txt for w in ("wrap dress", "שמלת מעטפת")):
                noun_he = "שמלת מעטפת"
            elif any(w in combined_txt for w in ("skirt suit", "חליפת חצאית")):
                noun_he = "חליפת חצאית"
            elif "שמל" in caption_str or "dress" in combined_txt:
                noun_he = "שמלה"
            elif "פולו" in caption_str or "polo" in combined_txt:
                noun_he = "חולצת פולו"
            elif "מכופתרת" in caption_str or "button-down" in combined_txt:
                noun_he = "חולצה מכופתרת"
            elif "פליסה" in caption_str or "pleated" in combined_txt:
                noun_he = "חצאית פליסה"
            elif "צ'ינו" in caption_str or "chino" in combined_txt:
                noun_he = "מכנסי צ'ינו"
            elif "טרנץ'" in caption_str or "trench" in combined_txt:
                noun_he = "מעיל טרנץ'"
            elif any(w in caption_str or w in combined_txt for w in ("שרוואני", "sherwani")):
                noun_he = "שרוואני"
            elif any(w in caption_str or w in combined_txt for w in ("אצ'קאן", "achkan")):
                noun_he = "אצ'קאן"
            elif any(w in caption_str or w in combined_txt for w in ("בנדגאלה", "bandhgala")):
                noun_he = "בנדגאלה"
            elif any(w in caption_str or w in combined_txt for w in ("קורטה", "kurta")):
                noun_he = "קורטה"
            elif "בלייזר" in caption_str or "blazer" in combined_txt:
                noun_he = "בלייזר"
            elif "קרדיגן" in caption_str or "cardigan" in combined_txt:
                noun_he = "קרדיגן"
            elif "משקפי שמש" in caption_str or "sunglass" in combined_txt:
                noun_he = "משקפי שמש"
            elif "תיק" in caption_str or "bag" in combined_txt:
                noun_he = "תיק"

            if not noun_he:
                noun_he = he_item_dict.get(itype.lower()) or he_item_dict.get(sub_str.lower())

            if not noun_he:
                # If itype already contains Hebrew letters, strip any English words
                he_words = [w for w in itype.split() if any("\u0590" <= ch <= "\u05ea" for ch in w)]
                if he_words and "בגד" not in he_words:
                    noun_he = " ".join(he_words)

            # Strict category fallbacks — NEVER generic "בגד"
            if not noun_he or noun_he == "בגד":
                if cat_lower == "footwear" or "shoe" in sub_str.lower() or "נעלי" in sub_str:
                    noun_he = "נעליים"
                elif cat_lower == "bottom" or "pant" in sub_str.lower() or "מכנסי" in sub_str:
                    noun_he = "מכנסיים"
                elif cat_lower == "top" or "shirt" in sub_str.lower() or "חולצ" in sub_str:
                    noun_he = "חולצה"
                elif cat_lower == "outerwear" or "coat" in sub_str.lower() or "מעיל" in sub_str:
                    noun_he = "מעיל"
                elif "bag" in sub_str.lower() or "תיק" in sub_str:
                    noun_he = "תיק"
                elif cat_lower == "accessories" or "חגור" in sub_str:
                    noun_he = "חגורה" if "חגור" in sub_str or "belt" in sub_str.lower() else "משקפי שמש"
                elif cat_lower == "full body" or "שמל" in sub_str:
                    noun_he = "שמלה"
                else:
                    noun_he = "פריט לבוש"

            # Enrich with camouflage pattern if detected
            is_camo = (
                res.get("pattern") == "camouflage"
                or any(w in combined_txt for w in ("camo", "camouflage", "הסוואה", "צבאי", "קמופלאז", "קמופלאז'"))
            )
            if is_camo and "הסוואה" not in noun_he:
                if noun_he in ("מכנסי דגמ\"ח", "דגמ\"ח"):
                    noun_he = "מכנסי דגמ\"ח הסוואה"
                elif noun_he == "מכנסיים":
                    noun_he = "מכנסי הסוואה"
                elif noun_he in ("חולצה", "חולצת טי"):
                    noun_he = "חולצת הסוואה"
                elif noun_he in ("מעיל", "ז'קט", "קפוצ'ון"):
                    noun_he = f"{noun_he} הסוואה"

            col_he = he_color_dict.get(color_name.lower(), color_name)
            if col_he:
                _inflections = {
                    "ירוק": ("ירוקה", "ירוקות", "ירוקים"),
                    "לבן": ("לבנה", "לבנות", "לבנים"),
                    "שחור": ("שחורה", "שחורות", "שחורים"),
                    "אפור": ("אפורה", "אפורות", "אפורים"),
                    "צהוב": ("צהובה", "צהובות", "צהובים"),
                    "אדום": ("אדומה", "אדומות", "אדומים"),
                    "חום": ("חומה", "חומות", "חומים"),
                    "כחול": ("כחולה", "כחולות", "כחולים"),
                    "ורוד": ("ורודה", "ורודות", "ורודים"),
                    "כתום": ("כתומה", "כתומות", "כתומים"),
                    "סגול": ("סגולה", "סגולות", "סגולים"),
                }
                # Masculine plural (ends in ים, or specific footwear/bottoms, or construct state מכנסי... / מגפוני... / מגפי...)
                is_masc_plur = noun_he.endswith("ים") or noun_he.startswith(("מכנסי ", "מגפוני ", "מגפי ")) or noun_he in ("מכנסיים", "מוקסינים", "לופרים", "מגפיים", "מגפונים", "כפכפים", "קבקבים", "משקפי שמש", "סנדלים")
                # Feminine plural / dual (ends in ות, or נעליים)
                is_fem_plur = noun_he.endswith("ות") or noun_he in ("נעליים", "נעלי אוקספורד", "נעלי דרבי", "נעלי לופר", "נעלי מאנק סטרפ", "נעלי ברוג", "נעלי קז'ואל", "נעלי עקב", "נעליים שטוחות", "נעליים אלגנטיות", "סניקרס")
                # Feminine singular (ends in ה or ת, or construct state שמלת... / חליפת... / חולצת..., but not dual/plural like נעליים / מגפיים, and not masculine plural like מכנסי...)
                is_fem_sing = not is_masc_plur and not is_fem_plur and (
                    noun_he.endswith(("ה", "ת")) or noun_he.startswith(("שמלת ", "חליפת ", "חולצת "))
                ) and not noun_he.endswith("ות") and noun_he not in ("נעליים", "מגפיים", "סנדלים")

                if col_he in _inflections:
                    fem_s, fem_p, masc_p = _inflections[col_he]
                    if is_masc_plur:
                        col_he = masc_p
                    elif is_fem_plur:
                        col_he = fem_p
                    elif is_fem_sing:
                        col_he = fem_s

            parts = [p for p in [noun_he, col_he] if p]
            # Attribute extract: if leather mentioned and not yet in parts
            if ("עור" in f"{mat_name} {caption_str}".lower() or "leather" in f"{mat_name} {caption_str}".lower()) and "מעור" not in parts and noun_he in ("נעלי אוקספורד", "נעלי דרבי", "נעלי לופר", "נעלי עקב", "נעליים", "תיק", "ז'קט", "מגפיים", "מגפונים", "מגפוני עקב", "מגפי עקב"):
                parts.append("מעור")
            res["name"] = " ".join(parts)
            res["title"] = res["name"]
            if noun_he:
                res["item_type"] = noun_he
        else:
            # English naming: Color + Pattern + Attribute/Cut + Item Noun (e.g. "Green Round-Toe Loafers", "Brown Camouflage Cargo Pants", "Brown Leather Oxford Shoes")
            attr_cut = ""
            comb_lower = f"{itype} {name_str} {res.get('title') or ''} {caption_str}".lower()
            if "round-toe" in comb_lower or "round toe" in comb_lower:
                attr_cut = "Round-Toe"
            elif "pointed-toe" in comb_lower or "pointed toe" in comb_lower:
                attr_cut = "Pointed-Toe"
            elif "pleated" in comb_lower:
                attr_cut = "Pleated"
            elif mat_name and (
                mat_name.lower() in ("suede", "leather")
                or (cat_lower != "footwear" and mat_name.lower() in ("linen", "silk", "wool", "denim", "cotton", "cashmere"))
            ):
                attr_cut = mat_name.title()
            if ("ankle strap" in comb_lower or "ankle-strap" in comb_lower or "tira al tobillo" in comb_lower or "tiras finas" in comb_lower) and "strap" not in attr_cut.lower():
                attr_cut = f"{attr_cut} Ankle Strap".strip() if attr_cut else "Ankle Strap"
            
            noun_en = itype
            if any(w in comb_lower for w in (
                "capri", "capris", "3/4 length", "3/4 pant", "pedal pusher", "pantacourt",
                "caprihose", "pinocchietto", "капри", "бриджи", "七分裤", "カプリ", "कैपरी", "קפרי", "שלושת רבעי", "كابري"
            )):
                noun_en = "Cargo Capris" if ("cargo" in comb_lower or "דגמח" in comb_lower) else "Capris"
            elif "cargo" in comb_lower or "דגמח" in comb_lower:
                noun_en = "Cargo Pants"
            elif "oxford" in comb_lower:
                noun_en = "Oxford Shoes"
            elif "derby" in comb_lower:
                noun_en = "Derby Shoes"
            elif "monk" in comb_lower:
                noun_en = "Monk Strap Shoes"
            elif "loafer" in comb_lower:
                noun_en = "Loafers"
            elif "chino" in comb_lower:
                noun_en = "Chinos"
            elif not noun_en or noun_en.lower() in ("garment", "clothing", "item", "solid shoes"):
                noun_en = sub_str if sub_str and sub_str.lower() != "footwear" else "Shoes"

            is_camo = (
                res.get("pattern") == "camouflage"
                or any(w in comb_lower for w in ("camo", "camouflage"))
            )
            attr_pat = "Camouflage" if is_camo and "camouflage" not in noun_en.lower() and "camo" not in noun_en.lower() else ""

            parts = [p for p in [color_name.title() if color_name else "", attr_pat, attr_cut, noun_en] if p]
            if len(parts) >= 2:
                res["name"] = " ".join(parts).title()
            else:
                res["name"] = f"{color_name.title()} {noun_en}".strip().title()
            res["title"] = res["name"]

    # Materials normalization & domain sanity check (Footwear!=Cotton, Bag!=generic Poly, Sweaters=knit yarn)
    mats = res.get("fabric_materials")
    if not mats or (isinstance(mats, list) and all(str(m.get("name", "")).lower() in {"unknown", "n/a", "other", "none", ""} for m in mats if isinstance(m, dict))):
        mats = []
    res["fabric_materials"] = sanitize_fabric_materials(
        mats,
        category=res.get("category"),
        sub_category=res.get("sub_category"),
        item_type=res.get("item_type"),
        full_text=f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')}",
    )

    # Sweaters, Knitwear, Pullovers, Cardigans, Hoodies, Sweatshirts, Jackets, and Coats belong to category 'Outerwear'
    _outer_layer_txt = f"{sub_lower} {itype_lower} {res.get('name', '')} {res.get('title', '')}".lower()
    if cat_lower == "top" and any(
        w in _outer_layer_txt
        for w in (
            "sweater", "knitwear", "pullover", "jumper", "cardigan", "hoodie", "sweatshirt",
            "jacket", "coat", "overcoat", "parka", "trench", "blazer", "raincoat", "windbreaker", "windcoat",
            "סוודר", "סריג", "סריגים", "קרדיגן", "קפוצ'ון", "קפוצון", "סווטשירט", "מעיל", "ז'קט", "ג'קט", "בלייזר",
            "كنزة", "سترة", "معطف", "جاكيت", "هودي",
            "suéter", "chaqueta", "abrigo", "sudadera",
            "pull", "gilet", "veste", "manteau", "sweat à capuche",
            "pullover", "strickjacke", "jacke", "mantel", "kapuzenpullover",
            "maglione", "giacca", "cappotto", "felpa",
            "casaco", "jaqueta", "moletom",
            "trui", "vest", "jas",
            "свитер", "кардиган", "худи", "толстовка", "куртка", "пальто",
            "毛衣", "针织衫", "开衫", "连帽衫", "卫衣", "夹克", "大衣", "外套",
            "セーター", "カーディガン", "パーカー", "スウェット", "ジャケット", "コート",
            "स्वेटर", "कार्डिगन", "हुडी", "जैकेट", "कोट",
        )
    ) and not any(w in _outer_layer_txt for w in ("kurta", "kurti", "tunic", "קורטה", "טוניקה", "t-shirt", "חולצת טי", "polo", "פולו")):
        res["category"] = "Outerwear"
        cat_lower = "outerwear"

    # Coat vs Dress auto-correction: Only convert Full Body to Outerwear if item_type/title is explicitly a heavy coat (and NOT a dress, skirt, gown, peplum, or suit)
    outerwear_coat_types = ("trench coat", "overcoat", "winter coat", "parka", "duster coat", "raincoat", "puffer coat", "מעיל טרנץ'", "מעיל חורף", "מעיל פוך")
    itype_l = str(res.get("item_type") or "").strip().lower()
    title_l = str(res.get("title") or "").strip().lower()
    sub_l = str(res.get("sub_category") or "").strip().lower()
    name_l = str(res.get("name") or "").strip().lower()
    is_explicit_dress = any(w in f"{itype_l} {title_l} {sub_l} {name_l}" for w in ("dress", "skirt", "gown", "peplum", "two-piece", "two piece", "suit", "שמלה", "חצאית", "חליפה"))
    if not is_explicit_dress and (cat_lower in {"full body", "dress"} or sub_l in {"dress", "dresses"}):
        if any(c in itype_l or c in title_l for c in outerwear_coat_types):
            res["category"] = "Outerwear"
            cat_lower = "outerwear"
            res["sub_category"] = "Coats"
            sub_lower = "coats"

    # Peplum & Skirt Suit auto-correction: Peplum dresses/waists and matching skirt suits are Full Body, NEVER Outerwear/Coats
    comb_peplum = f"{name_l} {title_l} {itype_l} {sub_l} {str(res.get('caption') or '').lower()}"
    if any(w in comb_peplum for w in ("peplum", "פפלום", "skirt suit", "pencil skirt suit", "two-piece skirt", "two piece skirt", "חליפת חצאית")):
        if cat_lower == "outerwear" or sub_l in ("coats", "coat", "jackets", "jacket", "מעילים", "מעיל", "ז'קטים", "ז'קט"):
            res["category"] = "Full Body"
            cat_lower = "full body"
            res["sub_category"] = "שמלות" if is_he else "Dresses"
            sub_lower = "dresses"
            is_pep = "peplum" in comb_peplum or "פפלום" in comb_peplum
            res["item_type"] = ("שמלת פפלום" if is_pep else "חליפת חצאית") if is_he else ("Peplum Dress" if is_pep else "Skirt Suit")
            import re as _re
            if is_he:
                if any(w in res.get("name", "") for w in ("מעיל", "ז'קט")):
                    res["name"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", res["name"]).strip()
                if any(w in res.get("title", "") for w in ("מעיל", "ז'קט")):
                    res["title"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", res["title"]).strip()
                if any(w in res.get("caption", "") for w in ("מעיל", "ז'קט")):
                    res["caption"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", res["caption"]).strip()
            else:
                if any(w in res.get("name", "").lower() for w in ("coat", "jacket")):
                    res["name"] = _re.sub(r"(?i)\b(coat|jacket)\b", "Peplum Dress" if is_pep else "Skirt Suit", res["name"]).strip()
                if any(w in res.get("title", "").lower() for w in ("coat", "jacket")):
                    res["title"] = _re.sub(r"(?i)\b(coat|jacket)\b", "Peplum Dress" if is_pep else "Skirt Suit", res["title"]).strip()
                if any(w in res.get("caption", "").lower() for w in ("coat", "jacket")):
                    res["caption"] = _re.sub(r"(?i)\b(coat|jacket)\b", "peplum dress" if is_pep else "skirt suit", res["caption"]).strip()

    # Caption guarantee: ensure caption is never empty or blank
    cap = (res.get("caption") or "").strip()
    if not cap:
        lang_code = "en"
        if language:
            l_norm = language.strip().lower().replace("_", "-").split("-")[0]
            if l_norm in _CAPTION_TEMPLATES:
                lang_code = l_norm
            elif l_norm in ("iw", "he"):
                lang_code = "he"
        elif is_he:
            lang_code = "he"

        tpls = _CAPTION_TEMPLATES.get(lang_code, _CAPTION_TEMPLATES["en"])
        default_name = tpls["fallback_name"]
        name_val = res.get("name") or res.get("title") or default_name
        itype = (res.get("item_type") or res.get("sub_category") or default_name).lower()

        if "coat" in itype or cat_lower == "outerwear" or any(w in itype for w in ("מעיל", "ז'קט", "معطف", "mantel", "abrigo", "manteau", "cappotto", "пальто", "大衣")):
            res["caption"] = tpls["coat"].format(name=name_val)
        elif cat_lower == "footwear" or "boot" in itype or any(w in itype for w in ("shoe", "נעלי", "כפכפ", "סנדל", "מגפ", "حذاء", "schuh", "zapato", "chaussure", "scarpa", "обувь", "鞋")):
            res["caption"] = tpls["footwear"].format(name=name_val)
        elif "bag" in itype or "belt" in itype or cat_lower == "accessories" or any(w in itype for w in ("תיק", "חגור", "כובע", "حقيبة", "tasche", "bolso", "sac", "borsa", "сумка", "包")):
            res["caption"] = tpls["accessories"].format(name=name_val)
        else:
            res["caption"] = tpls["default"].format(name=name_val)
    res["caption"] = _clean_truncated_caption(res.get("caption"))

    # Rich descriptive caption synthesis for Hebrew
    if is_he:
        curr_cap = (res.get("caption") or "").strip()
        has_he_cap = any("\u0590" <= ch <= "\u05ea" for ch in curr_cap)
        has_latin_cap = any(ch.isalpha() and ord(ch) < 128 for ch in curr_cap)
        is_generic_fallback = curr_cap in (
            "פריט אופנה איכותי ונוח להשלמת המראה.",
            "פריט ורסטילי ונוח בעיצוב מוקפד ונקי.",
            "פריט בעל עיצוב אופנתי ונוח לשימוש יומיומי.",
            "פריט המוסיף טאץ' מיוחד וסטייל לכל הופעה.",
            "פריט מחויט ומעוצב בגזרה מחמיאה וקלאסית."
        ) or curr_cap.startswith("פריט ")

        if not curr_cap or (has_latin_cap and not has_he_cap) or is_generic_fallback:
            title_val = res.get("title") or res.get("name") or "פריט אופנה"
            cues = []
            comb_desc = f"{curr_cap} {' '.join(str(t) for t in res.get('tags') or [])}".lower()
            if any(w in comb_desc for w in ("hood", "hooded", "קפוצ'ון")) and "קפוצ'ון" not in title_val:
                cues.append("עם קפוצ'ון")
            if any(w in comb_desc for w in ("zipper", "zip-up", "full zip", "רוכסן")) and "רוכסן" not in title_val:
                cues.append("ורוכסן קדמי" if cues else "עם רוכסן קדמי")
            if any(w in comb_desc for w in ("cargo", "multi-pocket", "pockets", "utility", 'דגמ"ח', "כיסים")) and not any(k in title_val for k in ('דגמ"ח', "כיסים")):
                cues.append("וכיסים שימושיים" if cues else "עם כיסים שימושיים")
            if any(w in comb_desc for w in ("camo", "camouflage", "הסוואה")) and "הסוואה" not in title_val:
                cues.append("בהדפס הסוואה")
            if any(w in comb_desc for w in ("knit", "knitwear", "סרוג", "סריג")) and "סריג" not in title_val:
                cues.append("במרקם סרוג נעים")
            if any(w in comb_desc for w in ("heel", "high heel", "pump", "stiletto", "עקב")) and "עקב" not in title_val:
                cues.append("עם עקב אלגנטי ומחמיא")

            cue_suffix = f" {' '.join(cues)}" if cues else ""
            if cat_lower == "outerwear" or any(w in title_val for w in ("מעיל", "ז'קט", "קפוצ'ון")):
                res["caption"] = f"{title_val}{cue_suffix} מושלם לעונות הקרירות ולהשלמת המראה."
            elif cat_lower == "footwear" or any(w in title_val for w in ("נעלי", "מוקסין", "סנדל", "מגפ", "סניקרס")):
                res["caption"] = f"{title_val}{cue_suffix} המשלב נוחות וסטייל לכל הופעה."
            elif any(w in title_val for w in ("מכנסי", 'דגמ"ח', "חצאית", "ג'ינס")):
                res["caption"] = f"{title_val}{cue_suffix} בעיצוב יומיומי מחמיא ונוח."
            else:
                res["caption"] = f"{title_val}{cue_suffix} בעיצוב איכותי להשלמת המראה."

    # Descriptive caption synthesis for English if foreign text leaked into caption
    if (language or "en").lower().strip() in ("en", "eng"):
        curr_cap = (res.get("caption") or "").strip()
        has_spanish_cap = bool(re.search(r"\b(zapatos?|tacón|tacon|de tacón|en ante|con tira|al tobillo|tiras finas|vestido|camisa|pantalón|pantalones|falda|chaqueta|abrigo|sandalias?|botas?|elegantes?|para mujer|para hombre)\b", curr_cap, re.IGNORECASE))
        if has_spanish_cap:
            title_val = res.get("title") or res.get("name") or "Wardrobe item"
            res["caption"] = f"Elegant {title_val.lower()} featuring a refined silhouette."

    # Pattern fallback: if model returned solid/empty/printed, check text for camouflage, embroidery, or graphics
    pat_str = (res.get("pattern") or "").strip().lower()
    full_pat_text = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {' '.join(str(t) for t in res.get('tags') or [])}".lower()
    is_camo = any(w in full_pat_text for w in _MULTILINGUAL_CAMO_KEYWORDS)

    is_headwear_or_cap = (
        cat_lower in ("accessories", "accessory")
        or sub_lower in ("headwear", "hat", "cap", "baseball cap", "beanie")
        or any(w in full_pat_text for w in _MULTILINGUAL_HEADWEAR_KEYWORDS)
    )
    has_text_or_words = any(w in full_pat_text for w in _MULTILINGUAL_TEXT_KEYWORDS) or bool(
        re.search(r"(?:word|letters?|text|כיתוב|نص|texto|texte|schriftzug|надпись|文字)\s*['\"][^'\"]+['\"]", full_pat_text)
    )
    has_patches_or_emblems = any(w in full_pat_text for w in _MULTILINGUAL_EMBLEM_KEYWORDS)
    is_explicit_embroidered = any(w in full_pat_text for w in _MULTILINGUAL_EMBROIDERED_KEYWORDS)
    is_embroidered = is_explicit_embroidered or (is_headwear_or_cap and (has_text_or_words or has_patches_or_emblems))

    norm_pat_from_alias = _PATTERN_ALIASES.get(pat_str)

    if norm_pat_from_alias == "camouflage" or is_camo:
        res["pattern"] = "camouflage"
    elif norm_pat_from_alias == "embroidered" or is_embroidered:
        res["pattern"] = "embroidered"
    elif norm_pat_from_alias in ("striped", "plaid", "floral", "geometric", "polka_dot"):
        res["pattern"] = norm_pat_from_alias
    elif not pat_str or pat_str in ("solid", "printed", "print", "none", "unknown", "other") or norm_pat_from_alias in ("solid", "printed"):
        if is_headwear_or_cap and (has_text_or_words or has_patches_or_emblems):
            res["pattern"] = "embroidered"
        elif any(w in full_pat_text for w in _MULTILINGUAL_PRINTED_KEYWORDS) or has_text_or_words:
            res["pattern"] = "printed"
        elif any(w in full_pat_text for w in _MULTILINGUAL_GEOMETRIC_KEYWORDS):
            res["pattern"] = "geometric"
        elif any(w in full_pat_text for w in _MULTILINGUAL_STRIPE_KEYWORDS):
            # Prevent footwear gloss/straps from triggering striped pattern unless zebra
            if cat_lower != "footwear" or "zebra" in full_pat_text or any(z in full_pat_text for z in ("זברה", "حمار وحشي", "cebra", "zèbre", "zebrato", "зебра", "斑马", "ゼブラ")):
                res["pattern"] = "striped"
        elif any(w in full_pat_text for w in _MULTILINGUAL_PLAID_KEYWORDS):
            res["pattern"] = "plaid"
        elif any(w in full_pat_text for w in _MULTILINGUAL_FLORAL_KEYWORDS):
            res["pattern"] = "floral"

    # Eagle vs Deer correction: American Eagle / eagle bird emblem is often mistranslated or confused with deer ("אייל")
    full_text_lower = f"{res.get('name', '')} {res.get('title', '')} {res.get('caption', '')} {res.get('brand', '')} {' '.join(res.get('tags') or [])}".lower()
    has_eagle = any(w in full_text_lower for w in ("eagle", "עיט", "נשר", "איגל", "american eagle", "aeo"))
    has_deer_he = any(w in full_text_lower for w in ("אייל", "הדפס אייל", "ציור אייל", "איור אייל"))
    if has_deer_he and (has_eagle or "eagle" in str(res.get("brand", "")).lower() or any("eagle" in str(t).lower() for t in (res.get("tags") or []))):
        import re as _re
        for field in ("name", "title", "caption"):
            if res.get(field):
                res[field] = _re.sub(r"הדפס\s+אייל", "הדפס עיט", res[field])
                res[field] = _re.sub(r"\bאייל\b", "עיט", res[field])
        if isinstance(res.get("tags"), list):
            res["tags"] = [
                _re.sub(r"\bאייל\b", "עיט", t) if isinstance(t, str) else t
                for t in res["tags"]
            ]

    # Clean, deduplicate, and ensure tags are populated with 3-6 relevant unique tags
    raw_tags = res.get("tags") if isinstance(res.get("tags"), list) else []

    # Pre-clean existing tags and filter semantic duplicates
    seen_canonical: set[str] = set()
    cleaned_tags: list[str] = []
    for t in raw_tags:
        if not t or not isinstance(t, str):
            continue
        clean_t = t.strip()
        if not clean_t:
            continue
        ck = _canonical_tag_key(clean_t)
        if ck and ck not in seen_canonical:
            seen_canonical.add(ck)
            cleaned_tags.append(clean_t)

    # If tags are missing or fewer than 3, supplement with relevant style/occasion attributes (NEVER colors)
    color_words = {
        "black", "white", "grey", "gray", "blue", "green", "red", "yellow", "brown", "beige", "navy", "pink", "orange", "purple", "olive",
        "שחור", "לבן", "אפור", "כחול", "ירוק", "אדום", "צהוב", "חום", "בז'", "ורוד", "כתום", "סגול", "זית",
        "שחורה", "לבנה", "אפורה", "כחולה", "ירוקה", "אדומה", "צהובה", "חומה", "ורודה", "כתומה", "סגולה",
    }
    # Filter any color words from existing raw tags
    cleaned_tags = [t for t in cleaned_tags if t.strip().lower() not in color_words]

    if len(cleaned_tags) < 3:
        candidates = []
        if res.get("sub_category"):
            candidates.append(str(res["sub_category"]))
        if res.get("item_type") and str(res["item_type"]).lower() != str(res.get("sub_category", "")).lower():
            candidates.append(str(res["item_type"]))
        if res.get("pattern") and str(res["pattern"]).lower() not in ("none", "other", "unknown", "solid"):
            candidates.append(str(res["pattern"]))
        if res.get("dress_code"):
            dc = str(res["dress_code"]).strip().lower()
            sub_l = str(res.get("sub_category", "")).lower()
            it_l = str(res.get("item_type", "")).lower()
            is_non_athletic = any(k in sub_l or k in it_l for k in ("skirt", "dress", "heel", "pump", "blazer", "blouse", "bag", "חצאית", "שמלה", "עקב", "בלייזר", "תיק", "clutch"))
            if not (dc in ("athletic", "sports") and is_non_athletic):
                candidates.append(str(res["dress_code"]))
        if res.get("season") and isinstance(res["season"], list):
            for s in res["season"]:
                if s and s != "all":
                    candidates.append(str(s))
                    break
        if res.get("brand"):
            candidates.append(str(res["brand"]))

        for cand in candidates:
            cand_str = cand.strip()
            if not cand_str or cand_str.lower() in color_words:
                continue
            ck = _canonical_tag_key(cand_str)
            if ck and ck not in seen_canonical and ck not in color_words:
                seen_canonical.add(ck)
                cleaned_tags.append(cand_str)
            if len(cleaned_tags) >= 5:
                break

    res["tags"] = cleaned_tags[:5]

    # Tag localization fallback for Hebrew output
    is_lang_he = (language or "").lower() in ("he", "iw") or any("\u0590" <= ch <= "\u05ea" for ch in f"{res.get('name', '')} {res.get('title', '')}")
    if is_lang_he and isinstance(res.get("tags"), list):
        he_tag_map = {
            "eagle": "עיט",
            "deer": "אייל",
            "casual": "יומיומי",
            "casual wear": "יומיומי",
            "casual-wear": "יומיומי",
            "casualwear": "יומיומי",
            "smart-casual": "אלגנטי־יומיומי",
            "formal": "רשמי",
            "business": "עסקי",
            "athletic": "ספורטיבי",
            "utility": "יוטיליטי",
            "multi-pocket": "מרובה כיסים",
            "multipocket": "מרובה כיסים",
            "multi-pockets": "מרובה כיסים",
            "cargo": 'דגמ"ח',
            "cargo shorts": 'מכנסי דגמ"ח קצרים',
            "cargo pants": 'מכנסי דגמ"ח',
            "camo": "הסוואה",
            "camouflage": "הסוואה",
            "hood": "קפוצ'ון",
            "hooded": "עם קפוצ'ון",
            "zipper": "רוכסן",
            "zip": "רוכסן",
            "knit": "סרוג",
            "knitwear": "סריג",
            "sweater": "סוודר",
            "hoodie": "קפוצ'ון",
            "jacket": "ז'קט",
            "coat": "מעיל",
            "belt": "חגורה",
            "belts": "חגורה",
            "accessory": "אקססוריז",
            "accessories": "אקססוריז",
            "shoe": "נעליים",
            "shoes": "נעליים",
            "boot": "מגפיים",
            "boots": "מגפיים",
            "sandal": "סנדלים",
            "sandals": "סנדלים",
            "sneaker": "סניקרס",
            "sneakers": "סניקרס",
            "heel": "נעלי עקב",
            "heels": "נעלי עקב",
            "high heel": "נעלי עקב",
            "high heels": "נעלי עקב",
            "pump": "נעלי עקב",
            "pumps": "נעלי עקב",
            "high heel pump": "נעלי עקב",
            "loafer": "מוקסין",
            "loafers": "מוקסינים",
            "bag": "תיק",
            "bags": "תיקים",
            "handbag": "תיק יד",
            "t-shirt": "חולצת טי",
            "t_shirt": "חולצת טי",
            "tshirt": "חולצת טי",
            "tee": "חולצת טי",
            "shirt": "חולצה",
            "jeans": "ג'ינס",
            "pants": "מכנסיים",
            "trouser": "מכנסיים",
            "trousers": "מכנסיים",
            "shorts": "מכנסיים קצרים",
            "burgundy": "בורדו",
            "red": "אדום",
            "blue": "כחול",
            "navy": "כחול כהה",
            "light blue": "תכלת",
            "black": "שחור",
            "white": "לבן",
            "grey": "אפור",
            "gray": "אפור",
            "green": "ירוק",
            "olive": "ירוק זית",
            "brown": "חום",
            "beige": "בז'",
            "yellow": "צהוב",
            "cotton": "כותנה",
            "polyester": "פוליאסטר",
            "synthetic": "סינתטי",
            "denim": "דנים",
            "wool": "צמר",
            "leather": "עור",
            "linen": "פשתן",
            "printed": "הדפס",
            "print": "הדפס",
            "graphic": "גרפי",
            "logo": "לוגו",
            "summer": "קיץ",
            "winter": "חורף",
            "spring": "אביב",
            "fall": "סתיו",
            "autumn": "סתיו",
            "vintage": "וינטג'",
            "streetwear": "אופנת רחוב",
            "traditional": "מסורתי",
            "ceremonial": "טקסי",
            "cultural": "מסורתי",
            "spring": "אביב",
        }
        category_echoes = {
            "women's footwear", "womens footwear", "men's footwear", "mens footwear",
            "footwear", "women's clothing", "womens clothing", "men's clothing", "mens clothing",
            "clothing", "apparel", "garment", "fashion", "נעלי נשים", "נעלי גברים", "הנעלה", "ביגוד"
        }
        if cat_lower != "accessories":
            category_echoes.update({
                "rings", "ring", "טבעת", "טבעות", "earrings", "earring", "עגיל", "עגילים",
                "necklaces", "necklace", "שרשרת", "שרשראות", "bracelets", "bracelet", "צמיד", "צמידים"
            })
        # Strip striped tag on footwear unless zebra
        if cat_lower == "footwear" and "zebra" not in full_pat_text and "זברה" not in full_pat_text:
            category_echoes.add("striped")
            category_echoes.add("stripe")
            category_echoes.add("פסים")

        translated_tags = [he_tag_map.get(str(t).strip().lower(), t) for t in res["tags"] if t]
        seen_he: set[str] = set()
        dedup_he: list[str] = []
        for t in translated_tags:
            t_str = str(t).strip()
            if not t_str or t_str.lower() in category_echoes:
                continue
            # Drop tags that still contain Latin characters in Hebrew mode to prevent English leaks
            if any(ord(ch) < 128 and ch.isalpha() for ch in t_str):
                continue
            if t_str not in seen_he:
                seen_he.add(t_str)
                dedup_he.append(t_str)
        res["tags"] = dedup_he[:6]

    # Ensure title and name are always synchronized
    if not res.get("title") and res.get("name"):
        res["title"] = res["name"]
    elif not res.get("name") and res.get("title"):
        res["name"] = res["title"]

    # Price estimation guarantee: provide realistic fallback if omitted or 0
    p = res.get("price_cents")
    if p is None or p <= 0:
        base_prices = {
            "top": 2500,
            "bottom": 4500,
            "outerwear": 9500,
            "full body": 6500,
            "footwear": 6000,
            "accessories": 2500,
            "underwear": 1500,
        }
        mult = {"budget": 0.6, "mid": 1.0, "premium": 2.2, "luxury": 5.0}.get(res.get("quality"), 1.0)
        res["price_cents"] = int(base_prices.get(cat_lower, 3000) * mult)

    _coerce_seasons(res)
    if _is_modest_abaya_candidate(res, require_islamic_context=False):
        _upgrade_maxi_dress_to_abaya(res, language=language)
    inferred_dc = _infer_garment_dress_code(res)
    res["dress_code"] = inferred_dc if inferred_dc in _VALID_DRESS_CODE else "casual"
    res["fit"] = _infer_garment_fit(res)
    if _is_islamic_attire_item(res):
        res["dress_code"] = "traditional"
        inferred_trad = _infer_cultural_tradition(res, language=language)
        if inferred_trad:
            res["tradition"] = inferred_trad
    elif not res.get("tradition") and res.get("dress_code") == "traditional":
        inferred_trad = _infer_cultural_tradition(res, language=language)
        if inferred_trad:
            res["tradition"] = inferred_trad

    _sanitize_cross_category_contamination(res, language=language)
    _sanitize_nude_color_hebrew(res, language=language)
    _sanitize_hebrew_fashion_hallucinations(res, language=language)
    return res


# -------------------- enum sanitisers --------------------
# The Flash tier of Gemini occasionally confuses ``state`` (new/used) with
# ``condition`` (bad/fair/good/excellent) or returns values in slightly
# different casing (e.g. "Smart Casual" vs "smart-casual"). Rather than
# reject those responses with a 422 at save time, we coerce them to the
# nearest valid enum value so the auto-fill stays useful and the user
# can still edit freely.
_VALID_STATE = {"new", "used"}
_VALID_CONDITION = {"bad", "fair", "good", "excellent"}
_VALID_QUALITY = {"budget", "mid", "premium", "luxury"}
_VALID_GENDER = {"men", "women", "unisex", "kids"}
_VALID_DRESS_CODE = {
    "casual", "smart-casual", "business", "formal", "athletic", "traditional",
}
_VALID_PATTERN = {
    "solid", "striped", "plaid", "floral", "herringbone",
    "polka", "polka-dot", "polka_dot", "paisley", "geometric",
    "animal_print", "animal-print", "graphic", "tie_dye", "tie-dye", "abstract",
    "printed", "print", "camouflage", "embroidered",
}
_PATTERN_ALIASES = {
    # Structural variants & English
    "polka-dot": "polka_dot",
    "polka": "polka_dot",
    "dots": "polka_dot",
    "dot": "polka_dot",
    "animal-print": "animal_print",
    "animal": "animal_print",
    "tie-dye": "tie_dye",
    "tiedyed": "tie_dye",
    "print": "printed",
    "printed": "printed",
    "graphic": "printed",
    "graphic-print": "printed",
    "text": "printed",
    "slogan": "printed",
    "lettering": "printed",
    "logo": "printed",
    "camo": "camouflage",
    "camouflage": "camouflage",
    "camouflaged": "camouflage",
    "embroidered": "embroidered",
    "embroidery": "embroidered",
    "needlework": "embroidered",
    "stitched": "embroidered",
    "solid": "solid",
    "plain": "solid",
    "striped": "striped",
    "stripe": "striped",
    "stripes": "striped",
    "plaid": "plaid",
    "check": "plaid",
    "checked": "plaid",
    "checker": "plaid",
    "checkered": "plaid",
    "tartan": "plaid",
    "gingham": "plaid",
    "floral": "floral",
    "flower": "floral",
    "flowers": "floral",
    "botanical": "floral",
    "geometric": "geometric",
    "geometry": "geometric",

    # Hebrew (he)
    "חלק": "solid",
    "צבאי": "camouflage", "הסוואה": "camouflage", "קמופלאז": "camouflage", "קמופלאז'": "camouflage",
    "רקמה": "embroidered", "רקום": "embroidered", "רקומה": "embroidered", "רקומי": "embroidered",
    "הדפס": "printed", "הדפסה": "printed", "גרפי": "printed", "לוגו": "printed", "איור": "printed", "כיתוב": "printed",
    "פסים": "striped", "מפוספס": "striped",
    "משובץ": "plaid", "משבצות": "plaid", "טרטאן": "plaid",
    "פרח": "floral", "פרחוני": "floral", "פרחים": "floral",
    "גיאומטרי": "geometric",
    "נקודות": "polka_dot", "עיגולים": "polka_dot", "פולקה": "polka_dot",

    # Arabic (ar)
    "سادة": "solid", "مصمت": "solid",
    "مطرز": "embroidered", "تطريز": "embroidered", "مطرزة": "embroidered",
    "تمويه": "camouflage", "مموه": "camouflage", "عسكري": "camouflage",
    "مطبوع": "printed", "طباعة": "printed", "جرافيك": "printed",
    "مخطط": "striped", "مقلم": "striped",
    "مربعات": "plaid", "كاروهات": "plaid",
    "زهري": "floral", "مشجر": "floral", "ورود": "floral", "أزهار": "floral",
    "هندسي": "geometric",
    "منقط": "polka_dot",

    # Spanish (es)
    "liso": "solid", "sólido": "solid",
    "bordado": "embroidered", "bordada": "embroidered", "bordados": "embroidered",
    "camuflaje": "camouflage", "camuflado": "camouflage",
    "estampado": "printed", "estampada": "printed", "gráfico": "printed",
    "rayas": "striped", "rayado": "striped",
    "cuadros": "plaid", "a cuadros": "plaid",
    "floral": "floral", "flores": "floral",
    "geométrico": "geometric",
    "lunares": "polka_dot", "topos": "polka_dot",

    # French (fr)
    "uni": "solid",
    "brodé": "embroidered", "brodée": "embroidered", "broderie": "embroidered",
    "camouflé": "camouflage", "treillis": "camouflage",
    "imprimé": "printed", "imprimée": "printed", "graphique": "printed",
    "rayé": "striped", "rayures": "striped",
    "carreaux": "plaid", "à carreaux": "plaid",
    "fleuri": "floral",
    "géométrique": "geometric",
    "pois": "polka_dot", "à pois": "polka_dot",

    # German (de)
    "einfarbig": "solid", "uni-farben": "solid",
    "bestickt": "embroidered", "stickerei": "embroidered",
    "tarnung": "camouflage", "tarnmuster": "camouflage",
    "bedruckt": "printed", "aufdruck": "printed",
    "gestreift": "striped", "streifen": "striped",
    "kariert": "plaid", "schottenmuster": "plaid",
    "blumig": "floral", "blumenmuster": "floral",
    "geometrisch": "geometric",
    "punkte": "polka_dot", "gepunktet": "polka_dot",

    # Italian (it)
    "tinta unita": "solid", "tinta-unita": "solid",
    "ricamato": "embroidered", "ricamata": "embroidered", "ricamo": "embroidered",
    "mimetico": "camouflage", "mimetica": "camouflage",
    "stampato": "printed", "stampata": "printed",
    "a righe": "striped", "righe": "striped",
    "a quadri": "plaid", "scozzese": "plaid",
    "floreale": "floral", "a fiori": "floral",
    "geometrico": "geometric",
    "pois": "polka_dot", "a pois": "polka_dot",

    # Portuguese (pt)
    "listrado": "striped", "listras": "striped",
    "xadrez": "plaid", "quadriculado": "plaid",
    "florido": "floral",
    "poá": "polka_dot", "bolinhas": "polka_dot",

    # Dutch (nl)
    "egaal": "solid", "effen": "solid",
    "geborduurd": "embroidered", "borduurwerk": "embroidered",
    "camouflerend": "camouflage",
    "gestreept": "striped", "strepen": "striped",
    "geruit": "plaid", "ruitjes": "plaid",
    "bloemen": "floral", "bloemig": "floral",
    "stippen": "polka_dot",

    # Russian (ru)
    "однотонный": "solid", "сплошной": "solid",
    "вышивка": "embroidered", "вышитый": "embroidered", "вышитая": "embroidered", "вышитое": "embroidered",
    "камуфляж": "camouflage", "камуфляжный": "camouflage", "милитари": "camouflage",
    "принт": "printed", "напечатанный": "printed", "рисунок": "printed",
    "полоска": "striped", "полосатый": "striped", "в полоску": "striped",
    "клетка": "plaid", "клетчатый": "plaid", "в клетку": "plaid",
    "цветочный": "floral", "в цветочек": "floral", "цветы": "floral",
    "геометрический": "geometric", "геометрия": "geometric",
    "в горошек": "polka_dot", "горошек": "polka_dot", "горох": "polka_dot",

    # Chinese (zh)
    "纯色": "solid", "素色": "solid",
    "刺绣": "embroidered", "刺绣款": "embroidered",
    "迷彩": "camouflage",
    "印花": "printed", "印制": "printed",
    "条纹": "striped",
    "格子": "plaid", "格纹": "plaid",
    "碎花": "floral", "花朵": "floral", "花卉": "floral",
    "几何": "geometric",
    "波点": "polka_dot", "圆点": "polka_dot",

    # Japanese (ja)
    "無地": "solid",
    "刺繍": "embroidered", "刺しゅう": "embroidered",
    "カモフラ": "camouflage",
    "プリント": "printed",
    "ストライプ": "striped", "ボーダー": "striped",
    "チェック": "plaid", "格子柄": "plaid",
    "花柄": "floral", "フラワー": "floral",
    "幾何学": "geometric",
    "水玉": "polka_dot", "ドット柄": "polka_dot",

    # Hindi (hi)
    "सादा": "solid", "प्लेन": "solid",
    "कढ़ाई": "embroidered", "कढ़ाईदार": "embroidered",
    "छलावरण": "camouflage", "कैमोफ्लेज": "camouflage",
    "प्रिंटेड": "printed",
    "धारीदार": "striped",
    "चेक": "plaid", "चौखाने": "plaid",
    "फ्लोरल": "floral", "फूलों": "floral",
    "ज्यामितीय": "geometric",
    "पोल्का डॉट": "polka_dot",
}





# Alias tables for the model's common off-spec echoes. Keeping these at
# module scope lets us unit-test them directly without instantiating the
# vision service.
_CONDITION_ALIASES = {
    # English
    "poor": "bad", "very-good": "excellent", "very_good": "excellent", "like-new": "excellent", "brand-new": "new",
    # Hebrew (he)
    "חדש": "new", "כמו חדש": "excellent", "מצוין": "excellent", "טוב": "good", "סביר": "fair", "גרוע": "bad", "בלאי": "bad",
    # Arabic (ar)
    "جديد": "new", "كالجديد": "excellent", "ممتاز": "excellent", "جيد": "good", "مقبول": "fair", "رديء": "bad",
    # Spanish (es)
    "nuevo": "new", "como nuevo": "excellent", "excelente": "excellent", "bueno": "good", "aceptable": "fair", "malo": "bad",
    # French (fr)
    "neuf": "new", "comme neuf": "excellent", "bon": "good", "moyen": "fair", "mauvais": "bad",
    # German (de)
    "neu": "new", "wie neu": "excellent", "sehr gut": "excellent", "gut": "good", "akzeptabel": "fair", "schlecht": "bad",
    # Italian (it)
    "nuovo": "new", "come nuovo": "excellent", "ottimo": "excellent", "buono": "good", "discreto": "fair", "pessimo": "bad",
    # Portuguese (pt)
    "como novo": "excellent", "bom": "good",
    # Dutch (nl)
    "nieuw": "new", "als nieuw": "excellent", "uitstekend": "excellent", "goed": "good", "redelijk": "fair", "slecht": "bad",
    # Russian (ru)
    "новый": "new", "как новый": "excellent", "отличное": "excellent", "хорошее": "good", "удовлетворительное": "fair", "плохое": "bad",
    # Chinese (zh)
    "全新": "new", "九成新": "excellent", "优秀": "excellent", "良好": "good", "一般": "fair", "差": "bad",
    # Japanese (ja)
    "新品": "new", "未使用に近い": "excellent", "美品": "excellent", "良い": "good", "普通": "fair", "悪い": "bad",
    # Hindi (hi)
    "नया": "new", "नए जैसा": "excellent", "बहुत अच्छा": "excellent", "अच्छा": "good", "सामान्य": "fair", "खराब": "bad",
}

_QUALITY_ALIASES = {
    # English
    "cheap": "budget", "entry": "budget", "basic": "budget", "economy": "budget",
    "mid-range": "mid", "standard": "mid", "medium": "mid", "regular": "mid",
    "high": "premium", "high-end": "premium",
    # Hebrew (he)
    "בסיסי": "budget", "זול": "budget", "בינוני": "mid", "סטנדרטי": "mid", "פרימיום": "premium", "יוקרה": "luxury", "יוקרתי": "luxury",
    # Arabic (ar)
    "اقتصادي": "budget", "متوسط": "mid", "عالي": "premium", "فاخر": "luxury",
    # Spanish (es)
    "económico": "budget", "medio": "mid", "alta gama": "premium", "lujo": "luxury",
    # French (fr)
    "économique": "budget", "moyen": "mid", "haut de gamme": "premium", "luxe": "luxury",
    # German (de)
    "günstig": "budget", "mittel": "mid", "hochwertig": "premium", "luxus": "luxury",
    # Italian (it)
    "economico": "budget", "medio": "mid", "lusso": "luxury",
    # Portuguese (pt)
    "médio": "mid",
    # Dutch (nl)
    "gemiddeld": "mid", "luxe": "luxury",
    # Russian (ru)
    "бюджетный": "budget", "эконом": "budget", "средний": "mid", "стандарт": "mid", "премиум": "premium", "люкс": "luxury",
    # Chinese (zh)
    "平价": "budget", "经济": "budget", "中端": "mid", "高端": "premium", "奢侈": "luxury", "奢华": "luxury",
    # Japanese (ja)
    "プチプラ": "budget", "ミドル": "mid", "プレミアム": "premium", "高級": "luxury", "ラグジュアリー": "luxury",
    # Hindi (hi)
    "बजट": "budget", "किफायती": "budget", "मध्यम": "mid", "प्रीमियम": "premium", "लक्जरी": "luxury",
}


_DRESS_CODE_ALIASES = {
    "athleisure": "athletic",
    "sport": "athletic",
    "sports": "athletic",
    "active": "athletic",
    "activewear": "athletic",
    "gym": "athletic",
    "workout": "athletic",
    "lounge": "casual",
    "loungewear": "casual",
    "sleepwear": "casual",
    "pajamas": "casual",
    "pyjamas": "casual",
    "homewear": "casual",
    "business-casual": "smart-casual",
    "business_casual": "smart-casual",
    "smart_casual": "smart-casual",
    "smartcasual": "smart-casual",
    "semi-formal": "smart-casual",
    "work": "business",
    "office": "business",
    "workwear": "business",
    "cocktail": "formal",
    "black-tie": "formal",
    "gala": "formal",

    # Hebrew (he)
    "יומיומי": "casual", "קז'ואל": "casual",
    "אלגנטי-יומיומי": "smart-casual", "אלגנטי־יומיומי": "smart-casual", "סמארט קז'ואל": "smart-casual",
    "עסקי": "business",
    "רשמי": "formal",
    "ספורטיבי": "athletic",
    "בגדי בית": "casual",

    # Arabic (ar)
    "كاجوال": "casual", "يومي": "casual",
    "سمارت كاجوال": "smart-casual", "أنيق غير رسمي": "smart-casual",
    "أعمال": "business", "مكتبي": "business",
    "رسمي": "formal", "سهرة": "formal",
    "رياضي": "athletic",
    "ملابس منزلية": "casual", "منزلي": "casual",

    # Spanish (es)
    "casual": "casual", "informal": "casual",
    "elegante informal": "smart-casual",
    "negocios": "business", "oficina": "business",
    "formal": "formal",
    "deportivo": "athletic",
    "ropa de casa": "casual", "ropa de descanso": "casual",

    # French (fr)
    "décontracté": "casual",
    "élégant décontracté": "smart-casual",
    "affaires": "business", "bureau": "business",
    "sportif": "athletic",
    "vêtements d'intérieur": "casual", "tenue d'intérieur": "casual",

    # German (de)
    "freizeit": "casual", "alltäglich": "casual",
    "gepflegt-lässig": "smart-casual",
    "geschäftlich": "business", "büro": "business",
    "formell": "formal",
    "sportlich": "athletic",
    "hausanzug": "casual", "schlafbekleidung": "casual",

    # Italian (it)
    "quotidiano": "casual",
    "elegante casual": "smart-casual",
    "lavoro": "business",
    "sportivo": "athletic",
    "abbigliamento da casa": "casual",

    # Portuguese (pt)
    "elegante casual": "smart-casual",
    "trabalho": "business",
    "esportivo": "athletic",
    "roupa de descanso": "casual",

    # Dutch (nl)
    "dagelijks": "casual",
    "netjes informeel": "smart-casual",
    "zakelijk": "business",
    "formele kleding": "formal",
    "sportief": "athletic",
    "huiskleding": "casual",

    # Russian (ru)
    "повседневный": "casual", "кэжуал": "casual",
    "смарт-кэжуал": "smart-casual", "элегантный повседневный": "smart-casual",
    "деловой": "business", "офисный": "business",
    "формальный": "formal", "вечерний": "formal",
    "спортивный": "athletic",
    "домашняя одежда": "casual",

    # Chinese (zh)
    "休闲": "casual", "日常": "casual",
    "商务休闲": "smart-casual", "精致休闲": "smart-casual",
    "商务": "business",
    "正装": "formal",
    "运动": "athletic",
    "家居服": "casual",

    # Japanese (ja)
    "カジュアル": "casual", "普段着": "casual",
    "スマートカジュアル": "smart-casual",
    "ビジネス": "business",
    "フォーマル": "formal", "礼服": "formal",
    "スポーツ": "athletic",
    "ルームウェア": "casual", "部屋着": "casual",

    # Hindi (hi)
    "आकस्मिक": "casual", "अनौपचारिक": "casual",
    "स्मार्ट कैजुअल": "smart-casual",
    "व्यावसायिक": "business",
    "औपचारिक": "formal",
    "स्पोर्ट्स": "athletic",
    "लाउंजवियर": "casual",

    # Traditional dress codes across languages
    "traditional": "traditional", "ceremonial": "traditional", "cultural": "traditional",
    "מסורתי": "traditional", "טקסי": "traditional",
    "تقليدي": "traditional", "تراثي": "traditional",
    "tradicional": "traditional",
    "traditionnel": "traditional",
    "traditionell": "traditional", "tracht": "traditional",
    "tradizionale": "traditional",
    "traditioneel": "traditional",
    "традиционный": "traditional", "народный": "traditional",
    "传统": "traditional", "民族": "traditional",
    "伝統的": "traditional", "和装": "traditional",
    "पारंपरिक": "traditional",
}


_VALID_FIT = {"slim", "regular", "loose", "oversized", "flared"}
_FIT_ALIASES = {
    "slim-fit": "slim",
    "slim_fit": "slim",
    "slimfit": "slim",
    "skinny": "slim",
    "fitted": "slim",
    "tight": "slim",
    "bodycon": "slim",
    "compression": "slim",
    "pencil": "slim",
    "צמוד": "slim",
    "סקיני": "slim",
    "גזרה צרה": "slim",
    "regular-fit": "regular",
    "regular_fit": "regular",
    "classic": "regular",
    "straight": "regular",
    "straight-leg": "regular",
    "tailored": "regular",
    "standard": "regular",
    "רגיל": "regular",
    "קלאסי": "regular",
    "גזרה רגילה": "regular",
    "גזרה ישרה": "regular",
    "loose-fit": "loose",
    "loose_fit": "loose",
    "relaxed": "loose",
    "relaxed-fit": "loose",
    "wide": "loose",
    "wide-leg": "loose",
    "wide_leg": "loose",
    "boyfriend": "loose",
    "cargo": "loose",
    "רפוי": "loose",
    "רחב": "loose",
    "גזרה רחבה": "loose",
    "oversize": "oversized",
    "over-sized": "oversized",
    "baggy": "oversized",
    "boxy": "oversized",
    "slouchy": "oversized",
    "אוברסייז": "oversized",
    "באגי": "oversized",
    "flare": "flared",
    "a-line": "flared",
    "a_line": "flared",
    "aline": "flared",
    "peplum": "flared",
    "bootcut": "flared",
    "skater": "flared",
    "pleated": "flared",
    "מתרחב": "flared",
    "גזרת A": "flared",
}


def _normalise_fit(raw: str | None) -> str | None:
    value = _norm_str(raw)
    if not value:
        return None
    value_hyphen = value.replace(" ", "-")
    if value in _VALID_FIT:
        return value
    if value_hyphen in _VALID_FIT:
        return value_hyphen
    return _FIT_ALIASES.get(value) or _FIT_ALIASES.get(value_hyphen)


def _infer_garment_fit(parsed: dict[str, Any]) -> str:
    """Infer the canonical garment fit ('slim' | 'regular' | 'loose' | 'oversized' | 'flared')
    from explicit VLM prediction, cut/silhouette keywords, and fabric elasticity.
    """
    raw_fit = _normalise_fit(parsed.get("fit"))
    sub = (parsed.get("sub_category") or "").lower().strip()
    itype = (parsed.get("item_type") or "").lower().strip()
    tags_str = " ".join(str(t) for t in (parsed.get("tags") or []))
    full_text = f"{parsed.get('title', '')} {parsed.get('name', '')} {sub} {itype} {parsed.get('caption', '')} {tags_str}".lower()

    # Check fabric materials for stretch (Spandex / Elastane)
    fabrics = parsed.get("fabric_materials") or []
    spandex_pct = 0
    has_ribbed_or_stretch = any(w in full_text for w in ("ribbed", "spandex", "elastane", "lycra", "stretch", "bodycon", "ריב", "לייקרה", "אלסטן", "צמוד", "סקיני"))
    if isinstance(fabrics, list):
        for f in fabrics:
            if isinstance(f, dict):
                fname = str(f.get("name") or "").lower()
                if fname in ("spandex", "elastane", "lycra"):
                    spandex_pct += int(f.get("pct") or 0)

    # 1. Explicit Flared / A-line / Trench / Peplum / Bootcut
    if any(w in full_text for w in (
        "trench", "a-line", "aline", "flared", "flare", "peplum", "skater", "ball gown",
        "bootcut", "bell-bottom", "pleated skirt", "circle skirt",
        "טרנץ", "גזרת a", "מתרחב", "פפלום", "קפלים",
    )):
        return "flared"

    # 2. Explicit Oversized / Baggy / Poncho / Cape
    if any(w in full_text for w in (
        "oversized", "oversize", "baggy", "boxy", "slouchy", "poncho", "cape", "shawl", "hip-hop", "parachute",
        "אוברסייז", "באגי", "פונצ'ו", "שכמייה",
    )) or sub in ("poncho", "cape", "capes & ponchos", "shawl"):
        return "oversized"

    # 3. Explicit Loose / Relaxed / Wide-Leg / Kaftan / Galabiya / Abaya / Cargo / Sweatpants / Hoodie
    if any(w in full_text for w in (
        "loose", "relaxed", "wide-leg", "wide leg", "palazzo", "boyfriend", "mom jeans", "cargo",
        "kaftan", "caftan", "galabiya", "galabiye", "jalabiya", "abaya", "thobe", "djellaba", "kimono",
        "sweatpants", "jogger", "hoodie", "sweatshirt", "kurta", "tunic",
        "רחב", "רפוי", "דגמ\"ח", "דגמח", "כפתן", "גלבייה", "גלביה", "עבאיה", "קפוצ'ון", "סווטשירט", "טרנינג", "טוניקה", "קורטה",
    )) or sub in ("kaftan", "galabiya", "thobe", "abaya", "kimono", "sweatpants", "hoodie", "kurta"):
        return "loose" if raw_fit not in ("oversized", "flared") else raw_fit

    # 4. Explicit Slim / Skinny / Fitted / Pencil / Singlet / Tank
    if any(w in full_text for w in (
        "slim", "skinny", "fitted", "tight", "bodycon", "compression", "legging", "biker short",
        "pencil skirt", "pencil", "sheath", "corset", "bustier", "singlet", "camisole", "tank top",
        "צמוד", "סקיני", "טייץ", "עיפרון", "גופייה", "גופיה", "מחוך",
    )) or has_ribbed_or_stretch or spandex_pct >= 6:
        return "slim" if raw_fit not in ("flared",) else raw_fit

    if raw_fit in _VALID_FIT:
        return raw_fit

    return "regular"


def _normalise_dress_code(raw: str | None) -> str | None:
    """Return the dress-code token after space→hyphen + common renames."""
    value = _norm_str(raw)
    if not value:
        return None
    value = value.replace(" ", "-")
    return _DRESS_CODE_ALIASES.get(value, value)


def _infer_garment_dress_code(parsed: dict[str, Any]) -> str:
    """Infer the dress code of a garment from its taxonomy, cut, and description.

    Valid dress codes: 'casual', 'smart-casual', 'business', 'formal', 'athletic', 'traditional'.
    """
    raw_dc = _normalise_dress_code(parsed.get("dress_code"))
    sub = (parsed.get("sub_category") or "").lower().strip()
    itype = (parsed.get("item_type") or "").lower().strip()
    full_text = f"{parsed.get('title', '')} {parsed.get('name', '')} {sub} {itype} {parsed.get('caption', '')}".lower()

    # Cultural & Traditional Attire (Kurta, Sherwani, Achkan, Bandhgala, Saree, Lehenga, Abaya, Kaftan, Thobe, Galabiya, Djellaba, Hanbok, Kimono, Dirndl, Guayabera, etc.)
    is_traditional = (
        raw_dc == "traditional"
        or any(w in full_text for w in (
            "kurta", "kurti", "sherwani", "achkan", "bandhgala", "nehru jacket", "saree", "sari", "lehenga", "chaniya choli",
            "galabiya", "jalabiya", "kaftan", "caftan", "thobe", "thoub", "kandura", "dishdasha", "abaya", "djellaba",
            "hanbok", "kimono", "yukata", "dirndl", "trachten", "guayabera", "dhoti", "salwar", "shalwar",
            "kippah", "yarmulke", "keffiyeh", "shemagh", "ghutra", "turban", "dastar", "pagri", "hijab", "sheila", "shayla", "khimar", "niqab", "al-amira", "jilbab", "chador", "bisht", "mitpachat", "tichel", "shtreimel", "tarboush", "rumal",
            "קורטה", "שרוואני", "אצ'קאן", "בנדגאלה", "כפתן", "עבאיה", "גלבייה", "ת'וב", "תוב", "סארי", "להנגה", "הנבוק", "קימונו", "דירנדל", "גוואיאברה", "שרוואל", "כיפה", "כאפייה", "טורבן", "חיג'אב", "חיגאב", "שילה", "חג'אב", "מטפחת", "שטריימל", "תרבוש",
            "عباية", "حجاب", "شيلة", "ثوب", "كندورة", "دشداشة", "جلابية", "جلابة", "بشت",
            "कुर्ता", "शेरवानी", "अचकन", "साड़ी", "लेहंगा", "धोती", "दुपट्टा"
        ))
        or sub in (
            "kurta", "sherwani", "achkan", "bandhgala", "sari", "lehenga", "galabiya", "kaftan", "thobe", "abaya", "hanbok", "kimono", "dirndl", "guayabera", "dhoti", "salwar",
            "kippah", "keffiyeh", "turban", "hijab", "sheila", "shayla", "khimar", "jilbab", "mitpachat", "shtreimel", "tarboush", "rumal"
        )
    )
    if is_traditional:
        return "traditional"

    # Athletic fleece pants, trainer pants, joggers, and sweatpants should NEVER be business
    if any(w in full_text for w in (
        "sweat", "jogger", "trainer", "track pant", "sweatpant", "fleece pant", "footer",
        "טרנינג", "פוטר", "سروال رياضي", "pantalon de chándal", "survêtement",
        "jogginghose", "trainingshose", "pantaloni della tuta", "trainingsbroek",
        "спортивные штаны", "джоггеры", "运动裤", "慢跑裤", "スウェットパンツ", "ジョガーパンツ", "जॉगर्स"
    )) or itype in ("sweatpants", "joggers", "track pants") or sub in ("sweatpants", "joggers"):
        return "casual" if raw_dc != "athletic" else raw_dc

    # Casual garments (tees, sneakers, sandals, sunglasses) should NEVER be business
    if any(w in full_text for w in ("t-shirt", "tee", "sneaker", "sandal", "sunglass", "shorts")):
        if raw_dc in ("business", "formal"):
            return "casual"

    if raw_dc in _VALID_DRESS_CODE and raw_dc != "casual":
        return raw_dc

    # 1. Formal (Black tie, evening gowns, tuxedos, cocktail)
    if any(w in full_text for w in (
        "tuxedo", "ballgown", "evening gown", "cocktail dress", "formal gown",
        "cufflinks", "cummerbund", "black tie",
        "טוקסידו", "שמלת ערב", "بدلة سهرة", "ثوب سهرة", "esmoquin", "vestido de gala",
        "smoking", "robe de soirée", "abendkleid", "frack", "abito da sera",
        "смокинг", "вечернее платье", "晚礼服", "燕尾服", "タキシード", "イブニングドレス", "टक्सीडो"
    )):
        return "formal"

    # 2. Business (Suits, blazers, dress trousers, tailored suits, oxford dress shoes)
    if any(w in full_text for w in (
        "suit jacket", "suit pant", "business suit", "blazer", "dress trouser",
        "tailored suit", "pencil skirt", "oxford shoe", "derby shoe", "dress shoe",
        "חליפה", "בלייזר", "חצאית עיפרון", "بدلة", "سترة رسمية", "traje", "costume",
        "anzug", "abito", "костюм", "блейзер", "西装", "西服", "スーツ", "ブレザー", "सूट", "ब्लेज़र"
    )):
        return "business"

    # Outerwear (jackets, coats, windbreakers, parkas) should NEVER be loungewear
    is_outerwear = (
        parsed.get("category") == "Outerwear"
        or sub in ("jackets", "jacket", "coats", "coat", "parka", "windbreaker")
        or itype in ("jacket", "hooded jacket", "windbreaker", "parka", "coat", "bomber jacket")
        or any(w in full_text for w in (
            "jacket", "coat", "windbreaker", "parka", "hooded jacket",
            "מעיל", "ז'קט", "معطف", "سترة", "chaqueta", "manteau", "veste",
            "jacke", "mantel", "giacca", "cappotto", "jas", "куртка", "пальто",
            "夹克", "大衣", "ジャケット", "コート", "जैकेट"
        ))
    )

    # 3. Sleepwear / Homewear maps to casual (there is no 'loungewear' dress code)
    if not is_outerwear and any(w in full_text for w in (
        "pajama", "pajamas", "pyjama", "sleepwear", "nightgown", "bathrobe", "robe",
        "lounge", "loungewear", "slippers",
        "פיג'מה", "חלוק", "بيجاما", "رداء", "pijama", "bata", "peignoir",
        "schlafanzug", "bademantel", "vestaglia", "ochtendjas",
        "пижама", "халат", "домашний костюм", "睡衣", "家居服", "浴袍",
        "パジャマ", "バスローブ", "पजामा", "नाइटवियर"
    )):
        return "casual"

    # 4. Athletic / Activewear
    if any(w in full_text for w in (
        "athletic", "running", "gym", "workout", "activewear", "sports bra", "sportswear",
        "yoga", "sweatband", "swim", "swimsuit", "bikini", "rashguard", "track pants",
        "cycling", "cleats", "jogging", "performance",
        "גופיית ספורט", "אימון", "ספורט", "رياضي", "ملابس رياضية", "ropa deportiva",
        "tenue de sport", "sportbekleidung", "abbigliamento sportivo", "sportkleding",
        "спортивная одежда", "фитнес", "运动装", "健身", "スポーツウェア", "フィットネス", "खेल वस्त्र"
    )):
        if not any(w in full_text for w in ("casual sneaker", "fashion sneaker", "classic sneaker")):
            return "athletic"

    # 5. Smart-Casual (Button-down shirts, tailored shirts, collared shirts, chinos, loafers, blouses, sweaters, trench coats)
    if any(w in full_text for w in (
        "button-down", "button down", "tailored shirt", "collared shirt", "dress shirt",
        "blouse", "chino", "chinos", "loafer", "loafers", "trench coat", "cardigan",
        "sweater", "pullover", "turtleneck", "polo", "polo shirt", "wrap dress", "midi dress",
        "ankle boot", "chelsea boot", "derby", "oxford", "brogue", "trouser", "trousers",
        "slacks", "tailored pant", "dress pant", "pleated", "heels", "pumps",
        "silk blouse", "silk shirt", "linen shirt", "linen pant", "linen trouser",
        "מכופתרת", "פולו", "בלוזה", "לופר", "סוודר", "סריג", "צ'ינו", "מכנסי בד"
    )) or sub in ("sweater", "blouse") or itype in ("chinos", "tailored trousers", "button-down shirt", "crew-neck sweater"):
        return "smart-casual"

    if raw_dc in _VALID_DRESS_CODE:
        return raw_dc
    return "casual"


_ISLAMIC_ATTIRE_KEYWORDS = (
    "abaya", "hijab", "sheila", "shayla", "khimar", "jilbab", "niqab", "chador", "al-amira",
    "thobe", "thoub", "dishdasha", "kandura", "galabiya", "jalabiya", "djellaba", "bisht",
    "עבאיה", "חיג'אב", "חיגאב", "שילה", "חג'אב", "גלבייה", "ג'לביה", "ת'וב", "תוב",
    "אסלאמ", "איסלאמ",
    "عباية", "عبايه", "حجاب", "شيلة", "ثوب", "كندورة", "دشداشة", "جلابية", "جلابة", "بشت", "إسلام",
)


def _is_islamic_attire_item(parsed: dict[str, Any] | None) -> bool:
    """Return True when a parsed garment dict represents traditional Islamic attire."""
    if not isinstance(parsed, dict):
        return False
    from .wearable_taxonomy import has_specific_hijab_keyword

    sub = str(parsed.get("sub_category") or "").lower().strip()
    itype = str(parsed.get("item_type") or "").lower().strip()
    trad = str(parsed.get("tradition") or "").lower().strip()
    tags_str = " ".join(str(t) for t in (parsed.get("tags") or [])) if isinstance(parsed.get("tags"), list) else ""
    comb_txt = f"{parsed.get('name', '')} {parsed.get('title', '')} {parsed.get('caption', '')} {sub} {itype} {trad} {tags_str}".lower()
    if has_specific_hijab_keyword(comb_txt) or any(w in comb_txt for w in _ISLAMIC_ATTIRE_KEYWORDS):
        return True
    if sub in ("abaya", "hijab", "sheila", "shayla", "khimar", "jilbab", "niqab", "al-amira", "chador", "thobe", "galabiya", "djellaba", "bisht"):
        return True
    if itype in ("abaya", "hijab", "hijab / sheila", "sheila", "shayla", "khimar", "niqab", "al-amira", "jilbab", "chador", "thobe", "galabiya", "djellaba", "bisht"):
        return True
    return False


def _infer_cultural_tradition(parsed: dict[str, Any], language: str | None = None) -> str | None:
    """Infer cultural tradition (Islamic, Indian, Arab, Jewish, East Asian, Latin American) from garment metadata."""
    from .wearable_taxonomy import has_specific_hijab_keyword

    sub = (parsed.get("sub_category") or "").lower().strip()
    itype = (parsed.get("item_type") or "").lower().strip()
    comb_txt = f"{parsed.get('name', '')} {parsed.get('title', '')} {parsed.get('caption', '')} {sub} {itype}".lower()
    is_he_local = ((language or "").lower() in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_txt)
    if (
        has_specific_hijab_keyword(comb_txt)
        or _is_islamic_attire_item(parsed)
    ):
        return "איסלאמית" if is_he_local else "Islamic"
    if any(w in comb_txt for w in (
        "kurta", "kurti", "sherwani", "achkan", "bandhgala", "saree", "sari", "lehenga",
        "chaniya choli", "dhoti", "salwar", "shalwar", "dupatta", "nehru jacket",
        "קורטה", "שרוואני", "אצ'קאן", "בנדגאלה", "סארי", "להנגה", "הודית", "הודי",
        "कुर्ता", "शेरवानी", "अचकन", "साड़ी", "लेहंगा", "धोती", "दुपट्टा"
    )) or sub in ("kurta", "sherwani", "achkan", "bandhgala", "sari", "lehenga", "dhoti", "salwar"):
        return "הודית" if is_he_local else "South Asian / Indian"
    if any(w in comb_txt for w in (
        "kaftan", "caftan", "keffiyeh", "shemagh", "ghutra", "tarboush",
        "כפתן", "כאפייה", "תרבוש", "ערבי", "ערבית"
    )) or sub in ("kaftan", "keffiyeh"):
        return "ערבית / מזרח תיכונית" if is_he_local else "Middle Eastern / Arab"
    if any(w in comb_txt for w in (
        "kippah", "yarmulke", "tzitzit", "tallit", "shtreimel", "bekishe", "mitpachat", "tichel",
        "כיפה", "ציצית", "טלית", "שטריימל", "בקיטשע", "מטפחת", "יהודי", "יהודית"
    )) or sub in ("kippah", "shtreimel", "mitpachat"):
        return "יהודית" if is_he_local else "Jewish"
    if any(w in comb_txt for w in (
        "kimono", "yukata", "hanbok", "qipao", "cheongsam", "hanfu",
        "קימונו", "הנבוק", "צ'יונגסם"
    )) or sub in ("kimono", "hanbok"):
        return "מזרח אסייתית" if is_he_local else "East Asian"
    if any(w in comb_txt for w in (
        "guayabera", "גוואיאברה"
    )) or sub in ("guayabera",):
        return "לטינו-אמריקאית / קריבית" if is_he_local else "Latin American / Caribbean"
    return None


def _is_modest_abaya_candidate(
    parsed: dict[str, Any] | None,
    *,
    require_islamic_context: bool = True,
) -> bool:
    """Return True when a garment mislabeled as Dresses/Maxi Dress matches an Abaya:
    a modest, solid-colored full-length garment covering from the neck down to
    the toes/ankles and arms down to the wrists, obscuring body contours (unlike a
    form-fitting or open-neckline Maxi Dress).
    """
    if not isinstance(parsed, dict):
        return False
    cat = str(parsed.get("category") or "").strip().lower()
    sub = str(parsed.get("sub_category") or "").strip().lower()
    itype = str(parsed.get("item_type") or "").strip().lower()
    tags_list = [str(t).lower() for t in (parsed.get("tags") or [])] if isinstance(parsed.get("tags"), list) else []
    comb_txt = (
        f"{parsed.get('name', '')} {parsed.get('title', '')} {parsed.get('caption', '')} "
        f"{sub} {itype} {' '.join(tags_list)}"
    ).lower()

    if "abaya" in comb_txt or "עבאיה" in comb_txt or "عباية" in comb_txt:
        return True

    is_full_dress = cat in ("full body", "dress", "dresses") or sub in ("dresses", "dress", "maxi dress", "שמלות", "שמלת מקסי")
    if not is_full_dress:
        return False

    # Western evening/casual/revealing/printed dresses are NOT abayas
    non_abaya_terms = (
        "mini ", "midi ", "cocktail", "evening gown", "ballgown", "wrap dress", "slip dress",
        "bodycon", "form-fitting", "form fitting", "tight", "fitted", "plunging", "plunge",
        "v-neck", "v neck", "scoop", "sweetheart", "halter", "strapless", "off-shoulder",
        "off the shoulder", "sleeveless", "spaghetti strap", "camisole", "slit", "backless",
        "cutout", "cut-out", "sundress", "sun dress", "floral", "polka", "striped", "plaid",
        "animal", "camouflage", "tie_dye", "sheer",
        "מחשוף", "צמודה", "חושפנית", "מיני", "קוקטייל", "שסע", "ללא שרוולים", "פרחונית",
    )
    if any(t in comb_txt for t in non_abaya_terms):
        return False

    pattern = str(parsed.get("pattern") or "").strip().lower()
    if pattern and pattern not in ("solid", "embroidered"):
        return False

    fit = str(parsed.get("fit") or "").strip().lower()
    if fit == "slim":
        return False

    ga = parsed.get("garment_anatomy")
    if isinstance(ga, dict):
        neck = str(ga.get("neckline") or "").lower().strip()
        sleeve = str(ga.get("sleeve_length") or "").lower().strip()
        hem = str(ga.get("hem_landmark") or "").lower().strip()
        shape = str(ga.get("silhouette_shape") or "").lower().strip()
        if neck in ("v_neck", "scoop", "square", "sweetheart", "halter", "strapless", "one_shoulder", "open_lapel"):
            return False
        if sleeve in ("sleeveless", "cap", "short"):
            return False
        if shape in ("fitted", "mermaid"):
            return False
        if hem in ("cropped", "waist", "high_hip", "hip", "upper_thigh", "mid_thigh", "above_knee", "knee"):
            return False

    if not require_islamic_context:
        # Standalone fallback without co-occurring hijab: require explicit full-coverage Abaya anatomy + loose/non-fitted cut
        if not isinstance(ga, dict):
            return False
        return (
            fit in ("loose", "oversized")
            and str(ga.get("hem_landmark") or "").lower() in ("ankle", "floor")
            and str(ga.get("sleeve_length") or "").lower() == "long"
            and str(ga.get("neckline") or "").lower() in ("crew", "turtleneck", "mandarin")
            and str(ga.get("silhouette_shape") or "").lower() in ("straight", "draped", "boxy", "a_line")
        )

    # With Islamic attire context (e.g. worn with a Hijab): any solid non-revealing full-length covered dress is an Abaya
    return True


def _upgrade_maxi_dress_to_abaya(parsed: dict[str, Any], *, language: str | None = None) -> dict[str, Any]:
    """Promote a mislabeled modest full-coverage dress / maxi dress to canonical Abaya (Tradition: Islamic)."""
    if not isinstance(parsed, dict):
        return parsed
    comb_txt = f"{parsed.get('name', '')} {parsed.get('title', '')} {parsed.get('caption', '')}".lower()
    is_he_local = ((language or "").lower() in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_txt)

    if str(parsed.get("category") or "").strip().lower() != "outerwear":
        parsed["category"] = "Full Body"
    parsed["sub_category"] = "עבאיה" if is_he_local else "Abaya"
    parsed["item_type"] = "עבאיה" if is_he_local else "Abaya"
    parsed["dress_code"] = "traditional"
    parsed["tradition"] = "איסלאמית" if is_he_local else "Islamic"

    import re as _re
    if is_he_local:
        for field in ("name", "title", "caption"):
            val = parsed.get(field)
            if isinstance(val, str) and val:
                updated = _re.sub(r"שמלת\s+מקסי|שמלה\s+מקסי|שמלה", "עבאיה", val).strip()
                if "עבאיה" not in updated and field in ("name", "title"):
                    updated = f"{updated} עבאיה".strip()
                parsed[field] = updated
    else:
        for field in ("name", "title", "caption"):
            val = parsed.get(field)
            if isinstance(val, str) and val:
                if field == "caption":
                    updated = _re.sub(r"(?i)\bmaxi[\s-]+dress(?:es)?\b|\bdress(?:es)?\b", "abaya", val).strip()
                else:
                    updated = _re.sub(r"(?i)\bmaxi[\s-]+dress(?:es)?\b|\bdress(?:es)?\b", "Abaya", val).strip()
                    if "abaya" not in updated.lower():
                        updated = f"{updated} Abaya".strip()
                parsed[field] = updated

    if isinstance(parsed.get("tags"), list):
        new_tags: list[str] = []
        seen_t: set[str] = set()
        drop_tags = {"maxi", "maxi dress", "dress", "dresses", "casual", "שמלה", "מקסי", "שמלת מקסי"}
        for t in parsed["tags"]:
            t_str = str(t).strip()
            if not t_str or t_str.lower() in drop_tags:
                continue
            if t_str.lower() not in seen_t:
                seen_t.add(t_str.lower())
                new_tags.append(t_str)
        extra_tags = ["עבאיה", "מסורתי", "צנוע", "איסלאמית"] if is_he_local else ["abaya", "traditional", "modest", "islamic"]
        for et in extra_tags:
            if et.lower() not in seen_t:
                seen_t.add(et.lower())
                new_tags.insert(0, et)
        parsed["tags"] = new_tags[:6]
    return parsed


def harmonize_traditional_islamic_outfit(
    analyses: list[dict[str, Any]],
    *,
    language: str | None = None,
    islamic_outfit_hint: bool = False,
) -> list[dict[str, Any]]:
    """Treat an outfit image containing traditional Islamic attire (e.g. Hijab + Abaya)
    as a traditional image: assign `dress_code='traditional'` and `tradition='Islamic'`
    to clothing items in the outfit, and promote mislabeled modest full-coverage
    Maxi Dresses in that outfit to Abaya.
    """
    valid_items = [it for it in analyses if isinstance(it, dict) and it.get("is_clothing") is not False]
    if not valid_items:
        return analyses

    has_islamic_item = any(
        _is_islamic_attire_item(it) or str(it.get("tradition") or "").strip().lower() in ("islamic", "אסלאמית", "איסלאמית", "إسلامية")
        for it in valid_items
    )
    if not has_islamic_item and not islamic_outfit_hint:
        return analyses

    for it in valid_items:
        comb_txt = f"{it.get('name', '')} {it.get('title', '')} {it.get('caption', '')}".lower()
        is_he_local = ((language or "").lower() in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_txt)
        if has_islamic_item and _is_modest_abaya_candidate(it, require_islamic_context=True):
            _upgrade_maxi_dress_to_abaya(it, language=language)
        elif not has_islamic_item and islamic_outfit_hint and _is_modest_abaya_candidate(it, require_islamic_context=True):
            _upgrade_maxi_dress_to_abaya(it, language=language)
        if has_islamic_item:
            it["dress_code"] = "traditional"
            it["tradition"] = "איסלאמית" if is_he_local else "Islamic"

    return analyses


def _coerce_enums(
    parsed: dict[str, Any],
    user_gender: str | None = None,
    *,
    model_gender: str | None = None,
    language: str | None = None,
) -> dict[str, Any]:
    """Best-effort coercion of AI-returned enum values.

    * Unknown / empty values are defaulted to sensible fallbacks rather than
      dropped, so the user never sees empty dashes ("—").
    * ``state`` defaults to ``used``; the user can flip to ``new`` in the form.
    * ``gender`` defaults to user's profile gender if unrecognized, else 'unisex'.
    """
    _sanitize_sleeve_and_cut_for_non_tops(parsed)
    _sanitize_sandals_and_footwear(parsed)
    _sanitize_sweatpants_and_trainer(parsed)
    _sanitize_hoodie_and_sweatshirts(parsed)
    _sanitize_tshirt_and_tops(parsed)

    norm_user = resolve_garment_gender(user_gender)
    norm_model = resolve_garment_gender(model_gender) or resolve_garment_gender(parsed.get("model_gender"))
    cat_lower = str(parsed.get("category") or "").strip().lower()
    sub_lower = str(parsed.get("sub_category") or "").strip().lower()
    itype_lower = str(parsed.get("item_type") or "").strip().lower()
    raw_g = str(parsed.get("gender") or "").strip().lower()
    g_val = _GENDER_ALIASES.get(raw_g, raw_g)
    full_text_enum = f"{parsed.get('name', '')} {parsed.get('title', '')} {parsed.get('caption', '')}".lower()

    # Discard non-clothing objects misclassified as garments/accessories (water bottles, cups, phones)
    full_combined = f"{full_text_enum} {sub_lower} {itype_lower}".lower()
    if any(w in full_combined for w in (
        "water bottle", "plastic bottle", "bottle", "disposable bottle", "water flask", "flask",
        "tumbler", "drink cup", "beverage", "thermos", "drinking glass", "coffee mug", "coffee cup",
        "smartphone", "cell phone", "mobile phone", "telephone", "iphone", "android phone",
    )):
        parsed["is_clothing"] = False
        parsed["category"] = "Accessories"
        parsed["sub_category"] = "non-clothing"
        parsed["item_type"] = "non-clothing"
        parsed["title"] = "Non-clothing item"
        sub_lower = "non-clothing"
        itype_lower = "non-clothing"

    # Chinos vs Jeans: Chinos are specifically cotton twill chinos, NEVER generic trousers
    has_twill = any(w in full_combined for w in ("twill", "cotton twill", "chino", "chinos", "צ'ינו"))
    is_denim = "denim" in full_combined or "5-pocket" in full_combined or "rivet" in full_combined
    is_chinos = (
        any(w in full_combined for w in ("chino", "chinos", "צ'ינו"))
        or (has_twill and not is_denim)
    )
    if is_chinos:
        parsed["sub_category"] = "Pants"
        if itype_lower in ("straight jeans", "skinny jeans", "jeans", "pants", "garment") or "jean" in itype_lower:
            parsed["item_type"] = "Chinos"
            itype_lower = "chinos"
        sub_lower = "pants"
        import re as _re
        for key in ("name", "title"):
            if parsed.get(key) and "jean" in str(parsed[key]).lower():
                parsed[key] = _re.sub(r"(?i)\bjeans?\b", "Chinos", str(parsed[key])).strip()

    _sanitize_sleeve_and_cut_for_non_tops(parsed)
    _sanitize_sandals_and_footwear(parsed)
    _sanitize_sweatpants_and_trainer(parsed)
    _sanitize_hoodie_and_sweatshirts(parsed)
    cat_lower = str(parsed.get("category") or "").strip().lower()
    sub_lower = str(parsed.get("sub_category") or "").strip().lower()
    itype_lower = str(parsed.get("item_type") or "").strip().lower()

    pat_val = (parsed.get("pattern") or "").strip().lower()
    item_display_name = parsed.get("name") or parsed.get("title")
    is_fem_cut = is_distinctly_feminine_garment(cat_lower, sub_lower, itype_lower, name=item_display_name, full_text=full_text_enum, pattern=pat_val)
    is_masc_cut = is_distinctly_masculine_garment(cat_lower, sub_lower, itype_lower, name=item_display_name, full_text=full_text_enum)
    is_unisex_cut = is_distinctly_unisex_garment(cat_lower, sub_lower, itype_lower, name=item_display_name, full_text=full_text_enum, pattern=pat_val)

    # Feminine tops with floral prints or feminine cuts should NEVER be "Tailored Shirts"
    if is_fem_cut or parsed.get("gender") == "women" or any(w in full_text_enum for w in ("floral", "flower", "פרח", "blouse", "בלוזה")):
        if sub_lower in ("tailored shirts", "tailored shirt", "tailored_shirts", "tailored_shirt"):
            parsed["sub_category"] = "Blouse"
            sub_lower = "blouse"
        if itype_lower in ("tailored shirts", "tailored shirt", "crew-neck t-shi", "crew-neck t-shirt", "crew neck t-shirt") and any(w in full_text_enum for w in ("floral", "flower", "פרח")):
            parsed["item_type"] = "Floral Print Blouse" if "blouse" in full_text_enum else "Floral Print Short-Sleeve Top"
            itype_lower = parsed["item_type"].lower()

    if itype_lower.endswith("-shi") or itype_lower.endswith(" t-shi"):
        parsed["item_type"] = parsed["item_type"].replace("-shi", "-Shirt").replace(" t-shi", " T-Shirt")
        itype_lower = parsed["item_type"].lower()

    # Strict 3-step gender determination hierarchy:
    # 1. Human Model Gender: If an identifiable human model is detected in the photo, align with the model's gender.
    # 2. Garment Criteria (Singlet analysis): If no model (flat lay, hanger, product), analyze garment silhouette, cut, pattern, and LLM vision prediction.
    # 3. Uncertain basics: If the garment is a neutral basic without clear gender cues, fall back to user's profile gender.
    # RULE: NEVER use a default gender; NEVER default to "men".
    if norm_model in ("men", "women"):
        parsed["gender"] = norm_model
        if norm_model == "men":
            if sub_lower == "blouse":
                parsed["sub_category"] = "Shirt"
            if itype_lower in ("cap-sleeve blouse", "casual blouse", "blouse"):
                parsed["item_type"] = "Short-Sleeve Shirt" if ("summer" in full_text_enum or "short" in full_text_enum) else "Button-Down Shirt"
    elif is_fem_cut:
        parsed["gender"] = "women"
    elif is_masc_cut:
        parsed["gender"] = "men"
    elif is_unisex_cut or g_val == "unisex":
        parsed["gender"] = "unisex"
    elif g_val == "kids":
        parsed["gender"] = "kids"
    elif norm_user in ("men", "women"):
        # Anchor uncertain/neutral basics without clear gender cues to user's profile gender
        parsed["gender"] = norm_user
    elif g_val in ("women", "men"):
        # Honor model's visual prediction when no user profile gender
        parsed["gender"] = g_val
    elif g_val in _VALID_GENDER:
        parsed["gender"] = g_val
    else:
        parsed["gender"] = "unisex"

    from .wearable_taxonomy import has_specific_hijab_keyword
    if has_specific_hijab_keyword(f"{sub_lower} {itype_lower} {full_text_enum}"):
        parsed["gender"] = "women"

    if _is_modest_abaya_candidate(parsed, require_islamic_context=False):
        _upgrade_maxi_dress_to_abaya(parsed, language=language)
    inferred_dc = _infer_garment_dress_code(parsed)
    parsed["dress_code"] = inferred_dc if inferred_dc in _VALID_DRESS_CODE else "casual"
    parsed["fit"] = _infer_garment_fit(parsed)
    if _is_islamic_attire_item(parsed):
        parsed["dress_code"] = "traditional"
        inferred_trad = _infer_cultural_tradition(parsed, language=language)
        if inferred_trad:
            parsed["tradition"] = inferred_trad
    elif not parsed.get("tradition") and parsed.get("dress_code") == "traditional":
        inferred_trad = _infer_cultural_tradition(parsed, language=language)
        if inferred_trad:
            parsed["tradition"] = inferred_trad

    if parsed.get("caption"):
        parsed["caption"] = _clean_truncated_caption(parsed["caption"])
    _coerce_enum_field(
        parsed, "condition", _VALID_CONDITION, aliases=_CONDITION_ALIASES, default="good"
    )
    s = _norm_str(parsed.get("state"))
    parsed["state"] = s if s in _VALID_STATE else "used"
    _coerce_enum_field(
        parsed, "quality", _VALID_QUALITY, aliases=_QUALITY_ALIASES, default="mid"
    )
    _coerce_enum_field(
        parsed, "pattern", _VALID_PATTERN, aliases=_PATTERN_ALIASES, default="solid"
    )
    _coerce_seasons(parsed)
    eff_lang = language or parsed.get("language")
    if parsed.get("colors"):
        parsed["colors"] = normalize_weighted_tags(parsed["colors"], is_color=True, language=eff_lang)
    if parsed.get("fabric_materials"):
        parsed["fabric_materials"] = normalize_weighted_tags(parsed["fabric_materials"])
    _sanitize_footwear_anatomy(parsed)
    _sanitize_garment_anatomy(parsed)
    return parsed


# ---------------------------------------------------------------------------
# Patch M21 (May 2026) — SegFormer-anchored category enforcement.
# ---------------------------------------------------------------------------
# SegFormer (``clothing_parser.parse_garments``) returns a per-pixel
# garment classification that we use to crop the source photo into
# per-garment images. The internal category it assigns (top, bottom,
# dress, footwear, accessory, headwear) is HIGHLY reliable on the
# pixels it claims — it's trained on the ATR clothes-parsing dataset
# and rarely confuses pant-leg pixels for a coat sleeve at the mask
# level.
#
# Gemini, on the other hand, is a free-form vision LLM that classifies
# the WHOLE CROP. When a bbox is loose and a sliver of an adjacent
# garment leaks in (e.g. coat tails over pants), Gemini can be lured
# into mis-labeling. Real example from the May 2026 closet test:
# pants crop with charcoal coat tails leaking into the top edge →
# Gemini returned ``{"category": "Outerwear", "sub_category":
# "Overcoat"}`` → user saw a "Charcoal Overcoat" card in their closet
# that was actually pants.
#
# Fix: anchor Gemini's ``category`` to the SegFormer ``kind``. For
# unambiguous SegFormer kinds (bottom, dress, footwear, accessory,
# headwear) we REJECT any Gemini category outside the compatible set
# and overwrite it. For ambiguous kinds (``top`` — could legitimately
# be Top or Outerwear) we leave Gemini's classification alone so it
# can still distinguish a t-shirt from a parka.
#
# Two-layer defence:
#   1. PROMPT HINT — every batched Gemini call now embeds the per-
#      crop SegFormer kind in the system prompt so the model has the
#      hint up-front. Cheaper than overriding; usually enough.
#   2. POST-VALIDATION — applied after _coerce_enums on every analysis
#      coming back from Gemini, regardless of which path produced it.
#      Catches the cases where Gemini ignored the hint.

# Internal SegFormer kind → set of acceptable Gemini ``category`` values
# (case-insensitive match). Any Gemini answer OUTSIDE this set is
# treated as an error and overridden.
_SEGFORMER_KIND_TO_ALLOWED_CATEGORIES: dict[str, set[str]] = {
    # SegFormer's "top" covers shirts, tees, blouses, sweaters.
    "top": {"top", "outerwear", "base layer", "mid layer", "outer layer / shell", "outer layer"},
    # SegFormer fashion's "outerwear" covers jackets, coats, cardigans, capes.
    "outerwear": {"outerwear", "top", "mid layer", "outer layer / shell", "outer layer", "base layer"},
    # SegFormer's "bottom" covers pants / skirts / shorts / tights — unambiguous.
    "bottom": {"bottom"},
    # SegFormer's "dress" ATR dataset class has no outerwear/coat class, so long
    # coats/trench/dusters are also segmented as dress. We allow Outerwear and Full Body.
    "dress": {"full body", "dress", "outerwear", "outer layer / shell", "outer layer", "mid layer"},
    "footwear": {"footwear"},
    "accessory": {"accessories", "accessory"},
    "headwear": {"accessories", "accessory"},
    "hijab": {"accessories", "accessory"},
    "bag": {"accessories", "accessory"},
}

# When we have to overwrite a bad Gemini answer, what should the
# canonical ``category`` value be? Same rule as a human reading the
# SegFormer kind: if SegFormer said "bottom", set category="Bottom".
_SEGFORMER_KIND_TO_DEFAULT_CATEGORY: dict[str, str] = {
    "outerwear": "Outerwear",
    "top": "Top",
    "bottom": "Bottom",
    "dress": "Full Body",
    "footwear": "Footwear",
    "accessory": "Accessories",
    "headwear": "Accessories",
    "hijab": "Accessories",
    "bag": "Accessories",
}

# Human-readable label injected into the Gemini system prompt as a
# hint. Phrased as the *category the user would expect on the closet
# card*, not the raw SegFormer label, so Gemini interprets it in the
# same vocabulary as its ``category`` field.
_SEGFORMER_KIND_HUMAN_LABEL: dict[str, str] = {
    "outerwear": "Outerwear (jacket / coat / cardigan / blazer)",
    "top": "Top (shirt / t-shirt / sweater / top)",
    "bottom": "Bottom (pants / skirt / shorts)",
    "dress": "Outerwear (coat / trench / jacket) or Full Body (dress / jumpsuit)",
    "footwear": "Footwear (shoes / boots / sneakers)",
    "accessory": "Accessories (belt / gloves / scarf / sunglasses / bag)",
    "headwear": "Accessories (hat / cap / beanie)",
    "bag": "Accessories (bag / handbag / tote / basket)",
}


_APPAREL_KEYWORDS_BY_LANG: dict[str, set[str]] = {
    "en": {
        "cardigan", "sweater", "knit", "knitwear", "pullover", "jumper", "shirt",
        "t-shirt", "top", "blouse", "hoodie", "jacket", "coat", "pants", "jeans",
        "trousers", "shorts", "skirt", "dress", "tank", "vest", "sweatshirt",
    },
    "he": {
        "קרדיגן", "סוודר", "סריג", "חולצה", "גופיה", "שמלה", "חצאית", "מכנסיים",
        "מכנס", "ג'ינס", "גקט", "ג'קט", "מעיל", "סווטשירט", "סריגים", "חולצות", "שורט",
    },
    "ar": {
        "كارديجان", "كارديغان", "سترة", "سويتر", "قميص", "بلوزة", "كنزة", "فستان",
        "تنورة", "بنطال", "بنطلون", "جينز", "معطف", "جاكيت", "هودي", "شورت", "توب",
    },
    "de": {
        "strickjacke", "pullover", "pulli", "hemd", "bluse", "t-shirt", "jacke",
        "mantel", "hose", "jeans", "rock", "kleid", "weste", "kapuzenpullover", "oberteil",
    },
    "es": {
        "cárdigan", "cardigan", "suéter", "sueter", "jersey", "camisa", "camiseta",
        "blusa", "chaqueta", "abrigo", "pantalón", "pantalon", "pantalones",
        "vaqueros", "jeans", "falda", "vestido", "chaleco", "sudadera",
    },
    "fr": {
        "cardigan", "gilet", "pull", "chandail", "chemise", "chemisier", "t-shirt",
        "veste", "manteau", "pantalon", "jean", "jupe", "robe", "sweat", "haut",
    },
    "hi": {
        "कार्डिगन", "स्वेटर", "कमीज़", "शर्ट", "ब्लाउज", "जैकेट", "कोट", "पैंट",
        "पतलून", "जींस", "स्कर्ट", "पोशाक", "कुर्ता", "टॉप",
    },
    "it": {
        "cardigan", "maglione", "maglia", "camicia", "camicetta", "maglietta",
        "giacca", "cappotto", "pantaloni", "jeans", "gonna", "vestito", "abito", "felpa",
    },
    "ja": {
        "カーディガン", "セーター", "ニット", "シャツ", "ブラウス", "ジャケット",
        "コート", "パンツ", "ズボン", "ジーンズ", "スカート", "ワンピース", "ドレス", "トップス", "パーカー",
    },
    "nl": {
        "vest", "trui", "cardigan", "overhemd", "hemd", "blouse", "jas", "mantel",
        "broek", "spijkerbroek", "rok", "jurk", "sweatshirt",
    },
    "pt": {
        "cardigã", "cardigan", "suéter", "camisa", "blusa", "camiseta", "jaqueta",
        "casaco", "calça", "calças", "jeans", "saia", "vestido", "moletom", "colete",
    },
    "ru": {
        "кардиган", "свитер", "джемпер", "кофта", "рубашка", "блузка", "футболка",
        "куртка", "пальто", "брюки", "штаны", "джинсы", "юбка", "платье", "толстовка", "худи",
    },
    "zh": {
        "开衫", "毛衣", "针织衫", "衬衫", "t恤", "短袖", "外套", "大衣", "裤子",
        "牛仔裤", "裙子", "连衣裙", "卫衣", "背心", "上衣",
    },
}

_ALL_APPAREL_KEYWORDS: set[str] = {
    kw for kw_set in _APPAREL_KEYWORDS_BY_LANG.values() for kw in kw_set
}

_BAG_DETECTION_TERMS: set[str] = {
    # en
    "bag", "handbag", "tote", "basket", "crossbody", "shoulder bag", "backpack", "clutch", "wicker bag", "basket bag",
    # he
    "תיק", "תיק יד", "סל קש", "תיק סל", "תרמיל", "קלאץ",
    # ar
    "حقيبة", "حقيبه", "شنطة", "شنطه", "سلة قش", "حقيبة يد", "كلاتش",
    # de
    "tasche", "handtasche", "korbtasche", "umhängetasche", "rucksack", "beuteltasche",
    # es
    "bolso", "bolsa", "capazo", "cesta", "cartera", "mochila", "bandolera",
    # fr
    "sac", "sac à main", "sac a main", "panier", "cabas", "sacoche", "sac à dos", "sac a dos", "pochette",
    # hi
    "बैग", "थैला", "हैंडबैग", "टोकरी बैग", "झोला", "पर्स",
    # it
    "borsa", "borsetta", "borsa a cesto", "cestino", "zaino",
    # ja
    "バッグ", "ハンドバッグ", "かごバッグ", "カゴバッグ", "トートバッグ", "リュック",
    # nl
    "tas", "handtas", "mandtas", "korftas", "rugzak", "schoudertas",
    # pt
    "bolsa", "bolsa de palha", "cesto", "mochila", "bolsa de mão", "bolsa de mao", "carteira",
    # ru
    "сумка", "сумочка", "плетеная сумка", "корзина", "рюкзак",
    # zh
    "包", "手提包", "草编包", "菜篮子包", "单肩包", "背包", "手拿包",
}

_STRAW_DETECTION_TERMS: set[str] = {
    # en
    "straw", "wicker", "basket", "woven", "raffia", "rattan", "cane", "beige",
    # he
    "קש", "סל", "קלוע", "בז'", "בז", "ראפיה", "קש קלוע",
    # ar
    "قش", "سلة", "سله", "مغزول", "منسوج", "بيج", "خيزران", "رافيا",
    # de
    "stroh", "korb", "geflochten", "bast", "rattan", "beige",
    # es
    "paja", "cesta", "capazo", "mimbre", "trenzado", "tejido", "rafia", "beige",
    # fr
    "paille", "panier", "osier", "tressé", "tresse", "raphia", "rotin", "beige",
    # hi
    "पुआल", "टोकरी", "बुना हुआ", "रतन", "बेज",
    # it
    "paglia", "cesto", "cestino", "intrecciato", "vimini", "rafia", "beige",
    # ja
    "ストロー", "かご", "カゴ", "編み", "ラフィア", "籐", "ベージュ",
    # nl
    "stro", "mand", "korf", "geweven", "riet", "rotan", "beige",
    # pt
    "palha", "cesto", "vime", "trançado", "trancado", "ráfia", "rafia", "bege",
    # ru
    "солома", "соломенная", "корзина", "плетеная", "плетеный", "рафия", "ротанг", "бежевый",
    # zh
    "草编", "竹编", "藤编", "编织", "草", "篮子", "米色", "拉菲草",
}

_LOCALIZED_BAG_ATTRS: dict[str, dict[str, Any]] = {
    "en": {
        "basket_name": "Textured Basket Bag",
        "basket_item_type": "Basket Bag",
        "basket_caption": "An elegant woven basket bag crafted with natural texture, adding effortless sophistication to the outfit.",
        "bag_name": "Classic Handbag",
        "bag_item_type": "Handbag",
        "bag_caption": "An elegant handbag crafted with clean lines, perfect for everyday styling.",
        "straw_material": "Straw",
        "leather_material": "Leather",
    },
    "he": {
        "basket_name": "תיק סל קש",
        "basket_item_type": "תיק סל קש",
        "basket_caption": "תיק סל קש מעוצב בעל מרקם טבעי ואיכותי להשלמת המראה.",
        "bag_name": "תיק יד מעוצב",
        "bag_item_type": "תיק יד",
        "bag_caption": "תיק מעוצב ואלגנטי להשלמת המראה היומיומי.",
        "straw_material": "קש",
        "leather_material": "עור",
    },
    "ar": {
        "basket_name": "حقيبة سلة قش",
        "basket_item_type": "حقيبة سلة قش",
        "basket_caption": "حقيبة سلة قش أنيقة منسوجة بلمسة طبيعية تضفي جاذبية راقية على الإطلالة.",
        "bag_name": "حقيبة يد كلاسيكية",
        "bag_item_type": "حقيبة يد",
        "bag_caption": "حقيبة يد أنيقة بخطوط متقنة، مثالية للإطلالات اليومية الراقية.",
        "straw_material": "قش",
        "leather_material": "جلد",
    },
    "de": {
        "basket_name": "Geflochtene Korbtasche",
        "basket_item_type": "Korbtasche",
        "basket_caption": "Eine elegante geflochtene Korbtasche mit natürlicher Textur, die dem Outfit mühelose Raffinesse verleiht.",
        "bag_name": "Klassische Handtasche",
        "bag_item_type": "Handtasche",
        "bag_caption": "Eine elegante Handtasche mit klaren Linien, perfekt für das tägliche Styling.",
        "straw_material": "Stroh",
        "leather_material": "Leder",
    },
    "es": {
        "basket_name": "Capazo Tejido",
        "basket_item_type": "Capazo",
        "basket_caption": "Un elegante capazo tejido con textura natural que aporta sofisticación sin esfuerzo al atuendo.",
        "bag_name": "Bolso Clásico",
        "bag_item_type": "Bolso de mano",
        "bag_caption": "Un bolso elegante de líneas limpias, perfecto para el estilo diario.",
        "straw_material": "Paja",
        "leather_material": "Cuero",
    },
    "fr": {
        "basket_name": "Sac Panier Tressé",
        "basket_item_type": "Sac panier",
        "basket_caption": "Un élégant sac panier tressé à la texture naturelle, apportant une touche de sophistication à la tenue.",
        "bag_name": "Sac à Main Classique",
        "bag_item_type": "Sac à main",
        "bag_caption": "Un sac élégant aux lignes épurées, idéal pour le style quotidien.",
        "straw_material": "Paille",
        "leather_material": "Cuir",
    },
    "hi": {
        "basket_name": "बुना हुआ बास्केट बैग",
        "basket_item_type": "बास्केट बैग",
        "basket_caption": "प्राकृतिक बनावट से तैयार किया गया सुरुचिपूर्ण बुना हुआ बास्केट बैग, जो परिधान में सहज आकर्षण जोड़ता है।",
        "bag_name": "क्लासिक हैंडबैग",
        "bag_item_type": "हैंडबैग",
        "bag_caption": "साफ रेखाओं और सुरुचिपूर्ण डिज़ाइन वाला हैंडबैग, दैनिक स्टाइलिंग के लिए उत्तम।",
        "straw_material": "पुआल",
        "leather_material": "चमड़ा",
    },
    "it": {
        "basket_name": "Borsa a Cesto Intrecciata",
        "basket_item_type": "Borsa a cesto",
        "basket_caption": "Un'elegante borsa a cesto intrecciata con trama naturale, che dona raffinatezza al look.",
        "bag_name": "Borsa a Mano Classica",
        "bag_item_type": "Borsa a mano",
        "bag_caption": "Un'elegante borsa a mano dalle linee pulite, ideale per lo stile quotidiano.",
        "straw_material": "Paglia",
        "leather_material": "Pelle",
    },
    "ja": {
        "basket_name": "編み込みかごバッグ",
        "basket_item_type": "かごバッグ",
        "basket_caption": "自然な風合いの美しい編み込みかごバッグ。コーディネートに洗練された魅力を添えます。",
        "bag_name": "クラシックハンドバッグ",
        "bag_item_type": "ハンドバッグ",
        "bag_caption": "すっきりとしたラインが美しいエレガントなハンドバッグ。普段のスタイリングに最適です。",
        "straw_material": "ストロー",
        "leather_material": "レザー",
    },
    "nl": {
        "basket_name": "Geweven Mandtas",
        "basket_item_type": "Mandtas",
        "basket_caption": "Een elegante geweven mandtas met natuurlijke textuur die een verfijnde touch geeft aan de outfit.",
        "bag_name": "Klassieke Handtas",
        "bag_item_type": "Handtas",
        "bag_caption": "Een stijlvolle handtas met strakke lijnen, perfect voor dagelijkse styling.",
        "straw_material": "Stro",
        "leather_material": "Leer",
    },
    "pt": {
        "basket_name": "Bolsa de Palha Trançada",
        "basket_item_type": "Bolsa de palha",
        "basket_caption": "Uma elegante bolsa de palha trançada com textura natural, trazendo sofisticação sem esforço ao visual.",
        "bag_name": "Bolsa de Mão Clássica",
        "bag_item_type": "Bolsa de mão",
        "bag_caption": "Uma bolsa elegante com linhas limpas, perfeita para o estilo diário.",
        "straw_material": "Palha",
        "leather_material": "Couro",
    },
    "ru": {
        "basket_name": "Плетеная сумка-корзина",
        "basket_item_type": "Сумка-корзина",
        "basket_caption": "Элегантная плетеная сумка-корзина с естественной текстурой, придающая образу непринужденный шарм.",
        "bag_name": "Классическая сумка",
        "bag_item_type": "Сумка",
        "bag_caption": "Изящная сумка с чистыми линиями, идеально подходящая для повседневного стиля.",
        "straw_material": "Солома",
        "leather_material": "Кожа",
    },
    "zh": {
        "basket_name": "编织草编包",
        "basket_item_type": "草编包",
        "basket_caption": "优雅的天然编织草编包，质感自然，为整体穿搭增添从容精致之感。",
        "bag_name": "经典手提包",
        "bag_item_type": "手提包",
        "bag_caption": "线条简约利落的优雅手提包，百搭于日常各种造型。",
        "straw_material": "草编",
        "leather_material": "皮革",
    },
}


def _detect_language(text: str, explicit_language: str | None = None) -> str:
    """Resolve ISO 639-1 code among the 13 supported DressApp languages."""
    if explicit_language:
        norm = str(explicit_language).strip().lower().replace("_", "-").split("-")[0]
        if norm in _LOCALIZED_BAG_ATTRS:
            return norm
    # Script-based heuristics if explicit_language is missing or fallback
    if any("\u0590" <= ch <= "\u05ea" for ch in text):
        return "he"
    if any("\u0600" <= ch <= "\u06ff" for ch in text):
        return "ar"
    if any("\u0400" <= ch <= "\u04ff" for ch in text):
        return "ru"
    if any("\u3040" <= ch <= "\u30ff" or "\u31f0" <= ch <= "\u31ff" for ch in text):
        return "ja"
    if any("\u4e00" <= ch <= "\u9fff" for ch in text):
        return "zh"
    if any("\u0900" <= ch <= "\u097f" for ch in text):
        return "hi"
    return "en"


def _sanitize_bag_or_accessory(
    analysis: dict[str, Any],
    *,
    label: str | None = None,
    kind: str | None = None,
    language: str | None = None,
) -> None:
    """Purge misplaced apparel keywords (cardigan, sweater, shirt, etc.) from bags and accessories across 13 languages."""
    import re as _re
    curr_name = str(analysis.get("name") or "").strip()
    curr_title = str(analysis.get("title") or "").strip()
    curr_cap = str(analysis.get("caption") or "").strip()
    sub = str(analysis.get("sub_category") or "").strip()
    itype = str(analysis.get("item_type") or "").strip()

    combined = f"{curr_name} {curr_title} {curr_cap} {sub} {itype}".lower()
    lbl_low = (label or "").lower()
    kind_low = (kind or "").lower()

    if analysis.get("is_clothing") is False or any(w in combined for w in ("bottle", "water bottle", "flask", "tumbler", "cup", "phone", "smartphone", "non-clothing", "non_clothing")):
        return

    # Determine if this item is a bag / handbag / basket
    is_bag = (
        kind_low == "bag"
        or "bag" in lbl_low
        or any(term in lbl_low for term in _BAG_DETECTION_TERMS)
        or any(term in sub.lower() for term in _BAG_DETECTION_TERMS)
        or any(term in itype.lower() for term in _BAG_DETECTION_TERMS)
        or any(term in combined for term in _BAG_DETECTION_TERMS)
    )

    # Check whether contaminated with any apparel keywords or luggage/suitcase cover terms
    has_apparel = False
    for lang_code, kw_set in _APPAREL_KEYWORDS_BY_LANG.items():
        if lang_code in ("zh", "ja"):
            if any(w in combined for w in kw_set):
                has_apparel = True
                break
        else:
            if any(_re.search(rf"(?:\b|_){_re.escape(w)}(?:\b|_)", combined) for w in kw_set):
                has_apparel = True
                break
            if any(w in sub.lower() or w in itype.lower() for w in kw_set):
                has_apparel = True
                break

    has_luggage_cover = any(w in combined for w in (
        "כיסוי מזוודה", "כיסוי למזוודה", "מזוודה", "מזוודות", "suitcase cover", "luggage cover", "suitcase", "luggage"
    )) and not any(w in combined for w in ("עליונית", "cover-up", "cover up"))

    if is_bag and (has_apparel or has_luggage_cover or sub.lower() in _ALL_APPAREL_KEYWORDS or itype.lower() in _ALL_APPAREL_KEYWORDS):
        lang = _detect_language(combined, explicit_language=language)
        attrs = _LOCALIZED_BAG_ATTRS.get(lang, _LOCALIZED_BAG_ATTRS["en"])
        is_straw = any(term in combined for term in _STRAW_DETECTION_TERMS)

        analysis["category"] = "Accessories"
        analysis["sub_category"] = "Bag"

        if is_straw:
            name = attrs["basket_name"]
            analysis["item_type"] = attrs["basket_item_type"]
            analysis["caption"] = attrs["basket_caption"]
            analysis["fabric_materials"] = [
                {"name": attrs["straw_material"], "pct": 80},
                {"name": attrs["leather_material"], "pct": 20},
            ]
        else:
            name = attrs["bag_name"]
            analysis["item_type"] = attrs["bag_item_type"]
            analysis["caption"] = attrs["bag_caption"]

        analysis["name"] = name
        analysis["title"] = name

        # Purge apparel contamination from tags if present
        if isinstance(analysis.get("tags"), list):
            sanitized_tags = []
            for t in analysis["tags"]:
                t_str = str(t).strip().lower()
                if not any(w in t_str for w in _ALL_APPAREL_KEYWORDS):
                    sanitized_tags.append(t)
            analysis["tags"] = sanitized_tags

        analysis["_subcategory_overridden_by"] = "segformer-bag-apparel-purged"
        logger.warning(
            "garment_vision: Sanitized bag naming/caption from apparel contamination (lang=%s). New name=%r, sub_category=%r",
            lang, analysis["name"], analysis["sub_category"],
        )


def _enforce_segformer_category(
    analysis: dict[str, Any] | None,
    *,
    segformer_kind: str | None,
    label: str | None = None,
    is_single_item: bool = False,
    language: str | None = None,
) -> dict[str, Any] | None:
    """Anchor Gemini's category classification to the SegFormer kind.

    Mutates and returns ``analysis``. If SegFormer's kind is in the
    enforcement table AND Gemini's category is outside the allowed
    set, we:

    * Overwrite ``analysis["category"]`` with the table default.
    * Clear ``analysis["sub_category"]`` so a stale value like
      "Overcoat" doesn't survive on a now-"Bottom" item — the user
      can re-name in /closet if needed; better an empty sub_category
      than a wrong one.
    * Stamp ``analysis["_category_overridden_by"] = "segformer"`` for
      triage / observability.
    * Log a WARNING with before/after.

    For ambiguous kinds (``top``) we leave Gemini alone — both Top
    and Outerwear are legitimate matches for a SegFormer "top" mask.

    Idempotent: calling on an already-correct or already-overridden
    analysis is a no-op.
    """
    if not isinstance(analysis, dict):
        return analysis
    from .wearable_taxonomy import (
        has_glove_keyword,
        has_headscarf_hijab_keyword,
        has_specific_hijab_keyword,
        _rescue_misflagged_wearable,
    )
    _rescue_misflagged_wearable(analysis, language=language)
    if analysis.get("is_clothing") is False:
        return analysis
    if (analysis.get("sub_category") or "").strip().lower() in ("non-clothing", "non_clothing"):
        return analysis
    if "non-clothing" in str(analysis.get("title") or "").lower():
        return analysis
    if not segformer_kind:
        _normalize_hijab_headwear_fields(analysis, language=language, label=label, kind=segformer_kind)
        return analysis
    kind = segformer_kind.strip().lower()
    lbl_low = (label or "").lower()
    comb_txt = f"{analysis.get('name', '')} {analysis.get('title', '')} {analysis.get('caption', '')} {analysis.get('sub_category', '')} {analysis.get('item_type', '')}".lower()
    if _normalize_hijab_headwear_fields(analysis, language=language, label=label, kind=kind):
        _sanitize_cross_category_contamination(analysis, language=language)
        return analysis
    is_paired_upper_tunic = (
        kind == "top"
        and not is_single_item
        and any(w in comb_txt for w in ("kaftan", "caftan", "kurta", "kurti", "tunic", "קורטה", "קפטן", "טוניקה"))
    )
    is_jumpsuit_full = any(w in comb_txt for w in ("jumpsuit", "romper"))
    if is_jumpsuit_full:
        analysis["category"] = "Full Body"
        return analysis

    is_cultural_full = (
        not is_paired_upper_tunic
        and kind != "headwear"
        and "hijab" not in lbl_low
        and any(w in comb_txt for w in ("abaya", "kaftan", "caftan", "jalabiya", "galabiya", "djellaba", "thobe", "kandura", "עבאיה", "גלבייה", "ג'לביה", "عباية", "جلابية"))
    )
    if is_cultural_full:
        analysis["category"] = "Full Body"
        analysis["dress_code"] = "traditional"
        is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_txt)
        analysis["tradition"] = _infer_cultural_tradition(analysis, language=language) or ("איסלאמית" if is_he_local else "Islamic")
        return analysis

    lbl_low = (label or "").lower()
    is_sherwani_or_achkan = (
        any(w in comb_txt for w in ("sherwani", "achkan", "bandhgala", "nehru jacket", "שרוואני", "אצ'קאן", "בנדגאלה", "ז'קט נהרו"))
        or any(w in lbl_low for w in ("sherwani", "achkan", "bandhgala", "nehru"))
    )
    if is_sherwani_or_achkan:
        analysis["category"] = "Outerwear"
        is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_txt)
        is_achkan_term = any(w in comb_txt for w in ("achkan", "אצ'קאן")) or "achkan" in lbl_low
        canon_term = ("אצ'קאן" if is_achkan_term else "שרוואני") if is_he_local else ("Achkan" if is_achkan_term else "Sherwani")
        analysis["sub_category"] = canon_term
        analysis["item_type"] = canon_term
        analysis["dress_code"] = "traditional"
        analysis["tradition"] = "הודית" if is_he_local else "South Asian / Indian"
        col_str = ""
        colors = analysis.get("colors")
        if isinstance(colors, list) and colors:
            c0 = str(colors[0].get("name", "")).strip()
            if c0.lower() not in ("unknown", "other"):
                col_str = c0
        if is_he_local:
            if col_str.lower() in ("blue", "כחול", "כחולה"):
                col_he = "כחול"
            elif col_str.lower() in ("white", "לבן", "לבנה"):
                col_he = "לבן"
            elif col_str.lower() in ("black", "שחור", "שחורה"):
                col_he = "שחור"
            elif col_str:
                col_he = he_color_dict.get(col_str.lower(), col_str)
            else:
                col_he = ""
            new_name = f"{canon_term} {col_he}".strip() if col_he else canon_term
            analysis["name"] = new_name
            analysis["title"] = new_name
            analysis["caption"] = f"{new_name} אלגנטי ומלכותי בעיצוב מסורתי עם צווארון עומד."
        else:
            new_name = f"{col_str} {canon_term}".strip() if col_str else canon_term
            analysis["name"] = new_name
            analysis["title"] = new_name
            analysis["caption"] = f"Traditional {new_name.lower()} with structured mandarin collar and tailored button placket."
        analysis["_category_overridden_by"] = "segformer-sherwani"
        _sanitize_cross_category_contamination(analysis, language=language)
        return analysis

    is_kurta_or_tunic = (
        is_paired_upper_tunic
        or any(w in comb_txt for w in ("kurta", "guayabera", "thobe", "galabiya", "jalabiya", "קורטה", "ת'וב", "גלבייה"))
        or any(w in lbl_low for w in ("kurta", "guayabera", "thobe", "galabiya", "jalabiya", "tunic", "קורטה"))
    )
    if is_kurta_or_tunic:
        analysis["category"] = "Top"
        curr_cat_l = str(analysis.get("category") or "").strip().lower()
        curr_sub_l = str(analysis.get("sub_category") or "").strip().lower()
        curr_itype_l = str(analysis.get("item_type") or "").strip().lower()
        curr_name_l = str(analysis.get("name") or analysis.get("title") or "").strip().lower()

        # If LLM classified it as Outerwear / Coat / Jacket / Kaftan / מעיל, or if SegFormer detected Kurta, override to Kurta
        if (
            is_paired_upper_tunic
            or curr_cat_l in ("outerwear", "coat", "jacket", "full body", "dress")
            or curr_sub_l in ("coat", "jacket", "outerwear", "kaftan", "caftan", "tunic", "מעיל", "ז'קט", "קפטן")
            or any(w in curr_itype_l for w in ("coat", "jacket", "outerwear", "kaftan", "caftan", "מעיל", "ז'קט", "קפטן"))
            or any(w in curr_name_l for w in ("coat", "jacket", "kaftan", "caftan", "מעיל", "ז'קט", "קפטן"))
            or "kurta" in lbl_low
            or "kurta" in curr_sub_l
            or "קורטה" in curr_sub_l
        ):
            is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_txt)
            analysis["category"] = "Top"
            analysis["sub_category"] = "קורטה" if is_he_local else "Kurta"
            analysis["item_type"] = "קורטה" if is_he_local else "Kurta"
            analysis["dress_code"] = "traditional"
            analysis["tradition"] = "הודית" if is_he_local else "South Asian / Indian"
            col_str = ""
            colors = analysis.get("colors")
            if isinstance(colors, list) and colors:
                c0 = str(colors[0].get("name", "")).strip()
                if c0.lower() not in ("unknown", "other"):
                    col_str = c0
            if is_he_local:
                _fem_colors = {
                    "צהוב": "צהובה", "yellow": "צהובה",
                    "לבן": "לבנה", "white": "לבנה",
                    "שחור": "שחורה", "black": "שחורה",
                    "כחול": "כחולה", "blue": "כחולה",
                    "אדום": "אדומה", "red": "אדומה",
                    "ירוק": "ירוקה", "green": "ירוקה",
                    "חום": "חומה", "brown": "חומה",
                    "אפור": "אפורה", "grey": "אפורה", "gray": "אפורה",
                    "ורוד": "ורודה", "pink": "ורודה",
                    "כתום": "כתומה", "orange": "כתומה",
                    "סגול": "סגולה", "purple": "סגולה",
                    "זית": "זית", "olive": "זית",
                    "בז'": "בז'", "beige": "בז'",
                }
                col_he = _fem_colors.get(col_str.lower(), col_str)
                is_emb = "embroider" in comb_txt or "רקמ" in comb_txt or analysis.get("pattern") == "embroidered"
                desc_extra = " רקומה" if is_emb else ""
                new_name = f"קורטה {col_he}{desc_extra}".strip() if col_he else f"קורטה{desc_extra}"
                analysis["name"] = new_name
                analysis["title"] = new_name
                analysis["caption"] = f"{new_name} אלגנטית בעיצוב מסורתי ונוח."
            else:
                is_emb = "embroider" in comb_txt or analysis.get("pattern") == "embroidered"
                desc_extra = " Embroidered" if is_emb else ""
                new_name = f"{col_str}{desc_extra} Kurta".strip() if col_str else f"Traditional{desc_extra} Kurta"
                analysis["name"] = new_name
                analysis["title"] = new_name
                analysis["caption"] = f"Traditional {new_name.lower()} crafted for elegant and comfortable wear."
            analysis["_category_overridden_by"] = "segformer-kurta"
        _sanitize_cross_category_contamination(analysis, language=language)
        return analysis

    if _normalize_glove_fields(analysis, language=language, label=label, kind=kind):
        logger.info(
            "garment_vision: preserving LLM gloves (%s / %s / %s) over SegFormer %r kind (label=%r)",
            analysis.get("category"), analysis.get("sub_category"), analysis.get("item_type"), kind, label,
        )
        _sanitize_cross_category_contamination(analysis, language=language)
        _sanitize_nude_color_hebrew(analysis, language=language)
        _sanitize_hebrew_fashion_hallucinations(analysis, language=language)
        return analysis

    if is_single_item and kind not in ("footwear", "bottom", "accessory", "headwear"):
        return analysis
    allowed = _SEGFORMER_KIND_TO_ALLOWED_CATEGORIES.get(kind)
    if not allowed:
        # Unknown SegFormer kind (e.g. "garment" from the Gemini-only
        # detection fallback) — no anchor available, bail out.
        return analysis
    current = (analysis.get("category") or "").strip()
    if not current:
        # Gemini didn't assign one — fill in from SegFormer rather
        # than leaving a blank category that would default to "Top"
        # in the frontend.
        default = _SEGFORMER_KIND_TO_DEFAULT_CATEGORY.get(kind)
        if default:
            analysis["category"] = default
            analysis["_category_overridden_by"] = "segformer-fill"
        return analysis

    # If the LLM has identified the crop as Footwear (shoes, sneakers, boots, sandals),
    # never override it with SegFormer's non-footwear kind (SegFormer often confuses shoe textures/mesh with pants, coats, or accessories).
    if kind not in ("footwear", "shoes") and current.lower() in ("footwear", "shoes"):
        return analysis

    # Symmetric protection for full-frame single-item uploads: when the VLM sees the whole
    # uncropped image and clearly identifies Bottoms/Pants/Skirt/Jeans or Full Body/Dress
    # with zero footwear cues, never let a mislabeled SegFormer 'footwear' mask (e.g. a
    # stray shoe toe or shadow on flat-lay pants) clobber it into Footwear.
    if is_single_item and kind in ("footwear", "shoes") and current.lower() in ("bottom", "bottoms", "full body", "dress"):
        _fw_cues_re = re.compile(
            r"\b(?:shoes?|sneakers?|boots?|sandals?|heels?|loafers?|oxfords?|derb(?:y|ies)|clogs?|slippers?|footwear)\b"
            r"|נעל(?:יים)?|סניקרס|מגפ(?:יים|ונים)?|סנדל(?:ים)?",
            re.IGNORECASE,
        )
        _apparel_cues_re = re.compile(
            r"\b(?:pants?|trousers?|chinos?|jeans?|denim|shorts?|skirts?|leggings?|sweatpants?|joggers?|slacks?|dress(?:es)?|gowns?|jumpsuits?|rompers?)\b"
            r"|מכנס(?:יים|י)?|ג'ינס|גינס|חצאית|טייץ|שורט|שמלה",
            re.IGNORECASE,
        )
        if _apparel_cues_re.search(comb_txt) and not _fw_cues_re.search(comb_txt):
            logger.info(
                "garment_vision: preserving full-frame LLM %s (%s / %s) over SegFormer %r kind (label=%r)",
                current, analysis.get("sub_category"), analysis.get("item_type"), kind, label,
            )
            return analysis

    lbl_low = (label or "").lower()

    # If the LLM has identified the crop as a Belt (חגורה / belt),
    # never override it with SegFormer's non-accessory kind (SegFormer often confuses belt straps with skirts, pants, or scarves),
    # UNLESS SegFormer specifically detected a bag (straw basket bags often get hallucinated as rope belts).
    curr_low = current.lower()
    sub_low = (analysis.get("sub_category") or "").lower()
    title_low = (analysis.get("title") or "").lower()
    desc_low = (analysis.get("description") or "").lower()
    is_llm_belt = any(w in curr_low or w in sub_low or w in title_low or w in desc_low for w in ("belt", "חגור"))
    if is_llm_belt and kind != "accessory" and "bag" not in lbl_low and kind != "bag":
        analysis["category"] = "Accessories"
        if not analysis.get("sub_category") or analysis.get("sub_category").lower() in ("top", "bottom", "skirt", "pants", "trousers"):
            analysis["sub_category"] = "Belts"
        return analysis

    # If the LLM has identified the crop as Headwear (hat, cap, beanie, visor, כובע),
    # never override it with SegFormer's non-accessory/non-headwear kind (SegFormer often confuses hats/caps with tops, pants, or footwear).
    _hw_txt = f"{curr_low} {sub_low} {title_low} {desc_low}"
    is_llm_headwear = (
        has_headscarf_hijab_keyword(_hw_txt)
        or bool(re.search(r"\b(hats?|caps?|beanies?|visors?|headwear|berets?|fedora|chullo)\b", _hw_txt))
        or "כובע" in _hw_txt
    ) and (
        has_headscarf_hijab_keyword(_hw_txt)
        or not any(w in _hw_txt for w in ("cape", "poncho", "capes & ponchos", "שכמי", "פונצ'ו"))
    )
    if is_llm_headwear and "bag" not in lbl_low and kind != "bag":
        analysis["category"] = "Accessories"
        if not analysis.get("sub_category") or analysis.get("sub_category").lower() in ("top", "bottom", "shoes", "footwear", "pants", "shirt", "trousers", "sweatpants", "t-shirt"):
            analysis["sub_category"] = "Headwear"
        return analysis

    # If the LLM has identified the crop as Top or Outerwear (blazer, jacket, suit, coat, shirt, polo, sweater, poncho, hoodie),
    # never override it with SegFormer's headwear or accessory kind!
    item_low = (analysis.get("item_type") or "").lower()
    name_low = (analysis.get("name") or "").lower()
    cap_low = (analysis.get("caption") or "").lower()
    combined_upper_txt = f"{curr_low} {sub_low} {item_low} {name_low} {title_low} {desc_low} {cap_low}"
    is_llm_upper = (
        current.lower() in ("top", "outerwear", "suit", "full body")
        or any(w in combined_upper_txt for w in (
            "blazer", "jacket", "suit", "coat", "shirt", "sweater", "hoodie", "cardigan", "blouse", "top", "vest",
            "polo", "poncho", "cape", "shawl", "t-shirt", "tee", "knit", "knitwear", "crochet", "tunic", "pullover",
            "ז'קט", "חליפה", "מעיל", "חולצה", "חולצת", "פולו", "סוודר", "סריג", "סריגים", "קפוצ'ון", "פונצ'ו",
            "שכמייה", "של", "עליונית", "טוניקה", "קרושה", "קרדיגן"
        ))
    )
    if is_llm_upper and kind in ("headwear", "accessory") and "bag" not in lbl_low:
        logger.info(
            "garment_vision: preserving LLM upper garment (%s / %s) over SegFormer %r kind",
            current, analysis.get("sub_category"), kind,
        )
        _sanitize_cross_category_contamination(analysis, language=language)
        return analysis

    # If the LLM has identified the crop as a Bag / Handbag / Tote / Backpack / Purse / Clutch / Wallet,
    # never override it with SegFormer's non-accessory kind (SegFormer often confuses flared/trapezoidal tote bags with skirts or bottoms).
    _bag_txt = f"{curr_low} {sub_low} {item_low} {name_low} {title_low} {desc_low} {cap_low}"
    is_llm_bag = (
        any(w in _bag_txt for w in _BAG_DETECTION_TERMS)
        or any(w in _bag_txt for w in (
            "bag", "tote", "handbag", "purse", "backpack", "clutch", "crossbody", "satchel",
            "duffel", "duffle", "wallet", "pouch", "briefcase", "fanny pack", "messenger",
            "תיק", "ארנק", "תרמיל", "ילקוט", "פאוץ'"
        ))
    )
    if is_llm_bag and kind in ("bottom", "top", "outerwear", "dress", "footwear"):
        logger.info(
            "garment_vision: preserving LLM bag/accessory (%s / %s / %s) over SegFormer %r kind (label=%r)",
            current, analysis.get("sub_category"), analysis.get("item_type"), kind, label,
        )
        analysis["category"] = "Accessories"
        if not analysis.get("sub_category") or str(analysis.get("sub_category")).lower() in (
            "top", "bottom", "skirt", "pants", "shoes", "footwear", "shirt", "trousers", "חצאית", "מכנסיים", "חולצה"
        ):
            analysis["sub_category"] = "תיקים" if (language in ("he", "iw") or any("\u0590" <= ch <= "\u05ea" for ch in _bag_txt)) else "Bags"
        if not analysis.get("item_type") or str(analysis.get("item_type")).lower() in (
            "classic skirt", "skirt", "pants", "casual pants", "חצאית קלאסית", "חצאית", "מכנסיים"
        ):
            analysis["item_type"] = "תיק יד" if (language in ("he", "iw") or any("\u0590" <= ch <= "\u05ea" for ch in _bag_txt)) else "Handbag"
        _sanitize_bag_or_accessory(analysis, label="bag, wallet", kind="accessory", language=language)
        return analysis

    if current.lower() in allowed:
        # Category is compatible with SegFormer, but check sub_category & item_type anchors
        # (e.g. prevent straw basket bag from being classified as a Belt under Accessories,
        # and prevent white low-top sneakers from being classified as Ankle Boots under Footwear).
        if "bag" in lbl_low or kind == "bag":
            combined_item_txt = f"{analysis.get('name', '')} {analysis.get('title', '')} {analysis.get('caption', '')} {analysis.get('sub_category', '')} {analysis.get('item_type', '')}".lower()
            if any(w in combined_item_txt for w in ("bottle", "water bottle", "flask", "tumbler", "cup", "phone", "smartphone", "non-clothing", "non_clothing")):
                analysis["is_clothing"] = False
                analysis["category"] = "Accessories"
                analysis["sub_category"] = "non-clothing"
                analysis["item_type"] = "non-clothing"
                analysis["title"] = "Non-clothing item"
                return analysis

            # Never coerce sunglasses/eyewear into Bag
            if any(w in combined_item_txt for w in ("sunglass", "glasses", "shades", "eyewear", "משקפ", "משקפיים")):
                analysis["category"] = "Accessories"
                analysis["sub_category"] = "Sunglasses"
                if not analysis.get("item_type") or str(analysis.get("item_type")).lower() in ("bag", "handbag", "shorts", "shirt", "t-shirt"):
                    analysis["item_type"] = "Classic Sunglasses"
                _sanitize_cross_category_contamination(analysis, language=language)
                return analysis

            sub_low = (analysis.get("sub_category") or "").lower()
            item_low = (analysis.get("item_type") or "").lower()
            curr_name = (analysis.get("name") or analysis.get("title") or "").lower()
            is_genuine_belt = any(w in curr_name or w in item_low for w in ("leather belt", "waist belt", "buckle", "red belt", "black belt", "brown belt", "belt strap"))
            if not is_genuine_belt and ("rope belt" in curr_name or "basket" in curr_name or "straw" in curr_name or (sub_low == "belt" and "belt" not in curr_name)):
                logger.warning(
                    "garment_vision: SegFormer-anchored bag override label=%r kind=%r sub_category=%r -> Bag",
                    label, kind, analysis.get("sub_category"),
                )
                analysis["sub_category"] = "Bag"
                analysis["item_type"] = "Handbag"
                curr_name_raw = analysis.get("name") or analysis.get("title") or ""
                if "belt" in curr_name_raw.lower():
                    new_name = re.sub(r"(?i)\b(rope\s+)?belt(\s+accessory)?\b", "Basket Bag", curr_name_raw).strip()
                    if not new_name or new_name.lower() == curr_name_raw.lower():
                        new_name = "Textured Basket Bag"
                    analysis["name"] = new_name
                    analysis["title"] = new_name
                analysis["_subcategory_overridden_by"] = "segformer-bag"
            _sanitize_bag_or_accessory(analysis, label=label, kind=kind, language=language)

        elif ("shoe" in lbl_low or kind == "footwear") and "boot" not in lbl_low:
            sub_low = (analysis.get("sub_category") or "").lower()
            item_low = (analysis.get("item_type") or "").lower()
            curr_name = (analysis.get("name") or analysis.get("title") or "").lower()
            all_shoe_text = f"{sub_low} {item_low} {curr_name}"
            is_monk_or_dress = any(w in all_shoe_text for w in ("monk", "oxford", "derby", "brogue", "wingtip", "dress shoe", "casual shoe", "flat shoe"))
            if is_monk_or_dress:
                if sub_low in ("boot", "boots", "booties"):
                    analysis["sub_category"] = "Shoes"
                if not analysis.get("item_type") or item_low in ("shoes", "shoe", "boot", "boots", "footwear"):
                    if "monk" in all_shoe_text:
                        analysis["item_type"] = "Double Monk Strap Shoes" if "double" in all_shoe_text else "Monk Strap Shoes"
                    elif "oxford" in all_shoe_text:
                        analysis["item_type"] = "Oxford Shoes"
                    elif "derby" in all_shoe_text:
                        analysis["item_type"] = "Derby Shoes"
                    elif "brogue" in all_shoe_text:
                        analysis["item_type"] = "Brogues"
                analysis["_subcategory_overridden_by"] = "segformer-shoes"
            else:
                is_real_boot = any(w in curr_name or w in item_low for w in ("work boot", "chukka", "desert boot", "timberland", "winter boot", "hiking boot", "combat boot", "chelsea boot", "riding boot", "cowboy boot", "knee-high", "knee high", "thigh-high", "thigh high"))
                if not is_real_boot and ("platform ankle boots" in curr_name or ("ankle boots" in curr_name and "white" in curr_name)):
                    logger.warning(
                        "garment_vision: SegFormer-anchored footwear override label=%r kind=%r sub_category=%r -> Sneakers",
                        label, kind, analysis.get("sub_category"),
                    )
                    analysis["sub_category"] = "Sneakers"
                    analysis["item_type"] = "Low-Top Sneakers"
                    orig_name = analysis.get("name") or analysis.get("title") or "White Sneakers"
                    new_name = re.sub(r"(?i)\b(ankle\s+)?boots?\b", "Sneakers", orig_name).strip()
                    analysis["name"] = new_name
                    analysis["title"] = new_name
                    analysis["_subcategory_overridden_by"] = "segformer-shoes"

        elif "skirt" in lbl_low:
            sub_low = (analysis.get("sub_category") or "").lower()
            item_low = (analysis.get("item_type") or "").lower()
            curr_name = (analysis.get("name") or analysis.get("title") or "").lower()
            combined_txt = f"{sub_low} {item_low} {curr_name} {str(analysis.get('caption') or '').lower()}"
            if is_llm_bag or any(w in combined_txt for w in _BAG_DETECTION_TERMS) or any(w in combined_txt for w in ("bag", "tote", "handbag", "purse", "backpack", "clutch", "crossbody")):
                analysis["category"] = "Accessories"
                if not analysis.get("sub_category") or analysis.get("sub_category").lower() in ("skirt", "bottom"):
                    analysis["sub_category"] = "Bags"
                _sanitize_bag_or_accessory(analysis, label="bag, wallet", kind="accessory", language=language)
                return analysis
            is_skirt = sub_low in ("skirt", "skirts") and not any(p in item_low for p in ("pant", "trouser", "jean", "chino", "slack"))
            if not is_skirt:
                logger.warning(
                    "garment_vision: SegFormer-anchored skirt override label=%r kind=%r sub_category=%r item_type=%r -> Skirt",
                    label, kind, analysis.get("sub_category"), analysis.get("item_type"),
                )
                analysis["category"] = "Bottom"
                analysis["sub_category"] = "Skirt"
                if "pleat" in combined_txt or "פליסה" in combined_txt:
                    analysis["item_type"] = "Pleated Skirt"
                elif "mini" in combined_txt or "מיני" in combined_txt:
                    analysis["item_type"] = "Mini Skirt"
                elif "maxi" in combined_txt or "מקסי" in combined_txt:
                    analysis["item_type"] = "Maxi Skirt"
                elif "a-line" in combined_txt or "aline" in combined_txt:
                    analysis["item_type"] = "A-Line Skirt"
                else:
                    analysis["item_type"] = "Midi Skirt"

                if (analysis.get("gender") or "").lower() not in ("women", "kids"):
                    analysis["gender"] = "women"
                if (analysis.get("dress_code") or "").lower() == "business":
                    analysis["dress_code"] = "smart-casual"
                analysis["_subcategory_overridden_by"] = "segformer-skirt"

            # Check if colors were hallucinated as pure black due to pants misclassification
            colors = analysis.get("colors")
            is_pure_black = isinstance(colors, list) and len(colors) == 1 and str(colors[0].get("name", "")).lower() in ("black", "שחור")
            if is_pure_black:
                # If caption, name, or description has hints of grey, olive, charcoal, or khaki
                if any(w in combined_txt for w in ("grey", "gray", "olive", "charcoal", "khaki", "אפור", "זית", "חאקי")):
                    corrected_c = "Olive Green" if any(w in combined_txt for w in ("olive", "זית")) else "Gray"
                    if language == "he":
                        corrected_c = "ירוק זית" if ("זית" in corrected_c or "olive" in combined_txt) else "אפור"
                    analysis["colors"] = [{"name": corrected_c, "pct": 100}]
                    analysis["color"] = corrected_c

            # Sanitize name and title to ensure no residual pants/trousers terms
            curr_name_raw = analysis.get("name") or analysis.get("title") or ""
            if any(w in curr_name_raw.lower() for w in ("trouser", "pant", "chino", "slack", "מכנסיים")):
                if language == "he":
                    col_str = ""
                    if analysis.get("colors") and isinstance(analysis["colors"], list):
                        c0 = str(analysis["colors"][0].get("name", "")).strip().lower()
                        if "אפור" in c0 or "gray" in c0 or "grey" in c0:
                            col_str = "אפורה"
                        elif "שחור" in c0 or "black" in c0:
                            col_str = "שחורה"
                        elif "זית" in c0 or "olive" in c0:
                            col_str = "ירוק זית"
                    itype_str = "חצאית פליסה" if analysis.get("item_type") == "Pleated Skirt" else "חצאית מידי"
                    new_name = f"{itype_str} {col_str}".strip() if col_str else itype_str
                else:
                    col_str = ""
                    if analysis.get("colors") and isinstance(analysis["colors"], list):
                        c0 = str(analysis["colors"][0].get("name", "")).strip()
                        if c0.lower() not in ("unknown", "other"):
                            col_str = c0
                    itype_str = analysis.get("item_type") or "Midi Skirt"
                    new_name = f"{col_str} {itype_str}".strip() if col_str else itype_str
                analysis["name"] = new_name
                analysis["title"] = new_name

        elif ("pants" in lbl_low or kind == "bottom") and "skirt" not in lbl_low:
            sub_low = (analysis.get("sub_category") or "").lower()
            item_low = (analysis.get("item_type") or "").lower()
            curr_name = (analysis.get("name") or analysis.get("title") or "").lower()
            curr_cat = (analysis.get("category") or "").lower()
            is_footwear_conflict = (
                not is_single_item
                and curr_cat not in ("footwear", "shoes")
                and any(w in f"{sub_low} {item_low} {curr_name}" for w in ("boot", "shoe", "sneaker", "heel", "sandal", "loafer", "oxford", "מגפ", "נעל", "סניקרס"))
            )
            is_top_conflict = (
                not is_single_item
                and (
                    sub_low in ("shirt", "t-shirt", "blouse", "top", "outerwear", "coat", "jacket")
                    or any(w in f"{sub_low} {item_low} {curr_name}" for w in (
                        "shirt", "button-up", "blouse", "t-shirt", "tee", "sweater", "hoodie", "cardigan", "jacket", "coat",
                        "חולצה", "חולצה מכופתרת", "טי שירט", "מעיל", "ז'קט", "סוודר", "סריג", "קפוצ'ון",
                        "قميص", "بلوزة", "سترة", "hemd", "bluse", "oberteil", "camisa", "blusa", "chemise", "haut",
                        "camicia", "camicetta", "рубашка", "блузка", "overhemd", "शर्ट", "ब्लाउज", "シャツ", "ブラウス", "衬衫", "上衣"
                    ))
                )
            )
            if is_footwear_conflict or is_top_conflict:
                logger.warning(
                    "garment_vision: SegFormer-anchored bottom override label=%r kind=%r sub_category=%r item_type=%r conflict=%s -> Pants",
                    label, kind, analysis.get("sub_category"), analysis.get("item_type"),
                    "top" if is_top_conflict else "footwear",
                )
                is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in f"{curr_name} {str(analysis.get('caption', ''))}")
                is_legging = any(w in curr_name or w in str(analysis.get("caption", "")).lower() for w in ("legging", "skinny", "tight", "טייץ", "סקיני"))
                analysis["category"] = "Bottom"
                analysis["sub_category"] = "מכנסיים" if is_he_local else "Pants"
                if is_legging:
                    analysis["item_type"] = "טייץ" if is_he_local else "Leggings"
                elif any(w in curr_name or w in str(analysis.get("caption", "")).lower() for w in ("shalwar", "salwar", "churidar", "שרוואל")):
                    analysis["item_type"] = "מכנסי שרוואל" if is_he_local else "Salwar Pants"
                else:
                    analysis["item_type"] = "מכנסי קז'ואל" if is_he_local else "Casual Pants"

                col_str = ""
                colors = analysis.get("colors")
                if isinstance(colors, list) and colors:
                    c0 = str(colors[0].get("name", "")).strip()
                    if c0.lower() not in ("unknown", "other"):
                        col_str = c0
                item_noun = analysis["item_type"]
                if is_he_local:
                    col_adj = "לבנים" if col_str.lower() in ("white", "לבן") else ("שחורים" if col_str.lower() in ("black", "שחור") else col_str)
                    new_title = f"{item_noun} {col_adj}".strip() if col_adj else item_noun
                else:
                    new_title = f"{col_str} {item_noun}".strip() if col_str else item_noun
                analysis["name"] = new_title
                analysis["title"] = new_title
                analysis["caption"] = f"{new_title} נוחים ואיכותיים בגזרה מחטבת ונוחה." if is_he_local else f"Classic {item_noun.lower()} designed for versatile everyday styling."
                curr_size = str(analysis.get("size") or "").strip()
                if curr_size and (curr_size.replace(".", "").isdigit() or curr_size in ("7.0", "7", "8", "8.5", "9", "9.5", "10", "11", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45")):
                    analysis["size"] = "M"
                analysis["_subcategory_overridden_by"] = "segformer-bottom"

        elif kind == "dress" or "dress" in lbl_low:
            comb_dress_txt = f"{analysis.get('name', '')} {analysis.get('title', '')} {analysis.get('caption', '')} {analysis.get('sub_category', '')} {analysis.get('item_type', '')}".lower()
            is_cultural_full = any(w in comb_dress_txt for w in ("abaya", "kaftan", "caftan", "jalabiya", "galabiya", "djellaba", "jumpsuit", "romper", "thobe", "kandura", "עבאיה", "גלבייה", "ג'לביה"))
            is_real_long_coat = (
                any(w in comb_dress_txt for w in ("trench coat", "overcoat", "winter parka", "duster coat", "raincoat", "puffer coat"))
                and not any(w in comb_dress_txt for w in ("peplum", "skirt", "dress", "gown", "suit", "פפלום", "חצאית", "שמלה", "abaya", "kaftan", "caftan", "jalabiya", "galabiya", "djellaba", "jumpsuit", "romper", "thobe", "kandura", "עבאיה", "גלבייה", "ג'לביה"))
            )
            if current.lower() == "outerwear" and not is_real_long_coat:
                logger.warning(
                    "garment_vision: Overriding Gemini Outerwear to Full Body for dress mask: %r",
                    analysis.get("name"),
                )
                analysis["category"] = "Full Body"
                if not is_cultural_full and not any(k in str(analysis.get("sub_category", "")).lower() for k in ("abaya", "kaftan", "jalabiya", "galabiya", "jumpsuit", "dresses", "שמלות")):
                    is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_dress_txt)
                    is_pep = "peplum" in comb_dress_txt or "פפלום" in comb_dress_txt
                    analysis["sub_category"] = "שמלות" if is_he_local else "Dresses"
                    analysis["item_type"] = ("שמלת פפלום" if is_pep else "חליפת חצאית") if is_he_local else ("Peplum Dress" if is_pep else "Skirt Suit")
                    import re as _re
                    if is_he_local:
                        if any(w in analysis.get("name", "") for w in ("מעיל", "ז'קט")):
                            analysis["name"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", analysis["name"]).strip()
                        if any(w in analysis.get("title", "") for w in ("מעיל", "ז'קט")):
                            analysis["title"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", analysis["title"]).strip()
                        if any(w in analysis.get("caption", "") for w in ("מעיל", "ז'קט")):
                            analysis["caption"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", analysis["caption"]).strip()
                    else:
                        if any(w in analysis.get("name", "").lower() for w in ("coat", "jacket")):
                            analysis["name"] = _re.sub(r"(?i)\b(coat|jacket)\b", "Peplum Dress" if is_pep else "Skirt Suit", analysis["name"]).strip()
                        if any(w in analysis.get("title", "").lower() for w in ("coat", "jacket")):
                            analysis["title"] = _re.sub(r"(?i)\b(coat|jacket)\b", "Peplum Dress" if is_pep else "Skirt Suit", analysis["title"]).strip()
                        if any(w in analysis.get("caption", "").lower() for w in ("coat", "jacket")):
                            analysis["caption"] = _re.sub(r"(?i)\b(coat|jacket)\b", "peplum dress" if is_pep else "skirt suit", analysis["caption"]).strip()

        # Ensure sub_category and item_type are not identical
        if analysis.get("sub_category") and analysis.get("item_type"):
            sub_str = str(analysis["sub_category"]).strip()
            item_str = str(analysis["item_type"]).strip()
            if sub_str.lower() == item_str.lower():
                is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in f"{sub_str} {item_str} {str(analysis.get('name', ''))}")
                if sub_str.lower() in ("skirt", "skirts", "חצאית"):
                    analysis["item_type"] = "חצאית קלאסית" if is_he_local else "Classic Skirt"
                elif sub_str.lower() in ("sneakers", "shoes", "סניקרס", "נעליים"):
                    if is_he_local:
                        analysis["item_type"] = "סניקרס נמוכות" if (sub_str.lower() in ("sneakers", "סניקרס")) else "נעלי קז'ואל"
                    else:
                        analysis["item_type"] = "Low-Top Sneakers" if sub_str.lower() == "sneakers" else "Casual Shoes"
                elif sub_str.lower() in ("sandals", "sandal", "סנדלים"):
                    analysis["item_type"] = "סנדלי רצועות" if is_he_local else "Strappy Sandals"
                elif sub_str.lower() in ("sunglasses", "glasses", "משקפיים", "משקפי שמש"):
                    analysis["item_type"] = "משקפי שמש קלאסיים" if is_he_local else "Classic Sunglasses"
                elif sub_str.lower() in ("bag", "handbag", "תיק", "תיקים"):
                    analysis["sub_category"] = "תיקים" if is_he_local else "Bag"
                    analysis["item_type"] = "תיק יד" if is_he_local else "Handbag"
                elif sub_str.lower() in ("t-shirt", "t_shirt", "חולצת טי"):
                    analysis["item_type"] = "חולצת טי שרוול קצר" if is_he_local else "Short-Sleeve T-Shirt"
                elif sub_str.lower() in ("jeans", "ג'ינס", "גינס"):
                    analysis["item_type"] = "ג'ינס גזרה ישרה" if is_he_local else "Straight-Leg Jeans"
                elif sub_str.lower() in ("pants", "pant", "מכנסיים", "מכנס"):
                    txt_comb = f"{analysis.get('name', '')} {analysis.get('caption', '')} {' '.join(analysis.get('tags') or [])}".lower()
                    if "cargo" in txt_comb or "דגמח" in txt_comb or "דגמ\"ח" in txt_comb:
                        analysis["item_type"] = "מכנסי דגמ\"ח" if is_he_local else "Cargo Pants"
                    elif "chino" in txt_comb or "צ'ינו" in txt_comb:
                        analysis["item_type"] = "מכנסי צ'ינו" if is_he_local else "Chinos"
                    elif "jogger" in txt_comb or "sweat" in txt_comb or "טרנינג" in txt_comb:
                        analysis["item_type"] = "מכנסי ג'וגר" if is_he_local else "Joggers"
                    else:
                        analysis["item_type"] = "מכנסי קז'ואל" if is_he_local else "Casual Pants"
                else:
                    analysis["item_type"] = f"קלאסי {sub_str}" if is_he_local else f"Classic {sub_str}"
        return analysis

    # Flat lay tops and t-shirts are frequently misclassified by SegFormer as 'dress'.
    # If Gemini classified it as a Top or Outerwear, preserve Gemini's rich classification UNLESS it is clearly a dress or skirt suit.
    if current.lower() in ("top", "tops", "outerwear") and kind == "dress":
        comb_dress_txt = f"{analysis.get('name', '')} {analysis.get('title', '')} {analysis.get('caption', '')} {analysis.get('sub_category', '')} {analysis.get('item_type', '')}".lower()
        is_cultural_full = any(w in comb_dress_txt for w in ("abaya", "kaftan", "caftan", "jalabiya", "galabiya", "djellaba", "jumpsuit", "romper", "thobe", "kandura", "עבאיה", "גלבייה", "ג'לביה"))
        is_pep_or_skirt = is_cultural_full or any(w in comb_dress_txt for w in ("peplum", "skirt", "pencil", "maxi", "midi", "dress", "gown", "פפלום", "חצאית", "שמלה"))
        if is_pep_or_skirt:
            logger.warning(
                "garment_vision: Overriding Gemini %r to Full Body for dress/suit mask: %r",
                current, analysis.get("name"),
            )
            analysis["category"] = "Full Body"
            if not is_cultural_full and not any(k in str(analysis.get("sub_category", "")).lower() for k in ("abaya", "kaftan", "jalabiya", "galabiya", "jumpsuit", "dresses", "שמלות")):
                is_he_local = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in comb_dress_txt)
                is_pep = "peplum" in comb_dress_txt or "פפלום" in comb_dress_txt
                analysis["sub_category"] = "שמלות" if is_he_local else "Dresses"
                analysis["item_type"] = ("שמלת פפלום" if is_pep else "חליפת חצאית") if is_he_local else ("Peplum Dress" if is_pep else "Skirt Suit")
                import re as _re
                if is_he_local:
                    if any(w in analysis.get("name", "") for w in ("מעיל", "ז'קט")):
                        analysis["name"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", analysis["name"]).strip()
                    if any(w in analysis.get("title", "") for w in ("מעיל", "ז'קט")):
                        analysis["title"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", analysis["title"]).strip()
                    if any(w in analysis.get("caption", "") for w in ("מעיל", "ז'קט")):
                        analysis["caption"] = _re.sub(r"\b(מעיל|ז'קט)\b", "שמלת פפלום" if is_pep else "חליפת חצאית", analysis["caption"]).strip()
                else:
                    if any(w in analysis.get("name", "").lower() for w in ("coat", "jacket")):
                        analysis["name"] = _re.sub(r"(?i)\b(coat|jacket)\b", "Peplum Dress" if is_pep else "Skirt Suit", analysis["name"]).strip()
                    if any(w in analysis.get("title", "").lower() for w in ("coat", "jacket")):
                        analysis["title"] = _re.sub(r"(?i)\b(coat|jacket)\b", "Peplum Dress" if is_pep else "Skirt Suit", analysis["title"]).strip()
                    if any(w in analysis.get("caption", "").lower() for w in ("coat", "jacket")):
                        analysis["caption"] = _re.sub(r"(?i)\b(coat|jacket)\b", "peplum dress" if is_pep else "skirt suit", analysis["caption"]).strip()
            return analysis
        logger.info(
            "garment_vision: Preserving Gemini %r (%r) over SegFormer 'dress' label",
            current,
            analysis.get("sub_category"),
        )
        return analysis
    # Override.
    default = _SEGFORMER_KIND_TO_DEFAULT_CATEGORY.get(kind, current)
    old_subcategory = analysis.get("sub_category")
    logger.warning(
        "garment_vision: SegFormer-anchored category override "
        "label=%r kind=%r gemini_category=%r gemini_subcategory=%r "
        "-> category=%r",
        label, kind, current, old_subcategory, default,
    )
    analysis["category"] = default
    curr_name_raw = str(analysis.get("name") or analysis.get("title") or "").strip()
    curr_name_low = curr_name_raw.lower()
    curr_cap_raw = str(analysis.get("caption") or "").strip()
    is_he_override = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in f"{curr_name_raw} {curr_cap_raw}")

    if default == "Top":
        is_blouse = any(w in lbl_low or w in curr_name_low for w in ("blouse", "בלוזה")) or (analysis.get("gender") == "women")
        analysis["sub_category"] = ("בלוזה" if is_blouse else "חולצה") if is_he_override else ("Blouse" if is_blouse else "Shirt")
        analysis["item_type"] = ("בלוזה אלגנטית" if is_blouse else "חולצה מכופתרת") if is_he_override else ("Elegant Blouse" if is_blouse else "Button-Down Shirt")
        
        # Purge conflicting bottom/skirt/pants names and captions (e.g. white blouse labeled 'חצאית פליסה ירוקה')
        has_bottom_conflict = any(w in curr_name_low for w in ("skirt", "pant", "trouser", "jean", "short", "חצאית", "מכנס", "פליסה", "דגמח", "טייץ", "שורט"))
        if has_bottom_conflict:
            col_name = ""
            colors = analysis.get("colors")
            if isinstance(colors, list) and colors:
                c0 = str(colors[0].get("name", "")).strip().lower()
                if "white" in c0 or "לבן" in c0:
                    col_name = "לבנה" if is_he_override else "White"
                elif "black" in c0 or "שחור" in c0:
                    col_name = "שחורה" if is_he_override else "Black"
                elif "blue" in c0 or "כחול" in c0:
                    col_name = "כחולה" if is_he_override else "Blue"
                elif "green" in c0 or "ירוק" in c0:
                    col_name = "ירוקה" if is_he_override else "Green"
                elif "gray" in c0 or "grey" in c0 or "אפור" in c0:
                    col_name = "אפורה" if is_he_override else "Gray"
            noun = ("בלוזה" if is_blouse else "חולצה") if is_he_override else ("Blouse" if is_blouse else "Shirt")
            new_title = f"{noun} {col_name} אלגנטית".strip() if is_he_override else f"Elegant {col_name} {noun}".strip()
            analysis["name"] = new_title
            analysis["title"] = new_title
            if any(w in curr_cap_raw.lower() for w in ("skirt", "pant", "חצאית", "מכנס", "פליסה")):
                analysis["caption"] = "חולצה אלגנטית ונוחה להשלמת המראה." if is_he_override else "An elegant, comfortable top."

    elif default == "Footwear":
        if is_llm_bag:
            analysis["category"] = "Accessories"
            return analysis
        analysis["sub_category"] = ("סניקרס" if "sneaker" in lbl_low else "נעליים") if is_he_override else ("Sneakers" if "sneaker" in lbl_low else "Shoes")
        analysis["item_type"] = ("סניקרס נמוכות" if "sneaker" in lbl_low else "נעלי קז'ואל") if is_he_override else ("Low-Top Sneakers" if "sneaker" in lbl_low else "Casual Shoes")
        _apparel_override_words = (
            "sweater", "shirt", "top", "hoodie", "cardigan", "jacket", "coat",
            "pants", "pant", "trouser", "chino", "jean", "skirt", "dress",
            "חולצה", "סוודר", "מעיל", "חצאית", "מכנסיים", "מכנסי", "שמלה",
        )
        if any(w in curr_name_low for w in _apparel_override_words):
            col = (analysis.get("colors") or [""])[0]
            col_name = str(col.get("name") if isinstance(col, dict) else col).strip()
            if is_he_override:
                analysis["name"] = "נעליים אלגנטיות"
            else:
                color_prefix = f"{col_name.capitalize()} " if col_name and col_name.lower() not in ("unknown", "") else ""
                analysis["name"] = f"{color_prefix}Shoes".strip()
            analysis["title"] = analysis["name"]
        if any(w in curr_cap_raw.lower() for w in _apparel_override_words):
            analysis["caption"] = (
                "נעליים בעיצוב אופנתי ונוח לשימוש יומיומי."
                if is_he_override
                else "Classic casual shoes featuring comfortable everyday styling."
            )
        curr_size = str(analysis.get("size") or "").strip().upper()
        if curr_size in ("XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "ONE SIZE", "OS"):
            analysis["size"] = None
        if analysis.get("fabric_materials"):
            analysis["fabric_materials"] = sanitize_fabric_materials(
                analysis["fabric_materials"],
                category="Footwear",
                sub_category=analysis.get("sub_category"),
                item_type=analysis.get("item_type"),
                full_text=f"{analysis.get('name', '')} {analysis.get('title', '')} {analysis.get('caption', '')}",
            )
    elif default == "Bottom":
        if is_llm_bag or any(w in curr_name_low or w in curr_cap_raw.lower() for w in _BAG_DETECTION_TERMS) or any(w in curr_name_low or w in curr_cap_raw.lower() for w in ("bag", "tote", "handbag", "purse", "backpack", "clutch", "crossbody")):
            analysis["category"] = "Accessories"
            analysis["sub_category"] = "תיקים" if is_he_override else "Bags"
            analysis["item_type"] = "תיק יד" if is_he_override else "Handbag"
            _sanitize_bag_or_accessory(analysis, label="bag, wallet", kind="accessory", language=language)
            return analysis
        if "skirt" in lbl_low:
            analysis["sub_category"] = "חצאית" if is_he_override else "Skirt"
            analysis["item_type"] = ("חצאית פליסה" if ("pleat" in curr_name_low or "פליסה" in curr_name_low) else "חצאית קלאסית") if is_he_override else ("Pleated Skirt" if "pleat" in curr_name_low else "Classic Skirt")
            if (analysis.get("gender") or "").lower() not in ("women", "kids", "נשים"):
                analysis["gender"] = "נשים" if is_he_override else "women"
        elif "pants" in lbl_low or "trousers" in lbl_low:
            analysis["sub_category"] = "מכנסיים" if is_he_override else "Pants"
            txt_comb = f"{analysis.get('name', '')} {analysis.get('caption', '')} {' '.join(analysis.get('tags') or [])}".lower()
            if "cargo" in txt_comb or "דגמח" in txt_comb or "דגמ\"ח" in txt_comb:
                analysis["item_type"] = "מכנסי דגמ\"ח" if is_he_override else "Cargo Pants"
            elif "chino" in txt_comb or "צ'ינו" in txt_comb:
                analysis["item_type"] = "מכנסי צ'ינו" if is_he_override else "Chinos"
            elif "jogger" in txt_comb or "sweat" in txt_comb or "טרנינג" in txt_comb:
                analysis["item_type"] = "מכנסי ג'וגר" if is_he_override else "Joggers"
            else:
                analysis["item_type"] = "מכנסי קז'ואל" if is_he_override else "Casual Pants"
        else:
            analysis["sub_category"] = "חלק תחתון" if is_he_override else None
            analysis["item_type"] = "מכנסי קז'ואל" if is_he_override else None
        
        # Purge top/shirt conflicts from bottoms
        if any(w in curr_name_low for w in ("shirt", "blouse", "sweater", "top", "חולצה", "סוודר", "בלוזה")):
            analysis["name"] = "מכנסיים אלגנטיים" if is_he_override else "Classic Pants"
            analysis["title"] = analysis["name"]
        # Purge footwear (boots/shoes) conflicts from bottoms
        if any(w in curr_name_low for w in ("boot", "boots", "shoe", "shoes", "sneaker", "sneakers", "heel", "heels", "sandal", "sandals", "מגפ", "נעל")):
            col_str = ""
            colors = analysis.get("colors")
            if isinstance(colors, list) and colors:
                c0 = str(colors[0].get("name", "")).strip()
                if c0.lower() not in ("unknown", "other"):
                    col_str = c0
            analysis["name"] = f"{col_str} Casual Pants".strip() if col_str else "Casual Pants"
            analysis["title"] = analysis["name"]
            analysis["caption"] = "Classic pants designed for versatile everyday styling."
            curr_size = str(analysis.get("size") or "").strip()
            if curr_size and (curr_size.replace(".", "").isdigit() or curr_size in ("7.0", "7", "8", "8.5", "9", "9.5", "10", "11", "36", "37", "38", "39", "40", "41", "42")):
                analysis["size"] = "M"
    elif default == "Accessories":
        if "bag" in lbl_low or kind == "bag":
            analysis["sub_category"] = "תיקים" if is_he_override else "Bags"
            analysis["item_type"] = "תיק יד" if is_he_override else "Handbag"
        elif kind == "headwear" or "hijab" in lbl_low or any(h in lbl_low for h in ("hat", "cap", "beanie", "trapper", "beret", "fedora", "כובע")):
            analysis["sub_category"] = "כובעים" if is_he_override else "Headwear"
            if "hijab" in lbl_low or has_specific_hijab_keyword(f"{curr_name_raw} {curr_cap_raw}"):
                analysis["item_type"] = "חיג'אב" if is_he_override else "Hijab"
            elif has_headscarf_hijab_keyword(f"{curr_name_raw} {curr_cap_raw}"):
                analysis["item_type"] = "כיסוי ראש" if is_he_override else "Headscarf"
            else:
                analysis["item_type"] = "כובע קלאסי" if is_he_override else "Classic Hat"
        elif any(b in lbl_low for b in ("belt", "waistband", "חגור")):
            analysis["sub_category"] = "חגורות" if is_he_override else "Belts"
            analysis["item_type"] = "חגורת עור" if is_he_override else "Leather Belt"
        elif any(s in lbl_low for s in ("scarf", "shawl", "wrap", "צעיף")):
            analysis["sub_category"] = "צעיפים ועליוניות" if is_he_override else "Scarves & Wraps"
            analysis["item_type"] = "צעיף סרוג" if is_he_override else "Knit Scarf"
        elif has_glove_keyword(lbl_low):
            analysis["sub_category"] = "כפפות" if is_he_override else "Gloves"
            analysis["item_type"] = _infer_glove_item_type(f"{curr_name_raw} {curr_cap_raw}", is_he=is_he_override)
        else:
            sub_curr = (old_subcategory or analysis.get("item_type") or "").lower()
            full_acc_curr = f"{sub_curr} {curr_name_low} {curr_cap_raw.lower()}"
            if has_glove_keyword(full_acc_curr):
                analysis["sub_category"] = "כפפות" if is_he_override else "Gloves"
                analysis["item_type"] = _infer_glove_item_type(full_acc_curr, is_he=is_he_override)
            elif any(h in sub_curr for h in ("hat", "cap", "beanie", "trapper", "headwear", "beret", "כובע")):
                analysis["sub_category"] = "כובעים" if is_he_override else "Headwear"
                analysis["item_type"] = "כובע קלאסי" if is_he_override else "Classic Hat"
            elif any(b in sub_curr for b in ("bag", "backpack", "tote", "purse", "תיק")):
                analysis["sub_category"] = "תיקים" if is_he_override else "Bags"
                analysis["item_type"] = "תיק יד" if is_he_override else "Handbag"
            elif "belt" in sub_curr or "חגור" in sub_curr:
                analysis["sub_category"] = "חגורות" if is_he_override else "Belts"
                analysis["item_type"] = "חגורת עור" if is_he_override else "Leather Belt"
            elif "scarf" in sub_curr or "צעיף" in sub_curr:
                analysis["sub_category"] = "צעיפים ועליוניות" if is_he_override else "Scarves & Wraps"
                analysis["item_type"] = "צעיף סרוג" if is_he_override else "Knit Scarf"
            else:
                analysis["sub_category"] = "כובעים" if (kind == "headwear" and is_he_override) else ("תיקים" if is_he_override else ("Headwear" if kind == "headwear" else "Bags"))
        _sanitize_bag_or_accessory(analysis, label=label, kind=kind, language=language)
    else:
        analysis["sub_category"] = None
    analysis["_category_overridden_by"] = "segformer"

    # Ensure sub_category and item_type are not identical
    if analysis.get("sub_category") and analysis.get("item_type"):
        sub_str = str(analysis["sub_category"]).strip()
        item_str = str(analysis["item_type"]).strip()
        if sub_str.lower() == item_str.lower():
            is_he_post = (language in ("he", "iw")) or any("\u0590" <= ch <= "\u05ea" for ch in f"{sub_str} {item_str}")
            if sub_str.lower() in ("pants", "pant", "מכנסיים"):
                txt_comb = f"{analysis.get('name', '')} {analysis.get('caption', '')} {' '.join(analysis.get('tags') or [])}".lower()
                if "cargo" in txt_comb or "דגמח" in txt_comb or "דגמ\"ח" in txt_comb:
                    analysis["item_type"] = "מכנסי דגמ\"ח" if is_he_post else "Cargo Pants"
                elif "chino" in txt_comb or "צ'ינו" in txt_comb:
                    analysis["item_type"] = "מכנסי צ'ינו" if is_he_post else "Chinos"
                elif "jogger" in txt_comb or "sweat" in txt_comb or "טרנינג" in txt_comb:
                    analysis["item_type"] = "מכנסי ג'וגר" if is_he_post else "Joggers"
                else:
                    analysis["item_type"] = "מכנסי קז'ואל" if is_he_post else "Casual Pants"
            elif sub_str.lower() in ("sneakers", "shoes", "סניקרס", "נעליים"):
                analysis["item_type"] = ("סניקרס נמוכות" if sub_str.lower() in ("sneakers", "סניקרס") else "נעלי קז'ואל") if is_he_post else ("Low-Top Sneakers" if sub_str.lower() == "sneakers" else "Casual Shoes")
            elif sub_str.lower() in ("bag", "bags", "handbag", "תיק", "תיקים"):
                analysis["sub_category"] = "תיקים" if is_he_post else "Bags"
                analysis["item_type"] = "תיק יד" if is_he_post else "Handbag"
            elif sub_str.lower() in ("headwear", "hat", "כובע", "כובעים"):
                analysis["sub_category"] = "כובעים" if is_he_post else "Headwear"
                analysis["item_type"] = "כובע קלאסי" if is_he_post else "Classic Hat"
            elif sub_str.lower() in ("glove", "gloves", "כפפה", "כפפות"):
                analysis["sub_category"] = "כפפות" if is_he_post else "Gloves"
                analysis["item_type"] = _infer_glove_item_type(f"{analysis.get('name', '')} {analysis.get('caption', '')}", is_he=is_he_post)
            else:
                analysis["item_type"] = f"קלאסי {sub_str}" if is_he_post else f"Classic {sub_str}"

    _sanitize_cross_category_contamination(analysis, language=language)
    _sanitize_hoodie_and_sweatshirts(analysis, language=language)
    _sanitize_nude_color_hebrew(analysis, language=language)
    _sanitize_hebrew_fashion_hallucinations(analysis, language=language)
    return analysis

