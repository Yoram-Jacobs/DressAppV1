import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch';

/**
 * Shared multilingual neckline & collared-top classifier covering all 13 DressApp
 * UI locales (`ar`, `de`, `en`, `es`, `fr`, `he`, `hi`, `it`, `ja`, `nl`, `pt`, `ru`, `zh`)
 * plus Korean (`ko`), built via Unicode word-boundary regexes so generic collar words
 * (e.g. Hebrew `צווארון`, Arabic `ياقة`, Spanish `cuello`, French `col`) never force
 * button-down collars onto crewneck/V-neck T-shirts, sweaters, or tanks.
 */

const RE_STRAPLESS_NECKLINE = buildUnicodeTermRegex([
  // en
  'strapless', 'tube top', 'tube', 'bandeau', 'corset', 'bustier',
  // he
  'סטרפלס', 'בנדו', 'קורסט', 'מחוך', 'בוסטייה', 'טיוב',
  // ar
  'بدون حمالات', 'سترابلس', 'كورسيه', 'باندو',
  // de
  'trägerlos', 'trägerloses', 'bandeau', 'korsett', 'bustier',
  // es
  'sin tirantes', 'palabra de honor', 'corsé', 'bustier',
  // fr
  'sans bretelles', 'bustier', 'bandeau', 'corset',
  // hi
  'स्ट्रैपलेस', 'ट्यूब टॉप', 'कॉर्सेट', 'बस्टियर',
  // it
  'senza spalline', 'a fascia', 'corsetto', 'bustino',
  // ja
  'ストラップレス', 'チューブトップ', 'ベアトップ', 'コルセット', 'ビスチェ',
  // ko
  '스트랩리스', '튜브탑', '코르셋', '뷔스티에',
  // nl
  'strapless', 'bandeau', 'korset', 'bustier',
  // pt
  'tomara que caia', 'sem alças', 'espartilho', 'corpete',
  // ru
  'без бретелей', 'бандо', 'корсет', 'бюстье',
  // zh
  '无肩带', '抹胸', '裹胸', '紧身胸衣',
]);

const RE_SWEETHEART_NECKLINE = buildUnicodeTermRegex([
  // en
  'sweetheart', 'sweetheart neck', 'sweetheart neckline', 'sweetheart bodice',
  // he
  'מחשוף לב', 'צווארון לב',
  // ar
  'ياقة قلب', 'قبة قلب',
  // de
  'herzausschnitt',
  // es
  'escote corazón', 'cuello corazón',
  // fr
  'col cœur', 'col coeur', 'décolleté cœur',
  // hi
  'स्वीटहार्ट',
  // it
  'scollo a cuore',
  // ja
  'ハートネック',
  // ko
  '하트넥',
  // nl
  'hartvormige hals',
  // pt
  'decote coração',
  // ru
  'вырез сердечком', 'сердечком',
  // zh
  '桃心领', '心形领',
]);

const RE_OFF_SHOULDER_NECKLINE = buildUnicodeTermRegex([
  // en
  'off-shoulder', 'off shoulder', 'off-the-shoulder', 'off the shoulder', 'bardot', 'cold-shoulder', 'cold shoulder',
  // he
  'כתפיים חשופות',
  // ar
  'أكتاف مكشوفة',
  // de
  'schulterfrei', 'schulterfreies', 'carmen-ausschnitt',
  // es
  'hombros descubiertos', 'escote bardot',
  // fr
  'épaules dénudées', 'col bardot',
  // hi
  'ऑफ-शोल्डर', 'ऑफ शोल्डर',
  // it
  'spalle scoperte',
  // ja
  'オフショルダー',
  // ko
  '오프숄더', '오프 숄더',
  // nl
  'blote schouders',
  // pt
  'ombro a ombro',
  // ru
  'открытые плечи', 'спущенные плечи',
  // zh
  '露肩', '一字肩',
]);

