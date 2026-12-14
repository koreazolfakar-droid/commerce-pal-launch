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
  image: ["صورة أمامية واضحة للمنتج بخلفية نظيفة", "Clear front-facing product photo on a clean background"],
};

const SPECIFICATION_EXAMPLES: Readonly<Record<string, ExamplePair>> = {
  display_size: ["6.7", "6.7"],
  display_type: ["AMOLED", "AMOLED"],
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

export function productFormExample(key: string, lang: Language): string {
  const pair = PRODUCT_EXAMPLES[key];
  return pair ? pair[lang === "ar" ? 0 : 1] : "";
}

/**
 * Several product types share field keys with phones (screen size, resolution,
 * operating system…). These keep a TV from suggesting "6.7 inches" or a laptop
 * from suggesting "Android 15".
 */
const TYPE_SPECIFICATION_EXAMPLES: Readonly<Record<string, Readonly<Record<string, ExamplePair>>>> = {
  tablets: {
    display_size: ["11", "11"],
    display_type: ["LCD", "LCD"],
    display_resolution: ["2560 × 1600", "2560 × 1600"],
    battery_capacity: ["8000", "8000"],
    rear_camera: ["13 MP", "13 MP"],
  },
  laptops: {
    ram: ["16", "16"],
    storage: ["512", "512"],
    display_size: ["14", "14"],
    display_resolution: ["1920 × 1200", "1920 × 1200"],
    display_type: ["IPS", "IPS"],
    refresh_rate: ["144", "144"],
    operating_system: ["Windows 11 Home", "Windows 11 Home"],
  },
  smartwatches: {
    display_size: ["1.9", "1.9"],
    connectivity: ["Bluetooth 5.3", "Bluetooth 5.3"],
  },
  consoles: {
    processor: ["AMD Zen 2 بـ 8 أنوية", "AMD Zen 2, 8 cores"],
    graphics: ["AMD RDNA 2", "AMD RDNA 2"],
    storage: ["825", "825"],
    ports: ["HDMI 2.1، 3 × USB", "HDMI 2.1, 3 × USB"],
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
  "personal-care": {
    power_source: ["سلك كهربائي", "Corded"],
  },
  accessories: {
    weight: ["30", "30"],
  },
};

export function specificationFieldExample(
  field: { key: string; unit?: string },
  lang: Language,
  productTypeId?: string | null,
): string {
  const typed = productTypeId ? TYPE_SPECIFICATION_EXAMPLES[productTypeId]?.[field.key] : undefined;
  if (typed) return typed[lang === "ar" ? 0 : 1];
  const unit = field.unit?.trim().toLowerCase() ?? "";
  // Unit-sensitive examples avoid implying a laptop battery is 5000 Wh.
  const special = field.key === "battery_capacity" && unit === "wh"
    ? (["60", "60"] as const)
    : field.key === "weight" && unit === "g"
      ? (["250", "250"] as const)
      : null;
  const example = special ?? SPECIFICATION_EXAMPLES[field.key] ?? UNIT_EXAMPLES[unit];
  return example ? example[lang === "ar" ? 0 : 1] :
    lang === "ar" ? "القيمة المذكورة في مواصفات الشركة" : "Value from the manufacturer's specifications";
}

/** Examples stay separate from saved values, previews, and server mutations. */
