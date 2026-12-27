/** Visible examples only. Never write these suggestions into product values. */
type Language = "ar" | "en";
type ExamplePair = readonly [ar: string, en: string];

const PRODUCT_EXAMPLES: Readonly<Record<string, ExamplePair>> = {
  title: ["Samsung Galaxy S25 – 256GB – أسود", "Samsung Galaxy S25 – 256GB – Black"],
  titleAr: ["سامسونج جالاكسي S25، مساحة 256 جيجابايت، أسود", "سامسونج جالاكسي S25، مساحة 256 جيجابايت، أسود"],
  description: ["هاتف بشاشة AMOLED وذاكرة 256GB؛ اذكر المواصفات المؤكدة فقط", "Smartphone with AMOLED display and 256GB storage; include verified facts only"],
  descriptionAr: ["هاتف ذكي بشاشة AMOLED وذاكرة 256 جيجابايت؛ اكتب المعلومات المؤكدة", "هاتف ذكي بشاشة AMOLED وذاكرة 256 جيجابايت؛ اكتب المعلومات المؤكدة"],
  productType: ["هاتف ذكي", "Smartphone"],
  tags: ["Samsung, Android, 256GB", "Samsung, Android, 256GB"],
  price: ["899.00", "899.00"],
  compareAt: ["949.00", "949.00"],
  sku: ["GALAXY-S25-256-BLK", "GALAXY-S25-256-BLK"],
  barcode: ["1234567890123 (شكل توضيحي فقط؛ أدخل الرمز الحقيقي)", "1234567890123 (format only; enter the real barcode)"],
  stock: ["12", "12"],
  seoTitle: ["Samsung Galaxy S25 256GB | Space Call", "Samsung Galaxy S25 256GB | Space Call"],
  seoDescription: ["اكتشف مواصفات Samsung Galaxy S25 وتوافره وسعره لدى Space Call", "Explore Samsung Galaxy S25 specifications, price and availability at Space Call"],
  variantStorage: ["256 GB", "256 GB"],
  brandId: ["Apple أو Samsung (اختر علامة موجودة)", "Apple or Samsung (select an existing brand)"],
  categoryId: ["الهواتف أو السماعات (اختر التصنيف الصحيح)", "Smartphones or Earbuds (choose the matching category)"],
  status: ["مسودة: مخفي، نشط: ظاهر، مؤرشف: غير معروض", "Draft: hidden, Active: public, Archived: removed from listing"],
  collection: ["منتجات جديدة أو عروض الأسبوع", "New arrivals or Weekly deals"],
  categorySearch: ["هواتف", "Smartphones"],
  brandSearch: ["Samsung", "Samsung"],
  collectionSearch: ["أحدث المنتجات", "New arrivals"],
  packageLabel: ["30 يوم + 1$ رصيد", "30 Days + $1 Credit"],
  packageGroup: ["كروت مسبقة الدفع", "Prepaid vouchers"],
  packagePrice: ["3.34", "3.34"],
  packageCompareAt: ["3.50", "3.50"],
  image: ["صورة أمامية واضحة للمنتج بخلفية نظيفة", "Clear front-facing product photo on a clean background"],
};