const RE_V_NECK = buildUnicodeTermRegex([
  // en
  'v-neck', 'v neck', 'vneck', 'plunge', 'plunging', 'plunge neck', 'deep v', 'deep v-neck', 'deep-v',
  // he
  'צווארון וי', 'צווארון v', 'פתח וי', 'מחשוף וי', 'מחשוף וי עמוק', 'מחשוף v עמוק',
  // ar
  'ياقة v', 'ياقة على شكل v', 'ياقة سبعة', 'قبة v', 'رقبة v',
  // de
  'v-ausschnitt', 'v ausschnitt',
  // es
  'cuello en v', 'cuello v', 'cuello pico', 'cuello en pico', 'escote en v', 'escote pico',
  // fr
  'col en v', 'col v', 'décolleté en v',
  // hi
  'वी-नेक', 'वी नेक',
  // it
  'scollo a v', 'scollo v', 'collo a v',
  // ja
  'vネック', 'Ｖネック',
  // ko
  '브이넥', 'v넥', '브이 넥',
  // nl
  'v-hals', 'v hals',
  // pt
  'gola v', 'gola em v', 'decote v', 'decote em v',
  // ru
  'v-образный вырез', 'v-образным вырезом', 'вырез v', 'мысиком',
  // zh
  'v领', 'v字领', 'Ｖ领',
]);

const RE_SCOOP_NECK = buildUnicodeTermRegex([
  // en
  'scoop', 'scoop neck', 'scoop-neck', 'wide scoop', 'deep scoop', 'ballet scoop', 'u-neck', 'u neck', 'low round', 'low cut', 'low-cut', 'decollete', 'décolleté',
  // he
  'מחשוף עגול עמוק', 'מחשוף עגול נמוך', 'צווארון עגול נמוך', 'מחשוף עמוק', 'מחשוף פתוח',
  // ar
  'ياقة دائرية عميقة', 'قبة دائرية عميقة',
  // de
  'u-ausschnitt', 'weiter rundhals', 'tiefer rundausschnitt',
  // es
  'escote redondo', 'cuello redondo bajo',
  // fr
  'col dégagé', 'col rond profond',
  // hi
  'स्कूप नेक', 'यू-नेक',
  // it
  'scollo ampio', 'scollo a u',
  // ja
  'uネック', 'スクープネック',
  // ko
  '유넥', '스쿱넥',
  // nl
  'diepe ronde hals', 'lage ronde hals',
  // pt
  'decote redondo', 'gola u',
  // ru
  'глубокий круглый вырез', 'глубокий вырез',
  // zh
  'u领', '低圆领', '大圆领',
]);

const RE_SQUARE_NECK = buildUnicodeTermRegex([
  // en
  'square neck', 'square-neck',
  // he
  'צווארון מרובע', 'מחשוף מרובע',
  // ar
  'ياقة مربعة', 'قبة مربعة',
  // de
  'karree-ausschnitt', 'eckiger ausschnitt', 'karreeausschnitt',
  // es
  'cuello cuadrado', 'escote cuadrado',
  // fr
  'col carré',
  // hi
  'स्क्वायर नेक', 'चौकोर गला',
  // it
  'scollo quadrato', 'collo quadrato',
  // ja
  'スクエアネック',
  // ko
  '스퀘어넥', '스퀘어 넥',
  // nl
  'vierkante hals',
  // pt
  'decote quadrado', 'gola quadrada',
  // ru
  'квадратный вырез',
  // zh
  '方领',
]);

const RE_BOAT_NECK = buildUnicodeTermRegex([
  // en
  'boat neck', 'boat-neck', 'boatneck', 'bateau', 'ballet neck', 'ballet neckline', 'wide neck', 'wide neckline', 'portrait neck', 'sabrina',
  // he
  'צווארון סירה', 'מחשוף סירה', 'צווארון פתוח',
  // ar
  'ياقة قارب', 'قبة قارب',
  // de
  'u-boot-ausschnitt',
  // es
  'cuello barco', 'escote barco',
  // fr
  'col bateau',
  // hi
  'बोट नेक',
  // it
  'scollo a barca', 'scollo a barchetta',
  // ja
  'ボートネック',
  // ko
  '보트넥',
  // nl
  'boothals',
  // pt
  'gola canoa', 'decote canoa',
  // ru
  'вырез лодочка', 'лодочка',
  // zh
  '一字领', '船领',
]);

