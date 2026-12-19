"""Pure multilingual static lexicons extracted from vision/validation.py (ADR-0026).

Zero I/O, zero internal imports — safe for lightweight reuse across vision,
taxonomy, and unit tests without loading the 5,300+ line validation module.
"""

from __future__ import annotations

from typing import Any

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