const SPECIFICATION_EXAMPLES: Readonly<Record<string, ExamplePair>> = {
  display_size: ["6.7", "6.7"],
  display_type: ["AMOLED", "AMOLED"],
  display_protection: ["Corning Gorilla Glass 7i", "Corning Gorilla Glass 7i"],
  display_brightness: ["3200 nits", "3200 nits"],
  expandable_storage: ["لا يوجد", "Not supported"],
  camera_features: ["Leica Summilux", "Leica Summilux"],
  wireless_charging: ["50W لاسلكي", "50W wireless"],
  wifi: ["Wi-Fi 7", "Wi-Fi 7"],
  nfc: ["نعم", "Yes"],
  build_materials: ["إطار ألمنيوم وظهر زجاجي", "Aluminium frame, glass back"],
  biometrics: ["بصمة تحت الشاشة، التعرف على الوجه", "In-display fingerprint, face unlock"],
  speakers: ["4 مكبرات ستيريو", "Quad stereo speakers"],
  touchscreen: ["لا", "No"],
  webcam: ["1080p FHD", "1080p FHD"],
  keyboard_backlight: ["نعم، إضاءة بيضاء", "Yes, white backlight"],
  calls: ["مكالمات بلوتوث", "Bluetooth calls"],
  nfc_payments: ["نعم", "Yes"],
  display_resolution: ["2400 × 1080", "2400 × 1080"],
  refresh_rate: ["120", "120"],
  chipset: ["Snapdragon 8 Gen 3", "Snapdragon 8 Gen 3"],
  processor: ["Intel Core i7-13620H", "Intel Core i7-13620H"],
  ram: ["12", "12"],
  storage: ["256", "256"],
  operating_system: ["Android 15", "Android 15"],
  rear_camera: ["50 MP + 12 MP", "50 MP + 12 MP"],
  front_camera: ["12 MP", "12 MP"],
  video_recording: ["4K بمعدل 60fps", "4K at 60fps"],
  battery_capacity: ["5000", "5000"],
  charging_power: ["45", "45"],
  network: ["5G", "5G"],
  sim_type: ["Nano-SIM + eSIM", "Nano-SIM + eSIM"],
  water_resistance: ["IP68", "IP68"],
  stylus_support: ["نعم، قلم متوافق", "Yes, compatible stylus"],
  connectivity: ["Bluetooth 5.3، Wi-Fi 6", "Bluetooth 5.3, Wi-Fi 6"],
  graphics: ["NVIDIA RTX 4060", "NVIDIA RTX 4060"],
  ports: ["USB-C × 2، USB-A × 1", "2 × USB-C, 1 × USB-A"],
  weight: ["1.5", "1.5"],
  keyboard_layout: ["US English", "US English"],
  form_factor: ["داخل الأذن", "In-ear"],
  driver_size: ["10", "10"],
  noise_cancellation: ["ANC", "ANC"],
  audio_codecs: ["AAC, SBC, LDAC", "AAC, SBC, LDAC"],
  bluetooth_version: ["5.3", "5.3"],
  multipoint: ["نعم", "Yes"],
  playback_time: ["8", "8"],
  battery_with_case: ["30", "30"],
  charging_port: ["USB-C", "USB-C"],
  microphones: ["3 ميكروفونات", "3 microphones"],
  call_features: ["تقليل ضوضاء المكالمات", "Call noise reduction"],
  case_size: ["44", "44"],
  health_sensors: ["نبض القلب، SpO₂", "Heart rate, SpO₂"],
  gps: ["GPS مدمج", "Built-in GPS"],
  sports_modes: ["جري، مشي، سباحة", "Running, walking, swimming"],
  compatibility: ["Android 10+ و iOS 16+", "Android 10+ and iOS 16+"],
  battery_life: ["7", "7"],
  charging_type: ["شحن مغناطيسي", "Magnetic charging"],
  max_output: ["65", "65"],
  port_count: ["2", "2"],
  protocols: ["USB PD 3.0، PPS", "USB PD 3.0, PPS"],
  gan: ["نعم", "Yes"],
  input_voltage: ["100–240V AC", "100–240V AC"],
  cable_included: ["نعم، USB-C", "Yes, USB-C"],
  safety_certification: ["CE, FCC", "CE, FCC"],
  output_power: ["20", "20"],
  speaker_configuration: ["2 × 10W", "2 × 10W"],
  frequency_response: ["20 Hz – 20 kHz", "20 Hz – 20 kHz"],
  audio_features: ["ستيريو، معادل صوت", "Stereo, equalizer"],
  platform: ["PlayStation 5", "PlayStation 5"],
  max_resolution: ["4K (3840 × 2160)", "4K (3840 × 2160)"],
  response_time: ["5", "5"],
  vesa: ["100 × 100 مم", "100 × 100 mm"],
  speaker_support: ["سماعتان بقدرة 2 واط", "2 × 2 W speakers"],
  dimensions: ["60 × 30 × 7 مم", "60 × 30 × 7 mm"],
  finish: ["مطفي", "Matte"],
  attachment_type: ["تثبيت بالكبس", "Snap-on"],
  hdr: ["HDR10", "HDR10"],
  included_accessories: ["وحدة تحكم وكابل HDMI", "Controller and HDMI cable"],
  input_power: ["30", "30"],
  display: ["شاشة نسبة البطارية", "Battery percentage display"],
  connector_a: ["USB-C", "USB-C"],
  connector_b: ["USB-C", "USB-C"],
  length: ["1.5", "1.5"],
  max_power: ["100", "100"],
  data_speed: ["480 Mbps", "480 Mbps"],
  material: ["نايلون مضفّر", "Braided nylon"],
  // Headphone keys used by the template seeded in the database.
  driver: ["40 مم", "40 mm"],
  fit: ["فوق الأذن", "Over-ear"],
  bluetooth: ["5.3", "5.3"],
  codecs: ["AAC, SBC, LDAC", "AAC, SBC, LDAC"],
  connection: ["Bluetooth + 3.5 مم", "Bluetooth + 3.5 mm"],
  charging: ["USB-C", "USB-C"],
  // TVs and projectors
  smart_platform: ["Google TV", "Google TV"],
  voice_assistant: ["Google Assistant", "Google Assistant"],
  hdmi_ports: ["3 (HDMI 2.1)", "3 (HDMI 2.1)"],
  usb_ports: ["2", "2"],
  brightness: ["500", "500"],
  projection_size: ["40 – 150", "40 – 150"],
  contrast_ratio: ["3000:1", "3000:1"],
  // Scales
  scale_type: ["ميزان ذكي لتحليل الجسم", "Body composition (smart)"],
  max_capacity: ["180", "180"],
  precision: ["0.1 كغ", "0.1 kg"],
  body_metrics: ["الدهون، العضلات، الماء، BMI", "Body fat, muscle, water, BMI"],
  unit_options: ["kg / lb", "kg / lb"],
  platform_material: ["زجاج مقسّى", "Tempered glass"],
  power_source: ["بطاريات AAA", "AAA batteries"],
  app_connectivity: ["Bluetooth", "Bluetooth"],
  // Cameras
  sensor_resolution: ["12", "12"],
  max_video_resolution: ["4K بمعدل 60fps", "4K at 60fps"],
  field_of_view: ["155°", "155°"],
  stabilization: ["إلكتروني (EIS)", "Electronic (EIS)"],
  night_vision: ["نعم", "Yes"],
  storage_media: ["microSD حتى 256GB", "microSD up to 256GB"],
  // Routers
  wifi_standard: ["Wi-Fi 6 (802.11ax)", "Wi-Fi 6 (802.11ax)"],
  wifi_speed: ["AX3000", "AX3000"],
  bands: ["ثنائي النطاق", "Dual-band"],
  coverage: ["150", "150"],
  wan_ports: ["1 × 1 GbE", "1 × 1 GbE"],
  lan_ports: ["3 × 1 GbE", "3 × 1 GbE"],
  sim_support: ["شريحة 4G LTE", "4G LTE SIM"],
  mesh_support: ["نعم", "Yes"],
  max_devices: ["128", "128"],
  // Keyboards & mice
  peripheral_type: ["كيبورد وماوس", "Keyboard + mouse combo"],
  switch_type: ["ميكانيكي (أحمر)", "Mechanical (red)"],
  dpi: ["16000", "16000"],
  rgb: ["نعم", "Yes"],
  // Memory cards & drives
  storage_type: ["microSD", "microSD"],
  capacity: ["128", "128"],
  read_speed: ["170", "170"],
  write_speed: ["90", "90"],
  interface: ["UHS-I", "UHS-I"],
  speed_class: ["U3 · V30 · A2", "U3 · V30 · A2"],
  // Personal care
  device_type: ["سشوار", "Hair dryer"],
  power: ["2000", "2000"],
  heat_settings: ["3 درجات حرارة × سرعتين", "3 heat × 2 speed"],
  attachments: ["فوهة تركيز وناشر", "Concentrator and diffuser"],
  runtime: ["60", "60"],
  wet_dry: ["نعم", "Yes"],
  // Keys used by the category templates saved in the live database. They are
  // named differently from the starter presets above ("screen" not
  // "display_size"), so without these the form fell back to unrelated phone
  // or hair-dryer examples. "key|unit" entries apply to that unit only, and
  // "key|" to a field saved without a unit, where the example carries it.
  screen: ["6.7", "6.7"],
  "screen|": ["6.7 إنش", "6.7 inches"],
  resolution: ["2400 × 1080", "2400 × 1080"],
  battery: ["5000", "5000"],
  "battery|": ["5000 mAh", "5000 mAh"],
  "charging|w": ["45", "45"],
  stylus: ["نعم، قلم متوافق", "Yes, compatible stylus"],
  os: ["Android 15", "Android 15"],
  sensors: ["نبض القلب، SpO₂، GPS", "Heart rate, SpO₂, GPS"],
  output: ["65", "65"],
  "output|": ["65 W", "65 W"],
  input: ["100–240V AC", "100–240V AC"],
  plug: ["قابس أوروبي (Type C)", "European plug (Type C)"],
  data_rate: ["480 Mbps", "480 Mbps"],
  frame_rate: ["120", "120"],
  controller: ["يد تحكم لاسلكية واحدة", "1 wireless controller"],
  disc_drive: ["نعم (Blu-ray)", "Yes (Blu-ray)"],
  accessory_type: ["كفر حماية", "Protective case"],
  bag_type: ["حقيبة ظهر", "Backpack"],
  device_fit: ["15.6", "15.6"],
  "device_fit|": ["حتى 15.6 إنش", "Up to 15.6 inches"],
  pockets: ["جيب رئيسي، جيب لابتوب، جيبين جانبيين", "Main pocket, laptop sleeve, 2 side pockets"],
  genre: ["أكشن ومغامرات", "Action-adventure"],
  edition: ["Standard Edition", "Standard Edition"],
  players: ["1–4 لاعبين", "1–4 players"],
  format: ["قرص Blu-ray", "Blu-ray disc"],
  region: ["أوروبا (PAL)", "Europe (PAL)"],
  languages: ["العربية، الإنكليزية", "Arabic, English"],
  age_rating: ["PEGI 16", "PEGI 16"],
  "case_size|": ["44 مم", "44 mm"],
  "weight|": ["1.5 كغ", "1.5 kg"],
  "length|": ["1 م", "1 m"],
  "battery_life|": ["8 ساعات", "8 hours"],
  "capacity|mah": ["20000", "20000"],
  "capacity|": ["128 GB", "128 GB"],
};