const RE_HALTER_NECK = buildUnicodeTermRegex([
  // en
  'halter', 'halter neck', 'halter-neck', 'halterneck',
  // he
  'קולר', 'צווארון קולר',
  // ar
  'ياقة هالتر', 'رقبة هالتر',
  // de
  'neckholder',
  // es
  'cuello halter', 'escote halter', 'cuello atado al cuello',
  // fr
  'col halter', 'dos nu',
  // hi
  'हॉल्टर', 'हॉल्टर नेक',
  // it
  "scollo all'americana", 'scollo halter', 'all’americana',
  // ja
  'ホルターネック',
  // ko
  '홀터넥',
  // nl
  'halternek', 'halterhals',
  // pt
  'frente única', 'gola halter',
  // ru
  'американская пройма', 'халтер', 'хальтер',
  // zh
  '挂脖', '挂脖领',
]);

const RE_HIGH_NECK = buildUnicodeTermRegex([
  // en
  'turtleneck', 'turtle neck', 'mock neck', 'mock-neck', 'high neck', 'high-neck',
  'roll neck', 'roll-neck', 'funnel neck', 'funnel', 'stand collar',
  // he
  'גולף', 'צווארון גולף', 'צווארון גבוה', 'צווארון עומד', 'צווארון מוגבה',
  // ar
  'ياقة عالية', 'ياقة مرتفعة', 'رقبة عالية', 'ياقة قائمة',
  // de
  'rollkragen', 'stehkragen', 'hochgeschlossen', 'hochgeschlossene', 'turtleneck',
  // es
  'cuello alto', 'cuello cisne', 'cuello tortuga', 'cuello vuelto', 'cuello elevado',
  // fr
  'col roulé', 'col montant', 'col cheminée',
  // hi
  'टर्टलनेक', 'हाई-नेक', 'हाई नेक', 'मॉक नेक', 'कॉलर-नेक ऊँचा',
  // it
  'dolcevita', 'collo alto', 'lupetto',
  // ja
  'タートルネック', 'ハイネック', 'モックネック', 'スタンドカラー',
  // ko
  '터틀넥', '하이넥', '모크넥', '목폴라',
  // nl
  'coltrui', 'hoge hals', 'hooggesloten', 'opstaande kraag',
  // pt
  'gola alta', 'gola rolê',
  // ru
  'водолазка', 'высокий воротник', 'высоким воротником', 'гольф',
  // zh
  '高领', '半高领', '堆堆领',
]);

const RE_CREW_NECK = buildUnicodeTermRegex([
  // en
  'crew neck', 'crew-neck', 'crewneck', 'round neck', 'round-neck',
  // he
  'צווארון עגול', 'פתח עגול', 'מחשוף עגול',
  // ar
  'ياقة دائرية', 'قبة دائرية', 'فتحة دائرية', 'دائري الرقبة',
  // de
  'rundhals', 'rundhalsausschnitt', 'rundhals-ausschnitt',
  // es
  'cuello redondo', 'cuello a la caja', 'cuello caja',
  // fr
  'col rond',
  // hi
  'क्रू-नेक', 'क्रू नेक', 'राउंड नेक', 'गोल गला',
  // it
  'girocollo', 'scollo tondo', 'scollo rotondo',
  // ja
  'クルーネック', '丸首', 'ラウンドネック',
  // ko
  '크루넥', '라운드넥', '라운드 넥',
  // nl
  'ronde hals',
  // pt
  'gola careca', 'gola redonda', 'decote careca',
  // ru
  'круглый вырез', 'круглым вырезом', 'под горло',
  // zh
  '圆领',
]);

const RE_SHAWL_COLLAR = buildUnicodeTermRegex([
  // en
  'shawl collar', 'shawl-collar',
  // he
  'צווארון שאל',
  // ar
  'ياقة شال',
  // de
  'schalkragen',
  // es
  'cuello chal',
  // fr
  'col châle',
  // hi
  'शॉल-कॉलर', 'शॉल कॉलर',
  // it
  'collo a scialle',
  // ja
  'ショールカラー',
  // ko
  '숄카라', '숄 칼라',
  // nl
  'sjaalkraag',
  // pt
  'gola xale',
  // ru
  'шалевый воротник', 'шалевым воротником',
  // zh
  '青果领',
]);