const UNIT_EXAMPLES: Readonly<Record<string, ExamplePair>> = {
  gb: ["12", "12"],
  tb: ["1", "1"],
  mb: ["512", "512"],
  mah: ["5000", "5000"],
  wh: ["60", "60"],
  w: ["65", "65"],
  hz: ["120", "120"],
  inches: ["6.7", "6.7"],
  inch: ["6.7", "6.7"],
  mm: ["10", "10"],
  cm: ["15", "15"],
  g: ["250", "250"],
  kg: ["1.5", "1.5"],
  m: ["1.5", "1.5"],
  hours: ["8", "8"],
  days: ["7", "7"],
  minutes: ["60", "60"],
  bluetooth: ["5.3", "5.3"],
  mp: ["12", "12"],
  dpi: ["16000", "16000"],
  "mb/s": ["150", "150"],
  "ansi lumens": ["500", "500"],
  m2: ["150", "150"],
};

type GeneralExamples = {
  /** Product name used in the SEO examples. */
  name: string;
  productType: ExamplePair;
  tags: string;
  price: string;
  compareAt: string;
  sku: string;
  brands: ExamplePair;
  category: ExamplePair;
  /** Storage or capacity option, for types that offer one. */
  variant?: string;
};

function generalExamples(entry: GeneralExamples): Readonly<Record<string, ExamplePair>> {
  return {
    productType: entry.productType,
    tags: [entry.tags, entry.tags],
    price: [entry.price, entry.price],
    compareAt: [entry.compareAt, entry.compareAt],
    sku: [entry.sku, entry.sku],
    seoTitle: [`${entry.name} | Space Call`, `${entry.name} | Space Call`],
    seoDescription: [
      `اكتشف مواصفات ${entry.name} وتوافره وسعره لدى Space Call`,
      `Explore ${entry.name} specifications, price and availability at Space Call`,
    ],
    brandId: [`${entry.brands[0]} (اختر علامة موجودة)`, `${entry.brands[1]} (select an existing brand)`],
    categoryId: [`${entry.category[0]} (اختر التصنيف الصحيح)`, `${entry.category[1]} (choose the matching category)`],
    ...(entry.variant ? { variantStorage: [entry.variant, entry.variant] as const } : {}),
    categorySearch: entry.category,
    brandSearch: [firstChoice(entry.brands[0], " أو "), firstChoice(entry.brands[1], " or ")],
  };
}