const RE_TEE_GARMENT = buildUnicodeTermRegex([
  // en
  't-shirt', 't-shirts', 't shirt', 't shirts', 'tshirt', 'tshirts', 'tee', 'tees', 'tee-shirt', 'tee-shirts',
  'crewneck tee',
  // he
  'טי שירט', 'טי-שירט', 'חולצת טי', 'חולצות טי', 'טישירט', 'טריקו',
  // ar
  'تي شيرت', 'تي-شيرت', 'تي شيرتات', 'تيشيرت', 'تيشيرتات',
  // de
  't-shirt', 't-shirts', 'langarmshirt', 'rundhals-t-shirt', 'rundhalsshirt',
  // es
  'camiseta', 'camisetas', 'playera', 'playeras', 'polera', 'remera',
  // fr
  't-shirt', 't-shirts', 'tee-shirt', 'tee-shirts',
  // hi
  'टी-शर्ट', 'टी शर्ट',
  // it
  't-shirt', 'maglietta', 'magliette',
  // ja
  'tシャツ', 'Ｔシャツ', 'ティーシャツ', 'カットソー',
  // ko
  '티셔츠', '반팔티', '긴팔티',
  // nl
  't-shirt', 't-shirts', 'shirt met lange mouwen',
  // pt
  'camiseta', 'camisetas', 't-shirt', 't-shirts',
  // ru
  'футболка', 'футболки', 'лонгслив',
  // zh
  't恤', 't 恤', 'ｔ恤', 't恤衫', '打底衫',
]);

const RE_KNIT_OR_TANK_NON_COLLARED = buildUnicodeTermRegex([
  // en
  'sweatshirt', 'sweatshirts', 'hoodie', 'hoodies', 'pullover', 'pullovers',
  'sweater', 'sweaters', 'jumper', 'tank', 'tank top', 'tank tops', 'tanktop', 'tanktops', 'camisole',
  // he
  'סווטשירט', 'סווטשירטים', 'סווטשרט', "קפוצ'ון", 'קפוצ׳ון', 'קפוצ’ון', "קפוצ'ונים",
  'סוודר', 'סוודרים', 'גופיה', 'גופייה', 'גופיות',
  // ar
  'سويت شيرت', 'سويتشيرت', 'سترات رياضية ثقيلة', 'سترة رياضية', 'هودي',
  'بلوفر', 'كنزة', 'كنزات', 'سويتر', 'توب بدون أكمام', 'قميص بدون أكمام', 'قمصان بدون أكمام',
  // de
  'sweatshirt', 'sweatshirts', 'hoodie', 'hoodies', 'kapuzenpullover', 'pullover',
  'rundhalspullover', 'feinstrick-pullover', 'tanktop', 'tanktops', 'trägertop', 'unterhemd',
  // es
  'sudadera', 'sudaderas', 'suéter', 'jersey', 'camiseta de tirantes', 'camiseta sin mangas',
  // fr
  'sweatshirt', 'sweatshirts', 'sweat', 'sweat à capuche', 'pull', 'pull-over',
  'débardeur', 'débardeurs', 'caraco',
  // hi
  'हुडी', 'स्वेटर', 'स्वेटशर्ट', 'पुलओवर', 'टैंक टॉप', 'बिना आस्तीन की कमीज',
  // it
  'felpa', 'felpe', 'maglione', 'maglioni', 'maglia', 'canotta', 'canotte', 'canottiera',
  // ja
  'スウェット', 'パーカー', 'トレーナー', 'セーター', 'ニット', 'プルオーバー', 'タンクトップ', 'キャミソール',
  // ko
  '맨투맨', '스웨트셔츠', '후드', '후드티', '스웨터', '니트', '풀오버', '탱크탑', '민소매', '나시',
  // nl
  'sweatshirt', 'sweatshirts', 'capuchon', 'capuchontrui', 'trui', 'truien',
  'tanktop', 'tanktops', 'mouwloos hemd', 'hemdje',
  // pt
  'moletom', 'blusão', 'suéter', 'sueter', 'regata', 'camisola de alças', 'camisolas de alças', 'tricot',
  // ru
  'свитшот', 'свитшоты', 'худи', 'толстовка', 'свитер', 'джемпер', 'пуловер', 'майка', 'майки',
  // zh
  '卫衣', '连帽衫', '毛衣', '针织衫', '套头衫', '套头毛衣', '背心', '吊带', '吊带衫',
]);

const RE_POLO_SHIRT = buildUnicodeTermRegex([
  // en / universal
  'polo', 'polo shirt', 'poloshirt', 'golf shirt', 'rugby shirt', 'pique', 'piqué',
  // he
  'פולו', 'חולצת פולו',
  // ar
  'بولو', 'قميص بولو',
  // de
  'polohemd',
  // fr
  'chemise polo', 'polo en piqué',
  // hi
  'पोलो', 'पोलो शर्ट', 'पोलो टी-शर्ट',
  // ja
  'ポロ', 'ポロシャツ',
  // ko
  '폴로', '폴로 셔츠', '폴로셔츠', '카라티',
  // nl
  'poloshirt',
  // pt
  'camisa polo',
  // ru
  'поло', 'рубашка поло',
  // zh
  'polo衫', '保罗衫',
]);

const RE_MANDARIN_COLLAR = buildUnicodeTermRegex([
  'mandarin', 'mandarin collar', 'mao', 'mao collar', 'band collar',
  'צווארון סיני', 'צווארון מנדרין',
  'ياقة صينية', 'ياقة ماندارين',
  'stehkragen', 'maokragen',
  'cuello mao',
  'col mao', 'col officier',
  'मैंडरिन कॉलर',
  'collo alla coreana', 'alla coreana',
  'マオカラー', 'バンドカラー',
  '차이나 카라', '만다린 카라',
  'gola padre', 'gola mandarim',
  'воротник-стойка', 'воротник стойка', 'воротник мандарин',
  '立领衬衫', '中华立领',
]);