function firstChoice(text: string, separator: string): string {
  return text.split(separator)[0].trim();
}

type ServiceExamples = {
  /** Service name used in the SEO examples, as [Arabic, English]. */
  name: ExamplePair;
  productType: ExamplePair;
  tags: string;
  category: ExamplePair;
  /** Brand choices, for services that have one (not Alfa or Touch). */
  brands?: ExamplePair;
  /** Package name, tab, price and compare-at price shown in Packages & prices. */
  packageLabel: ExamplePair;
  packageGroup: ExamplePair;
  packagePrice: string;
  packageCompareAt: string;
};

/**
 * Digital services are sold by package, so their examples name a plan and a
 * value instead of a phone, and the SEO text talks about buying the service.
 */
function serviceExamples(entry: ServiceExamples): Readonly<Record<string, ExamplePair>> {
  return {
    productType: entry.productType,
    tags: [entry.tags, entry.tags],
    seoTitle: [`${entry.name[0]} | Space Call`, `${entry.name[1]} | Space Call`],
    seoDescription: [
      `اشتري ${entry.name[0]} أونلاين، اختار الباقة وادفع بسهولة لدى Space Call`,
      `Buy ${entry.name[1]} online: pick a package and pay easily at Space Call`,
    ],
    categoryId: [`${entry.category[0]} (اختر التصنيف الصحيح)`, `${entry.category[1]} (choose the matching category)`],
    categorySearch: entry.category,
    collectionSearch: entry.category,
    ...(entry.brands ? {
      brandId: [`${entry.brands[0]} (اختر علامة موجودة)`, `${entry.brands[1]} (select an existing brand)`] as const,
      brandSearch: [firstChoice(entry.brands[0], " أو "), firstChoice(entry.brands[1], " or ")] as const,
    } : {}),
    packageLabel: entry.packageLabel,
    packageGroup: entry.packageGroup,
    packagePrice: [entry.packagePrice, entry.packagePrice],
    packageCompareAt: [entry.packageCompareAt, entry.packageCompareAt],
  };
}

/**
 * SKU, tags, SEO, price, brand and category examples for each product type, so
 * a power bank is not offered "GALAXY-S25-256-BLK". Phones and products
 * without a type keep the general (phone) examples above.
 */