const RE_COLLARED_SHIRT = buildUnicodeTermRegex([
  // en
  'dress shirt', 'oxford', 'button-down', 'button down', 'button-up', 'button up', 'collared',
  'shirt collar', 'flannel', 'chambray', 'linen shirt', 'denim shirt', 'poplin shirt',
  'point collar', 'spread collar', 'camp collar', 'cuban collar', 'mandarin collar', 'mao collar', 'band collar',
  // he
  'מכופתרת', 'מכופתר', 'חולצת כפתורים', 'חולצה אלגנטית', 'חולצת אוקספורד', 'אוקספורד',
  'צווארון מכופתר', 'צווארון פולו', 'צווארון כפתורים', 'צווארון מחויט', 'צווארון חולצה',
  'צווארון קלאסי', 'צווארון פתוח', 'צווארון סיני', 'צווארון מנדרין', 'שמברה',
  // ar
  'قميص بأزرار', 'قميص أكسفورد', 'أكسفورد', 'قميص رسمي', 'قميص كلاسيكي', 'قميص كتان',
  'قميص جينز', 'قميص دنيم', 'قميص فلانيل', 'قميص شامبراي', 'بأزرار أمامية',
  'ياقة قميص', 'ياقة كلاسيكية', 'ياقة بولو', 'ياقة ماندارين', 'ياقة صينية', 'شامبراي',
  // de
  'button-down-hemd', 'oxford-hemd', 'anzughemd', 'businesshemd', 'freizeithemd',
  'leinenhemd', 'flanellhemd', 'jeanshemd', 'hemd', 'hemdkragen', 'polokragen',
  'kentkragen', 'button-down-kragen', 'chambray',
  // es
  'camisa', 'camisa oxford', 'camisa abotonada', 'camisa con botones', 'camisa de botones',
  'camisa de vestir', 'camisa de lino', 'camisa vaquera', 'camisa de franela', 'abotonada',
  'cuello camisero', 'cuello inglés', 'cuello italiano', 'cuello mao', 'cuello polo', 'cuello abotonado',
  'cambray',
  // fr
  'chemise', 'chemise boutonnée', 'chemise oxford', 'chemise habillée', 'chemise en lin',
  'chemise en jean', 'chemise en flanelle', 'boutonnée', 'col chemise', 'col classique',
  'col boutonné', 'col italien', 'col français', 'col mao', 'col officier', 'col polo',
  // hi
  'ऑक्सफोर्ड शर्ट', 'ऑक्सफ़ोर्ड शर्ट', 'ऑक्सफोर्ड', 'ऑक्सफ़ोर्ड', 'बटन-डाउन', 'बटन डाउन',
  'ड्रेस शर्ट', 'फॉर्मल शर्ट', 'फ़ॉर्मल शर्ट', 'लिनन-कॉटन शर्ट', 'लिनन शर्ट', 'डेनिम शर्ट',
  'फ्लैनल शर्ट', 'कॉलर शर्ट', 'कॉलर वाली शर्ट', 'कमीज़', 'कमीज', 'कैंब्रे',
  // it
  'camicia', 'camicia oxford', 'camicia button-down', 'camicia elegante', 'camicia con bottoni',
  'camicia di lino', 'camicia di jeans', 'camicia di flanella', 'collo francese', 'collo italiano',
  'collo alla coreana', 'collo button-down', 'collo polo', 'collo camicia', 'colletto',
  // ja
  'ドレスシャツ', 'ワイシャツ', 'yシャツ', 'カッターシャツ', 'オックスフォード', 'オックスフォードシャツ',
  'ボタンダウン', 'ボタンダウンシャツ', 'フランネルシャツ', 'リネンシャツ', 'リネンコットンシャツ',
  'デニムシャツ', 'シャンブレー', '襟付き', 'えり付き', 'レギュラーカラー', 'ワイドカラー',
  'オープンカラー', 'バンドカラー', 'マオカラー',
  // ko
  '드레스 셔츠', '와이셔츠', '옥스포드', '옥스포드 셔츠', '버튼다운', '플란넬 셔츠',
  '린넨 셔츠', '데님 셔츠', '차이나 카라', '만다린 카라', '카라 셔츠', '단추 셔츠', '샴브레이',
  // nl
  'overhemd', 'oxford-overhemd', 'button-down overhemd', 'overhemdkraag', 'polokraag',
  'button-downkraag', 'knoopsluiting', 'flanellen overhemd', 'linnen overhemd', 'spijkeroverhemd',
  // pt
  'camisa', 'camisa social', 'camisa oxford', 'camisa abotoada', 'camisa de botões',
  'camisa com botões', 'camisa de linho', 'camisa jeans', 'camisa flanela', 'abotoada',
  'gola polo', 'gola social', 'gola padre', 'gola mandarim', 'gola italiana', 'colarinho', 'cambraia',
  // ru
  'рубашка', 'сорочка', 'оксфордская рубашка', 'рубашка оксфорд', 'рубашка на пуговицах',
  'классическая рубашка', 'фланелевая рубашка', 'джинсовая рубашка', 'льняная рубашка',
  'на пуговицах', 'отложной воротник', 'рубашечный воротник', 'воротник поло',
  'воротник-стойка', 'воротник стойка', 'воротник мандарин', 'шамбре',
  // zh
  '衬衫', '衬衣', '牛津衬衫', '牛津纺', '扣领衬衫', '纽扣衬衫', '正装衬衫', '商务衬衫',
  '古巴领', '翻领衬衫', '尖领', '立领衬衫', '中华立领', '法兰绒衬衫', '牛仔衬衫',
  '亚麻衬衫', '有领', '香北罗',
]);

const RE_BLAZER_LAPEL_TOP = buildUnicodeTermRegex([
  'blazer', 'suit jacket', 'sport coat', 'tuxedo',
  'בלייזר', 'מקטורן',
  'بليزر', 'سترة رسمية',
  'sakko',
  'americana',
  'veste de costume',
  'ब्लेज़र', 'ब्लेजर',
  'giacca elegante',
  'ブレザー',
  '블레이저',
  'colbert',
  'пиджак', 'блейзер',
  '西装外套', '西装',
]);