const TYPE_PRODUCT_EXAMPLES: Readonly<Record<string, Readonly<Record<string, ExamplePair>>>> = {
  "alfa-recharge": serviceExamples({
    name: ["تعبئة ألفا", "Alfa recharge"], productType: ["تعبئة رصيد", "Mobile recharge"],
    tags: "Alfa, Recharge, Prepaid", category: ["ألفا", "Alfa"],
    packageLabel: ["30 يوم + 1$ رصيد", "30 Days + $1 Credit"], packageGroup: ["كروت مسبقة الدفع", "Prepaid vouchers"],
    packagePrice: "3.34", packageCompareAt: "3.50",
  }),
  "touch-recharge": serviceExamples({
    name: ["تعبئة تاتش", "Touch recharge"], productType: ["تعبئة رصيد", "Mobile recharge"],
    tags: "Touch, Recharge, Prepaid", category: ["تاتش", "Touch"],
    packageLabel: ["30 يوم + 1$ رصيد", "30 Days + $1 Credit"], packageGroup: ["كروت مسبقة الدفع", "Prepaid vouchers"],
    packagePrice: "3.34", packageCompareAt: "3.50",
  }),
  "internet-bundles": serviceExamples({
    name: ["باقة إنترنت ألفا", "Alfa internet bundle"], productType: ["باقة إنترنت", "Internet bundle"],
    tags: "Internet, Data, Alfa", category: ["باقات إنترنت", "Internet bundles"], brands: ["Alfa أو Touch", "Alfa or Touch"],
    packageLabel: ["10 GB لمدة 30 يوم", "10 GB for 30 days"], packageGroup: ["باقات شهرية", "Monthly bundles"],
    packagePrice: "9.00", packageCompareAt: "10.00",
  }),
  "streaming-subscriptions": serviceExamples({
    name: ["اشتراك Netflix", "Netflix subscription"], productType: ["اشتراك منصة رقمية", "Streaming subscription"],
    tags: "Netflix, Streaming, Subscription", category: ["اشتراكات المنصات الرقمية", "Streaming subscriptions"],
    brands: ["Netflix أو Shahid", "Netflix or Shahid"],
    packageLabel: ["Premium شهر واحد", "Premium 1 month"], packageGroup: ["Premium", "Premium"],
    packagePrice: "9.99", packageCompareAt: "11.99",
  }),
  "gift-cards": serviceExamples({
    name: ["بطاقة iTunes", "iTunes gift card"], productType: ["بطاقة هدايا رقمية", "Digital gift card"],
    tags: "iTunes, Gift card, Apple", category: ["بطاقات هدايا رقمية", "Digital gift cards"],
    brands: ["Apple أو Google Play", "Apple or Google Play"],
    packageLabel: ["بطاقة 25$", "$25 card"], packageGroup: ["الحساب الأمريكي", "US account"],
    packagePrice: "25.00", packageCompareAt: "27.00",
  }),
  headphones: generalExamples({
    name: "Apple AirPods Pro 2", productType: ["سماعات لاسلكية", "Wireless earbuds"],
    tags: "Apple, Bluetooth, ANC", price: "249.00", compareAt: "279.00", sku: "AIRPODS-PRO2-WHT",
    brands: ["Apple أو JBL", "Apple or JBL"], category: ["السماعات", "Headphones"],
  }),
  chargers: generalExamples({
    name: "Anker 20W USB-C Charger", productType: ["شاحن جداري", "Wall charger"],
    tags: "Anker, USB-C, 20W", price: "19.00", compareAt: "25.00", sku: "ANKER-20W-USBC",
    brands: ["Anker أو Baseus", "Anker or Baseus"], category: ["الشواحن", "Chargers"],
  }),
  "power-banks": generalExamples({
    name: "Anker 10000mAh Power Bank", productType: ["باور بانك", "Power bank"],
    tags: "Anker, 10000mAh, USB-C", price: "35.00", compareAt: "45.00", sku: "ANKER-PB-10000",
    brands: ["Anker أو Xiaomi", "Anker or Xiaomi"], category: ["الباور بانك", "Power banks"], variant: "10000 mAh",
  }),
  cables: generalExamples({
    name: "USB-C to Lightning Cable 1m", productType: ["كابل شحن", "Charging cable"],
    tags: "USB-C, Lightning, 1m", price: "9.00", compareAt: "12.00", sku: "CABLE-USBC-LTN-1M",
    brands: ["Anker أو Baseus", "Anker or Baseus"], category: ["الكابلات", "Cables"],
  }),
  accessories: generalExamples({
    name: "Clear Case for iPhone 15", productType: ["كفر موبايل", "Phone case"],
    tags: "iPhone 15, Case, Clear", price: "15.00", compareAt: "20.00", sku: "CASE-IP15-CLR",
    brands: ["Spigen أو UAG", "Spigen or UAG"], category: ["الإكسسوارات", "Accessories"],
  }),
  smartwatches: generalExamples({
    name: "Apple Watch Series 10 46mm", productType: ["ساعة ذكية", "Smartwatch"],
    tags: "Apple, Watch, GPS", price: "429.00", compareAt: "459.00", sku: "AW-S10-46-BLK",
    brands: ["Apple أو Samsung", "Apple or Samsung"], category: ["الساعات الذكية", "Smartwatches"],
  }),
  speakers: generalExamples({
    name: "JBL Flip 6", productType: ["سبيكر بلوتوث", "Bluetooth speaker"],
    tags: "JBL, Bluetooth, Portable", price: "129.00", compareAt: "149.00", sku: "JBL-FLIP6-BLK",
    brands: ["JBL أو Sony", "JBL or Sony"], category: ["مكبرات الصوت", "Speakers"],
  }),
  tablets: generalExamples({
    name: "iPad Air 11 128GB", productType: ["تابلت", "Tablet"],
    tags: "Apple, iPad, 128GB", price: "599.00", compareAt: "649.00", sku: "IPAD-AIR11-128-GRY",
    brands: ["Apple أو Samsung", "Apple or Samsung"], category: ["الأجهزة اللوحية", "Tablets"], variant: "128 GB",
  }),
  laptops: generalExamples({
    name: "Lenovo IdeaPad Slim 5 16GB 512GB", productType: ["لابتوب", "Laptop"],
    tags: "Lenovo, Windows, 16GB", price: "749.00", compareAt: "799.00", sku: "IDEAPAD-S5-16-512",
    brands: ["Lenovo أو HP", "Lenovo or HP"], category: ["اللابتوبات", "Laptops"], variant: "512 GB",
  }),
  tvs: generalExamples({
    name: "Samsung 55-inch 4K TV", productType: ["تلفزيون", "TV"],
    tags: "Samsung, 4K, Smart TV", price: "549.00", compareAt: "599.00", sku: "SAMSUNG-TV-55-4K",
    brands: ["Samsung أو LG", "Samsung or LG"], category: ["التلفزيونات", "TVs"],
  }),
  monitors: generalExamples({
    name: "Dell 27-inch Monitor", productType: ["شاشة كمبيوتر", "Monitor"],
    tags: "Dell, 27 inch, IPS", price: "229.00", compareAt: "259.00", sku: "DELL-MON-27-QHD",
    brands: ["Dell أو Samsung", "Dell or Samsung"], category: ["الشاشات", "Monitors"],
  }),
  consoles: generalExamples({
    name: "PlayStation 5 Slim", productType: ["جهاز ألعاب", "Game console"],
    tags: "Sony, PlayStation 5, Console", price: "499.00", compareAt: "549.00", sku: "PS5-SLIM-1TB",
    brands: ["Sony أو Microsoft", "Sony or Microsoft"], category: ["أجهزة الألعاب", "Game consoles"], variant: "1 TB",
  }),
  cameras: generalExamples({
    name: "Canon EOS R50", productType: ["كاميرا", "Camera"],
    tags: "Canon, Mirrorless, 4K", price: "679.00", compareAt: "729.00", sku: "CANON-R50-BODY",
    brands: ["Canon أو Sony", "Canon or Sony"], category: ["الكاميرات", "Cameras"],
  }),
  routers: generalExamples({
    name: "TP-Link Archer AX55", productType: ["راوتر", "Router"],
    tags: "TP-Link, Wi-Fi 6, Router", price: "89.00", compareAt: "99.00", sku: "TPLINK-AX55",
    brands: ["TP-Link أو Huawei", "TP-Link or Huawei"], category: ["الراوترات", "Routers"],
  }),
  peripherals: generalExamples({
    name: "Logitech MX Master 3S", productType: ["ماوس", "Mouse"],
    tags: "Logitech, Wireless, Mouse", price: "99.00", compareAt: "109.00", sku: "LOGI-MXM3S-GRY",
    brands: ["Logitech أو Razer", "Logitech or Razer"], category: ["الكيبورد والماوس", "Keyboards & mice"],
  }),
  "storage-media": generalExamples({
    name: "SanDisk 64GB Flash Drive", productType: ["فلاشة", "Flash drive"],
    tags: "SanDisk, USB 3.2, 64GB", price: "9.00", compareAt: "12.00", sku: "SANDISK-USB-64",
    brands: ["SanDisk أو Kingston", "SanDisk or Kingston"], category: ["الذواكر والفلاشات", "Memory & storage"], variant: "64 GB",
  }),
  "personal-care": generalExamples({
    name: "Philips Shaver", productType: ["ماكينة حلاقة", "Shaver"],
    tags: "Philips, Shaver, Cordless", price: "59.00", compareAt: "69.00", sku: "PHILIPS-SHAVER-S3000",
    brands: ["Philips أو Braun", "Philips or Braun"], category: ["العناية الشخصية", "Personal care"],
  }),
  scales: generalExamples({
    name: "Xiaomi Smart Scale", productType: ["ميزان ذكي", "Smart scale"],
    tags: "Xiaomi, Bluetooth, Scale", price: "29.00", compareAt: "35.00", sku: "XIAOMI-SCALE-2",
    brands: ["Xiaomi أو Huawei", "Xiaomi or Huawei"], category: ["الموازين", "Scales"],
  }),
  projectors: generalExamples({
    name: "XGIMI Halo+ Projector", productType: ["بروجكتور", "Projector"],
    tags: "XGIMI, Full HD, Portable", price: "649.00", compareAt: "699.00", sku: "XGIMI-HALO-PLUS",
    brands: ["XGIMI أو Epson", "XGIMI or Epson"], category: ["البروجكتور", "Projectors"],
  }),
  bags: generalExamples({
    name: "Samsonite 15.6-inch Laptop Backpack", productType: ["حقيبة لابتوب", "Laptop backpack"],
    tags: "Backpack, Laptop, 15.6 inch", price: "45.00", compareAt: "55.00", sku: "BACKPACK-156-BLK",
    brands: ["Samsonite أو Targus", "Samsonite or Targus"], category: ["الحقائب", "Bags"],
  }),
  games: generalExamples({
    name: "EA Sports FC 25 PS5", productType: ["لعبة فيديو", "Video game"],
    tags: "PS5, Football, Arabic", price: "59.00", compareAt: "69.00", sku: "PS5-FC25-STD",
    brands: ["Sony أو EA", "Sony or EA"], category: ["ألعاب PlayStation", "PlayStation games"],
  }),
};

/** General input example; pass the product type to get one that fits it. */
export function productFormExample(key: string, lang: Language, productTypeId?: string | null): string {
  const pair = (productTypeId ? TYPE_PRODUCT_EXAMPLES[productTypeId]?.[key] : undefined) ?? PRODUCT_EXAMPLES[key];
  return pair ? pair[lang === "ar" ? 0 : 1] : "";
}

/**
 * Several product types share field keys with phones (screen size, resolution,
 * operating system…). These keep a TV from suggesting "6.7 inches" or a laptop
 * from suggesting "Android 15".
 */
const TYPE_SPECIFICATION_EXAMPLES: Readonly<Record<string, Readonly<Record<string, ExamplePair>>>> = {
  smartphones: {
    graphics: ["Adreno 830", "Adreno 830"],
    ports: ["USB Type-C", "USB Type-C"],
    dimensions: ["162 × 76 × 8 مم", "162 × 76 × 8 mm"],
    weight: ["219", "219"],
  },
  tablets: {
    display_size: ["11", "11"],
    display_type: ["LCD", "LCD"],
    display_resolution: ["2560 × 1600", "2560 × 1600"],
    battery_capacity: ["8000", "8000"],
    rear_camera: ["13 MP", "13 MP"],
    screen: ["11", "11"],
    "screen|": ["11 إنش", "11 inches"],
    resolution: ["2560 × 1600", "2560 × 1600"],
    battery: ["8000", "8000"],
    "battery|": ["8000 mAh", "8000 mAh"],
    "charging|w": ["25", "25"],
    os: ["iPadOS 18", "iPadOS 18"],
  },
  laptops: {
    ram: ["16", "16"],
    storage: ["512", "512"],
    display_size: ["14", "14"],
    display_resolution: ["1920 × 1200", "1920 × 1200"],
    display_type: ["IPS", "IPS"],
    refresh_rate: ["144", "144"],
    operating_system: ["Windows 11 Home", "Windows 11 Home"],
    screen: ["14", "14"],
    "screen|": ["14 إنش", "14 inches"],
    resolution: ["1920 × 1200", "1920 × 1200"],
    "battery|wh": ["56", "56"],
    "battery|": ["56 Wh", "56 Wh"],
    os: ["Windows 11 Home", "Windows 11 Home"],
  },
  smartwatches: {
    display_size: ["1.9", "1.9"],
    connectivity: ["Bluetooth 5.3", "Bluetooth 5.3"],
    screen: ["1.9", "1.9"],
    "screen|": ["1.9 إنش", "1.9 inches"],
    water_resistance: ["5ATM", "5ATM"],
    "battery_life|": ["حتى 7 أيام", "Up to 7 days"],
  },
  headphones: {
    fit: ["داخل الأذن", "In-ear"],
    form_factor: ["داخل الأذن", "In-ear"],
    water_resistance: ["IPX4", "IPX4"],
  },
  consoles: {
    processor: ["AMD Zen 2 بـ 8 أنوية", "AMD Zen 2, 8 cores"],
    graphics: ["AMD RDNA 2", "AMD RDNA 2"],
    storage: ["825", "825"],
    ports: ["HDMI 2.1، 3 × USB", "HDMI 2.1, 3 × USB"],
    resolution: ["4K (3840 × 2160)", "4K (3840 × 2160)"],
    network: ["Wi-Fi 6، Ethernet", "Wi-Fi 6, Ethernet"],
    connectivity: ["Wi-Fi 6، Bluetooth 5.1", "Wi-Fi 6, Bluetooth 5.1"],
  },
  monitors: {
    display_size: ["27", "27"],
    display_resolution: ["2560 × 1440", "2560 × 1440"],
    display_type: ["IPS", "IPS"],
    refresh_rate: ["165", "165"],
    ports: ["2 × HDMI، 1 × DisplayPort", "2 × HDMI, 1 × DisplayPort"],
  },
  tvs: {
    display_size: ["55", "55"],
    display_resolution: ["3840 × 2160 (4K)", "3840 × 2160 (4K)"],
    display_type: ["QLED", "QLED"],
    connectivity: ["Wi-Fi 5، Bluetooth 5.0", "Wi-Fi 5, Bluetooth 5.0"],
  },
  projectors: {
    display_resolution: ["1920 × 1080 (Full HD)", "1920 × 1080 (Full HD)"],
    ports: ["HDMI، USB-A", "HDMI, USB-A"],
    connectivity: ["Wi-Fi 5، Bluetooth 5.0", "Wi-Fi 5, Bluetooth 5.0"],
  },
  "power-banks": {
    battery_capacity: ["20000", "20000"],
    max_output: ["22.5", "22.5"],
    ports: ["1 × USB-C، 2 × USB-A", "1 × USB-C, 2 × USB-A"],
    weight: ["350", "350"],
    "weight|": ["350 غ", "350 g"],
    capacity: ["20000", "20000"],
    "capacity|": ["20000 mAh", "20000 mAh"],
    output: ["22.5", "22.5"],
    "output|": ["22.5 W", "22.5 W"],
    input: ["USB-C بقوة 20W", "USB-C 20W"],
    compatibility: ["الهواتف والأجهزة اللوحية بمنفذ USB-C", "USB-C phones and tablets"],
  },
  chargers: {
    compatibility: ["iPhone وأجهزة Samsung", "iPhone and Samsung devices"],
    ports: ["1 × USB-C", "1 × USB-C"],
  },
  cables: {
    power: ["100", "100"],
    "power|": ["100 W", "100 W"],
    compatibility: ["iPhone 15 وأجهزة USB-C", "iPhone 15 and USB-C devices"],
  },
  cameras: {
    battery_capacity: ["1720", "1720"],
    connectivity: ["Wi-Fi 5", "Wi-Fi 5"],
  },
  peripherals: {
    connectivity: ["لاسلكي 2.4 GHz + Bluetooth", "2.4 GHz wireless + Bluetooth"],
    compatibility: ["Windows و macOS", "Windows and macOS"],
    weight: ["80", "80"],
  },
  "storage-media": {
    compatibility: ["الكاميرات والهواتف و Nintendo Switch", "Cameras, phones and Nintendo Switch"],
  },
  speakers: {
    battery_life: ["12", "12"],
    "battery_life|": ["12 ساعة", "12 hours"],
  },
  scales: {
    dimensions: ["30 × 30 × 2 سم", "30 × 30 × 2 cm"],
  },
  "personal-care": {
    power_source: ["سلك كهربائي", "Corded"],
  },
  accessories: {
    weight: ["30", "30"],
    compatibility: ["iPhone 15 Pro", "iPhone 15 Pro"],
    material: ["سيليكون", "Silicone"],
    dimensions: ["150 × 75 × 10 مم", "150 × 75 × 10 mm"],
    connection: ["MagSafe", "MagSafe"],
  },
  bags: {
    capacity: ["25", "25"],
    "capacity|": ["25 لتر", "25 L"],
    material: ["بوليستر مقاوم للماء", "Water-repellent polyester"],
    dimensions: ["45 × 30 × 15 سم", "45 × 30 × 15 cm"],
    water_resistance: ["مقاومة للرذاذ", "Water-repellent"],
    weight: ["800", "800"],
    "weight|": ["800 غ", "800 g"],
  },
  games: {
    platform: ["PlayStation 5", "PlayStation 5"],
  },
};