export function hasExplicitNonCollaredNeckline(text) {
  if (!text) return false;
  return (
    hasUnicodeTerm(text, RE_OFF_SHOULDER_NECKLINE) ||
    hasUnicodeTerm(text, RE_SWEETHEART_NECKLINE) ||
    hasUnicodeTerm(text, RE_STRAPLESS_NECKLINE) ||
    hasUnicodeTerm(text, RE_V_NECK) ||
    hasUnicodeTerm(text, RE_SCOOP_NECK) ||
    hasUnicodeTerm(text, RE_SQUARE_NECK) ||
    hasUnicodeTerm(text, RE_BOAT_NECK) ||
    hasUnicodeTerm(text, RE_HALTER_NECK) ||
    hasUnicodeTerm(text, RE_HIGH_NECK) ||
    hasUnicodeTerm(text, RE_CREW_NECK) ||
    hasUnicodeTerm(text, RE_SHAWL_COLLAR)
  );
}

export function isPoloShirtText(text) {
  if (!text) return false;
  if (hasExplicitNonCollaredNeckline(text)) return false;
  if (hasUnicodeTerm(text, RE_KNIT_OR_TANK_NON_COLLARED)) return false;
  return hasUnicodeTerm(text, RE_POLO_SHIRT);
}

export function isNonCollaredTopText(text) {
  if (!text) return false;
  if (hasExplicitNonCollaredNeckline(text)) return true;
  if (hasUnicodeTerm(text, RE_KNIT_OR_TANK_NON_COLLARED)) return true;
  if (hasUnicodeTerm(text, RE_TEE_GARMENT) && !hasUnicodeTerm(text, RE_POLO_SHIRT)) return true;
  return false;
}

export function isCollaredShirtText(text) {
  if (!text) return false;
  if (isNonCollaredTopText(text)) return false;
  return hasUnicodeTerm(text, RE_POLO_SHIRT) || hasUnicodeTerm(text, RE_COLLARED_SHIRT);
}

export function detectExplicitNecklineStyleFromText(text, primaryText = '') {
  if (!text) return null;
  if (hasUnicodeTerm(text, RE_OFF_SHOULDER_NECKLINE)) return 'off_shoulder';
  if (hasUnicodeTerm(text, RE_SWEETHEART_NECKLINE)) return 'sweetheart';
  if (hasUnicodeTerm(text, RE_STRAPLESS_NECKLINE)) return 'strapless';
  if (hasUnicodeTerm(text, RE_V_NECK)) return 'v_neck';
  if (hasUnicodeTerm(text, RE_SCOOP_NECK)) return 'scoop';
  if (hasUnicodeTerm(text, RE_SQUARE_NECK)) return 'square';
  if (hasUnicodeTerm(text, RE_BOAT_NECK)) return 'boat_neck';
  if (hasUnicodeTerm(text, RE_HALTER_NECK)) return 'halter';
  if (hasUnicodeTerm(text, RE_HIGH_NECK)) return 'high_neck';
  const blazerHay = primaryText || text;
  if (
    !hasUnicodeTerm(text, RE_HIGH_NECK) &&
    !hasUnicodeTerm(text, RE_MANDARIN_COLLAR) &&
    hasUnicodeTerm(blazerHay, RE_BLAZER_LAPEL_TOP)
  ) {
    return 'v_neck';
  }
  if (hasUnicodeTerm(text, RE_CREW_NECK)) return 'crew_neck';
  if (hasUnicodeTerm(text, RE_POLO_SHIRT) && !hasUnicodeTerm(text, RE_KNIT_OR_TANK_NON_COLLARED)) {
    return 'collared';
  }
  if (
    hasUnicodeTerm(text, RE_TEE_GARMENT) ||
    hasUnicodeTerm(text, RE_KNIT_OR_TANK_NON_COLLARED) ||
    hasUnicodeTerm(text, RE_SHAWL_COLLAR)
  ) {
    return null;
  }
  if (hasUnicodeTerm(text, RE_COLLARED_SHIRT)) return 'collared';
  return null;
}

export function detectNecklineStyleFromText(text, primaryText = '') {
  if (!text) return 'crew_neck';
  const explicit = detectExplicitNecklineStyleFromText(text, primaryText);
  if (explicit) return explicit;
  return 'crew_neck';
}