export function specificationFieldExample(
  field: { key: string; unit?: string },
  lang: Language,
  productTypeId?: string | null,
): string {
  const unit = field.unit?.trim().toLowerCase() ?? "";
  const unitKey = `${field.key}|${unit}`;
  const typedExamples = productTypeId ? TYPE_SPECIFICATION_EXAMPLES[productTypeId] : undefined;
  // A field saved without a unit takes an example that names it ("350 g");
  // with a unit, the form prints the unit itself, so the example is a number.
  // A typed bare number ("30") must not beat a general example that names the
  // unit ("1.5 kg") on a field saved without one.
  const typedBare = typedExamples?.[field.key];
  const bareNumber = typedBare && /^\d+(?:[.,]\d+)?$/u.test(typedBare[1]);
  const typed = typedExamples?.[unitKey] ??
    (!unit && bareNumber && SPECIFICATION_EXAMPLES[unitKey] ? undefined : typedBare);
  if (typed) return typed[lang === "ar" ? 0 : 1];
  // Unit-sensitive examples avoid implying a laptop battery is 5000 Wh.
  const special = field.key === "battery_capacity" && unit === "wh"
    ? (["60", "60"] as const)
    : field.key === "weight" && unit === "g"
      ? (["250", "250"] as const)
      : null;
  const example = special ?? SPECIFICATION_EXAMPLES[unitKey] ?? SPECIFICATION_EXAMPLES[field.key] ?? UNIT_EXAMPLES[unit];
  return example ? example[lang === "ar" ? 0 : 1] :
    lang === "ar" ? "القيمة المذكورة في مواصفات الشركة" : "Value from the manufacturer's specifications";
}

/** Examples stay separate from saved values, previews, and server mutations. */
