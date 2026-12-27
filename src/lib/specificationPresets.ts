import type {
  ProductSpecificationField,
  ProductSpecificationSection,
  ProductSpecificationTemplate,
} from "@/lib/productSpecifications";

/**
 * Merchant-editable starter templates. Never populate product values from these
 * definitions: a model's actual specifications must be supplied or verified.
 * Keep keys stable so an applied template remains compatible with existing data.
 */
type Field = [key: string, label: string, labelAr: string, unit?: string];
type Preset = {
  id: string;
  label: string;
  labelAr: string;
  aliases: string[];
  template: ProductSpecificationTemplate;
};

function section(title: string, titleAr: string, definitions: Field[]): ProductSpecificationSection {
  return {
    title,
    titleAr,
    fields: definitions.map(([key, label, labelAr, unit]): ProductSpecificationField => ({
      key,
      label,
      labelAr,
      ...(unit ? { unit } : {}),
    })),
  };
}

export const SPECIFICATION_PRESETS: Preset[] = [
  {
    id: "smartphones", label: "Smartphones", labelAr: "الهواتف",
    aliases: ["smartphone", "smartphones", "mobile-phones", "mobile-phone", "phones", "phone", "iphone", "used-phones", "used-phone", "foldable-smartphone", "هواتف", "هاتف"],
    template: { sections: [
      section("Display", "الشاشة", [["display_size", "Screen size", "حجم الشاشة", "inches"], ["display_type", "Panel technology", "تقنية الشاشة"], ["refresh_rate", "Refresh rate", "معدل التحديث", "Hz"], ["display_resolution", "Resolution", "الدقة"], ["display_protection", "Screen protection", "حماية الشاشة"], ["display_brightness", "Peak brightness", "أقصى سطوع"]]),
      section("Performance", "الأداء", [["chipset", "Chipset", "المعالج"], ["ram", "RAM", "الذاكرة العشوائية", "GB"], ["storage", "Built-in storage", "التخزين", "GB"], ["graphics", "Graphics (GPU)", "معالج الرسوميات"], ["operating_system", "Operating system", "نظام التشغيل"], ["expandable_storage", "Memory card slot", "منفذ بطاقة الذاكرة"]]),
      section("Cameras", "الكاميرات", [["rear_camera", "Rear cameras", "الكاميرات الخلفية"], ["front_camera", "Front camera", "الكاميرا الأمامية"], ["video_recording", "Video recording", "تصوير الفيديو"], ["camera_features", "Camera technology", "تقنيات الكاميرا"]]),
      section("Battery & connectivity", "البطارية والاتصال", [["battery_capacity", "Battery capacity", "سعة البطارية", "mAh"], ["charging_power", "Wired charging", "قدرة الشحن السلكي", "W"], ["wireless_charging", "Wireless charging", "الشحن اللاسلكي"], ["network", "Mobile network", "شبكة الاتصال"], ["sim_type", "SIM type", "نوع الشريحة"], ["wifi", "Wi-Fi", "الواي فاي"], ["bluetooth_version", "Bluetooth", "البلوتوث"], ["nfc", "NFC", "NFC"], ["ports", "Ports", "المنافذ"], ["water_resistance", "Water resistance", "مقاومة الماء"]]),
      section("Design & box", "التصميم والعلبة", [["dimensions", "Dimensions", "الأبعاد"], ["weight", "Weight", "الوزن", "g"], ["build_materials", "Build materials", "مواد التصنيع"], ["biometrics", "Unlocking (fingerprint, face)", "الحماية (بصمة، وجه)"], ["included_accessories", "In the box", "محتويات العلبة"]]),
    ] },
  },
  {
    id: "tablets", label: "Tablets", labelAr: "الأجهزة اللوحية",
    aliases: ["tablets", "tablet", "gaming-tablet", "ipad", "أجهزة-لوحية", "تابلت"],
    template: { sections: [
      section("Display", "الشاشة", [["display_size", "Screen size", "حجم الشاشة", "inches"], ["display_type", "Display technology", "تقنية الشاشة"], ["display_resolution", "Resolution", "الدقة"], ["refresh_rate", "Refresh rate", "معدل التحديث", "Hz"], ["display_protection", "Screen protection", "حماية الشاشة"]]),
      section("Hardware", "العتاد", [["chipset", "Processor", "المعالج"], ["ram", "RAM", "الذاكرة العشوائية", "GB"], ["storage", "Storage", "التخزين", "GB"], ["graphics", "Graphics (GPU)", "معالج الرسوميات"], ["operating_system", "Operating system", "نظام التشغيل"], ["expandable_storage", "Memory card slot", "منفذ بطاقة الذاكرة"]]),
      section("Power & features", "الطاقة والمزايا", [["battery_capacity", "Battery", "البطارية", "mAh"], ["charging_power", "Charging", "قدرة الشحن", "W"], ["stylus_support", "Stylus support", "دعم القلم"], ["connectivity", "Connectivity", "الاتصال"], ["rear_camera", "Rear camera", "الكاميرا الخلفية"], ["front_camera", "Front camera", "الكاميرا الأمامية"], ["network", "Mobile network", "شبكة الاتصال"], ["wifi", "Wi-Fi", "الواي فاي"], ["bluetooth_version", "Bluetooth", "البلوتوث"], ["ports", "Ports", "المنافذ"], ["speakers", "Speakers", "مكبرات الصوت"]]),
      section("Design & box", "التصميم والعلبة", [["dimensions", "Dimensions", "الأبعاد"], ["weight", "Weight", "الوزن", "g"], ["included_accessories", "In the box", "محتويات العلبة"]]),
    ] },
  },
  {
    id: "laptops", label: "Laptops", labelAr: "اللابتوبات",
    aliases: ["laptops", "laptop", "notebook", "notebooks", "macbook", "computers", "لابتوب"],
    template: { sections: [
      section("Processor & memory", "المعالج والذاكرة", [["processor", "Processor", "المعالج"], ["ram", "RAM", "الذاكرة العشوائية", "GB"], ["storage", "SSD / storage", "سعة التخزين", "GB"], ["graphics", "Graphics", "بطاقة الرسوميات"]]),
      section("Screen", "الشاشة", [["display_size", "Screen size", "حجم الشاشة", "inches"], ["display_resolution", "Resolution", "الدقة"], ["display_type", "Panel technology", "تقنية الشاشة"], ["refresh_rate", "Refresh rate", "معدل التحديث", "Hz"], ["display_brightness", "Brightness", "السطوع"], ["touchscreen", "Touchscreen", "شاشة لمس"]]),
      section("Other details", "تفاصيل أخرى", [["operating_system", "Operating system", "نظام التشغيل"], ["battery_capacity", "Battery capacity", "سعة البطارية", "Wh"], ["charging_power", "Charger", "الشاحن", "W"], ["ports", "Ports", "المنافذ"], ["wifi", "Wi-Fi", "الواي فاي"], ["bluetooth_version", "Bluetooth", "البلوتوث"], ["webcam", "Webcam", "كاميرا الويب"], ["keyboard_layout", "Keyboard layout", "توزيع لوحة المفاتيح"], ["keyboard_backlight", "Keyboard backlight", "إضاءة لوحة المفاتيح"], ["dimensions", "Dimensions", "الأبعاد"], ["weight", "Weight", "الوزن", "kg"], ["included_accessories", "In the box", "محتويات العلبة"]]),
    ] },
  },
  {
    id: "headphones", label: "Headphones & earbuds", labelAr: "السماعات",
    aliases: ["headphones", "headphones-earbuds", "headphone", "earbuds", "earbud", "wireless-earbuds", "earphones", "headset", "tws", "airpods", "سماعات", "سماعة"],
    template: { sections: [
      section("Sound", "الصوت", [["form_factor", "Headphone type", "نوع السماعة"], ["driver_size", "Driver size", "قطر المشغّل", "mm"], ["noise_cancellation", "Noise cancellation", "إلغاء الضوضاء"], ["audio_codecs", "Audio codecs", "ترميزات الصوت"]]),
      section("Connection", "الاتصال", [["connectivity", "Connection type", "نوع الاتصال"], ["bluetooth_version", "Bluetooth version", "إصدار بلوتوث", "Bluetooth"], ["multipoint", "Multipoint support", "اتصال متعدد الأجهزة"]]),
      section("Battery & durability", "البطارية والمتانة", [["playback_time", "Earbud playback", "مدة تشغيل السماعة", "hours"], ["battery_with_case", "Total with case", "الإجمالي مع العلبة", "hours"], ["charging_port", "Charging port", "منفذ الشحن"], ["water_resistance", "Water resistance", "مقاومة الماء"]]),
      section("Calls", "المكالمات", [["microphones", "Microphones", "الميكروفونات"], ["call_features", "Call features", "ميزات المكالمات"]]),
    ] },
  },
  {
    id: "smartwatches", label: "Smartwatches", labelAr: "الساعات الذكية",
    aliases: ["smartwatches", "smartwatch", "smart-watch", "smart-watches", "watches", "fitness-bands", "smart-band", "ساعات-ذكية"],
    template: { sections: [
      section("Display & design", "الشاشة والتصميم", [["display_size", "Display size", "حجم الشاشة", "inches"], ["display_type", "Display type", "نوع الشاشة"], ["case_size", "Case size", "حجم الهيكل", "mm"], ["build_materials", "Case & strap materials", "مواد الهيكل والسوار"], ["water_resistance", "Water rating", "مقاومة الماء"], ["weight", "Weight", "الوزن", "g"]]),
      section("Health & activity", "الصحة والنشاط", [["health_sensors", "Health sensors", "حساسات الصحة"], ["gps", "GPS", "تحديد الموقع"], ["sports_modes", "Sports modes", "أنماط الرياضة"]]),
      section("Connectivity & power", "الاتصال والبطارية", [["compatibility", "Phone compatibility", "التوافق"], ["connectivity", "Connectivity", "الاتصال"], ["bluetooth_version", "Bluetooth", "البلوتوث"], ["calls", "Calls", "المكالمات"], ["nfc_payments", "NFC payments", "الدفع عبر NFC"], ["battery_life", "Battery life", "عمر البطارية", "days"], ["charging_type", "Charging type", "نوع الشحن"], ["operating_system", "Operating system", "نظام التشغيل"], ["storage", "Storage", "التخزين", "GB"]]),
    ] },
  },
  {
    id: "chargers", label: "Chargers", labelAr: "الشواحن",
    aliases: ["chargers", "charger", "wall-charger", "car-charger", "wireless-charger", "adapter", "power-adapter", "شواحن", "شاحن"],
    template: { sections: [
      section("Charging", "الشحن", [["max_output", "Maximum output", "القدرة القصوى", "W"], ["port_count", "Port count", "عدد المنافذ"], ["ports", "Port types", "أنواع المنافذ"], ["protocols", "Charging protocols", "بروتوكولات الشحن"], ["gan", "GaN technology", "تقنية GaN"]]),
      section("Compatibility & safety", "التوافق والأمان", [["input_voltage", "Input voltage", "جهد الإدخال"], ["compatibility", "Device compatibility", "الأجهزة المتوافقة"], ["cable_included", "Cable included", "كابل مرفق"], ["safety_certification", "Safety certification", "شهادات الأمان"]]),
    ] },
  },
  {
    id: "speakers", label: "Speakers", labelAr: "مكبرات الصوت",
    aliases: ["speakers", "speaker", "audio", "audio-speakers", "bluetooth-speaker", "soundbar", "سبيكر", "مكبرات-صوت"],
    template: { sections: [
      section("Audio", "الصوت", [["output_power", "Output power", "قدرة الصوت", "W"], ["speaker_configuration", "Driver configuration", "تكوين السماعات"], ["frequency_response", "Frequency response", "نطاق التردد"], ["audio_features", "Sound features", "ميزات الصوت"]]),
      section("Connectivity & power", "الاتصال والطاقة", [["connectivity", "Connectivity", "الاتصال"], ["bluetooth_version", "Bluetooth version", "إصدار بلوتوث", "Bluetooth"], ["battery_life", "Playtime", "مدة التشغيل", "hours"], ["charging_port", "Charging port", "منفذ الشحن"], ["water_resistance", "Water resistance", "مقاومة الماء"]]),
    ] },
  },
  {
    id: "consoles", label: "Game consoles", labelAr: "أجهزة الألعاب",
    aliases: ["consoles", "console", "gaming-console", "gaming-consoles", "playstation", "xbox", "gaming-systems", "أجهزة-الألعاب"],
    template: { sections: [
      section("System", "النظام", [["platform", "Platform", "المنصة"], ["processor", "Processor", "المعالج"], ["graphics", "Graphics", "معالج الرسوميات"], ["storage", "Storage", "التخزين", "GB"]]),
      section("Video & audio", "الصورة والصوت", [["max_resolution", "Maximum output resolution", "أقصى دقة عرض"], ["refresh_rate", "Maximum refresh rate", "معدل التحديث", "Hz"], ["hdr", "HDR support", "دعم HDR"]]),
      section("Connectivity", "الاتصال", [["connectivity", "Network connectivity", "اتصال الشبكة"], ["ports", "Ports", "المنافذ"], ["included_accessories", "In the box", "محتويات العلبة"]]),
    ] },
  },
  {
    id: "monitors", label: "Monitors & displays", labelAr: "الشاشات",
    aliases: ["monitor", "monitors", "display", "displays", "gaming-monitor", "شاشة", "شاشات"],
    template: { sections: [
      section("Display", "الشاشة", [["display_size", "Screen size", "حجم الشاشة", "inches"], ["display_resolution", "Resolution", "الدقة"], ["display_type", "Panel technology", "تقنية الشاشة"], ["refresh_rate", "Refresh rate", "معدل التحديث", "Hz"], ["response_time", "Response time", "زمن الاستجابة", "ms"], ["hdr", "HDR support", "دعم HDR"]]),
      section("Connections & mounting", "التوصيل والتركيب", [["ports", "Ports", "المنافذ"], ["vesa", "VESA mount", "تثبيت VESA"], ["speaker_support", "Built-in speakers", "مكبرات الصوت المدمجة"]]),
    ] },
  },
  {
    id: "accessories", label: "Accessories", labelAr: "الإكسسوارات",
    aliases: ["accessory", "accessories", "phone-accessories", "mobile-accessories", "اكسسوارات", "إكسسوارات"],
    template: { sections: [
      section("Compatibility & construction", "التوافق والتصميم", [["compatibility", "Device compatibility", "الأجهزة المتوافقة"], ["material", "Material", "الخامة"], ["dimensions", "Dimensions", "الأبعاد"], ["weight", "Weight", "الوزن", "g"], ["finish", "Finish", "التشطيب"], ["attachment_type", "Attachment type", "طريقة التركيب"], ["included_accessories", "In the box", "محتويات العلبة"]]),
    ] },
  },
  {
    id: "power-banks", label: "Power banks", labelAr: "الباور بانك",
    aliases: ["power-banks", "power-bank", "powerbank", "portable-charger", "بطارية-متنقلة"],
    template: { sections: [
      section("Power", "الطاقة", [["battery_capacity", "Capacity", "السعة", "mAh"], ["max_output", "Maximum output", "أقصى قدرة إخراج", "W"], ["input_power", "Input power", "قدرة الإدخال", "W"], ["protocols", "Fast-charge standards", "معايير الشحن السريع"]]),
      section("Design", "التصميم", [["ports", "Ports", "المنافذ"], ["display", "Charge indicator", "مؤشر الشحن"], ["weight", "Weight", "الوزن", "g"]]),
    ] },
  },
  {
    id: "cables", label: "Cables", labelAr: "الكابلات",
    aliases: ["cables", "cable", "charging-cable", "usb-cable", "كابلات", "كيبل"],
    template: { sections: [
      section("Cable details", "تفاصيل الكابل", [["connector_a", "First connector", "الطرف الأول"], ["connector_b", "Second connector", "الطرف الثاني"], ["length", "Length", "الطول", "m"], ["max_power", "Maximum charging power", "أقصى قدرة شحن", "W"]]),
      section("Features", "المزايا", [["data_speed", "Data transfer speed", "سرعة نقل البيانات"], ["protocols", "Supported standards", "المعايير المدعومة"], ["material", "Cable material", "مادة التصنيع"], ["compatibility", "Compatibility", "التوافق"]]),
    ] },
  },
  {
    id: "tvs", label: "TVs", labelAr: "التلفزيونات",
    aliases: ["tv", "tvs", "television", "televisions", "smart-tv", "smart-tvs", "led-tv", "oled-tv", "تلفزيون", "تلفزيونات", "تلفاز"],
    template: { sections: [
      section("Picture", "الصورة", [["display_size", "Screen size", "حجم الشاشة", "inches"], ["display_resolution", "Resolution", "الدقة"], ["display_type", "Panel technology", "تقنية الشاشة"], ["refresh_rate", "Refresh rate", "معدل التحديث", "Hz"], ["hdr", "HDR formats", "صيغ HDR"]]),
      section("Smart features", "الميزات الذكية", [["smart_platform", "Smart TV system", "نظام التلفزيون الذكي"], ["voice_assistant", "Voice assistant", "المساعد الصوتي"], ["connectivity", "Wireless", "الاتصال اللاسلكي"]]),
      section("Sound & ports", "الصوت والمنافذ", [["output_power", "Speaker output", "قدرة الصوت", "W"], ["hdmi_ports", "HDMI ports", "منافذ HDMI"], ["usb_ports", "USB ports", "منافذ USB"], ["vesa", "Wall mount (VESA)", "تثبيت على الحائط (VESA)"]]),
    ] },
  },
  {
    id: "scales", label: "Scales", labelAr: "الموازين",
    aliases: ["scale", "scales", "smart-scale", "smart-scales", "bathroom-scale", "bathroom-scales", "kitchen-scale", "kitchen-scales", "body-scale", "weighing-scale", "ميزان", "موازين"],
    template: { sections: [
      section("Measurement", "القياس", [["scale_type", "Scale type", "نوع الميزان"], ["max_capacity", "Maximum capacity", "أقصى وزن", "kg"], ["precision", "Precision", "دقة القياس"], ["body_metrics", "Body measurements", "قياسات الجسم"], ["unit_options", "Display units", "وحدات العرض"]]),
      section("Design & power", "التصميم والطاقة", [["platform_material", "Platform material", "مادة السطح"], ["dimensions", "Dimensions", "الأبعاد"], ["power_source", "Power source", "مصدر الطاقة"], ["app_connectivity", "App connection", "الاتصال بالتطبيق"]]),
    ] },
  },
  {
    id: "cameras", label: "Cameras", labelAr: "الكاميرات",
    aliases: ["camera", "cameras", "action-camera", "action-cameras", "digital-camera", "digital-cameras", "webcam", "webcams", "security-camera", "security-cameras", "dashcam", "كاميرا", "كاميرات"],
    template: { sections: [
      section("Imaging", "التصوير", [["sensor_resolution", "Photo resolution", "دقة الصورة", "MP"], ["max_video_resolution", "Video resolution", "دقة الفيديو"], ["field_of_view", "Field of view", "زاوية الرؤية"], ["stabilization", "Stabilization", "تثبيت الصورة"], ["night_vision", "Night vision", "الرؤية الليلية"]]),
      section("Build & power", "التصميم والطاقة", [["water_resistance", "Water resistance", "مقاومة الماء"], ["battery_capacity", "Battery", "البطارية", "mAh"], ["storage_media", "Storage", "التخزين"], ["connectivity", "Connectivity", "الاتصال"]]),
    ] },
  },
  {
    id: "routers", label: "Routers & networking", labelAr: "الراوترات والشبكات",
    aliases: ["router", "routers", "wifi-router", "wi-fi-router", "mesh", "mesh-wifi", "modem", "modems", "networking", "range-extender", "راوتر", "راوترات"],
    template: { sections: [
      section("Wireless", "اللاسلكي", [["wifi_standard", "Wi-Fi standard", "معيار Wi-Fi"], ["wifi_speed", "Combined speed", "السرعة الإجمالية"], ["bands", "Frequency bands", "نطاقات التردد"], ["coverage", "Coverage", "مساحة التغطية", "m2"]]),
      section("Ports & features", "المنافذ والمزايا", [["wan_ports", "WAN ports", "منافذ WAN"], ["lan_ports", "LAN ports", "منافذ LAN"], ["sim_support", "4G / 5G SIM support", "دعم شريحة 4G / 5G"], ["mesh_support", "Mesh support", "دعم Mesh"], ["max_devices", "Maximum devices", "أقصى عدد أجهزة"]]),
    ] },
  },
  {
    id: "peripherals", label: "Keyboards & mice", labelAr: "الكيبورد والماوس",
    aliases: ["keyboard", "keyboards", "mouse", "mice", "keyboards-mice", "keyboard-mouse", "computer-accessories", "peripherals", "gaming-peripherals", "كيبورد", "ماوس"],
    template: { sections: [
      section("Type & connection", "النوع والاتصال", [["peripheral_type", "Device type", "نوع الجهاز"], ["connectivity", "Connection", "طريقة الاتصال"], ["keyboard_layout", "Keyboard layout", "توزيع لوحة المفاتيح"], ["switch_type", "Switch type", "نوع الأزرار"], ["dpi", "Sensor resolution", "دقة الحساس", "DPI"]]),
      section("Power & build", "الطاقة والتصميم", [["battery_life", "Battery life", "عمر البطارية", "hours"], ["charging_port", "Charging port", "منفذ الشحن"], ["compatibility", "Compatibility", "التوافق"], ["weight", "Weight", "الوزن", "g"], ["rgb", "RGB lighting", "إضاءة RGB"]]),
    ] },
  },
  {
    id: "storage-media", label: "Memory cards & drives", labelAr: "الذواكر والفلاشات",
    aliases: ["memory-card", "memory-cards", "sd-card", "sd-cards", "micro-sd", "microsd", "flash-drive", "flash-drives", "usb-flash", "usb-drives", "external-ssd", "external-drives", "hard-drives", "storage-devices", "ذاكرة", "ذواكر", "فلاشة", "فلاشات"],
    template: { sections: [
      section("Storage", "التخزين", [["storage_type", "Storage type", "نوع الذاكرة"], ["capacity", "Capacity", "السعة", "GB"], ["read_speed", "Read speed", "سرعة القراءة", "MB/s"], ["write_speed", "Write speed", "سرعة الكتابة", "MB/s"]]),
      section("Compatibility", "التوافق", [["interface", "Interface", "الواجهة"], ["speed_class", "Speed class", "فئة السرعة"], ["compatibility", "Compatible devices", "الأجهزة المتوافقة"]]),
    ] },
  },
  {
    id: "personal-care", label: "Personal care", labelAr: "العناية الشخصية",
    aliases: ["personal-care", "hair-dryer", "hair-dryers", "hair-straightener", "hair-straighteners", "shaver", "shavers", "trimmer", "trimmers", "grooming", "epilator", "عناية-شخصية", "العناية-الشخصية", "سشوار", "ماكينة-حلاقة"],
    template: { sections: [
      section("Performance", "الأداء", [["device_type", "Device type", "نوع الجهاز"], ["power", "Power", "القدرة", "W"], ["heat_settings", "Heat / speed settings", "إعدادات الحرارة / السرعة"], ["attachments", "Attachments included", "الملحقات المرفقة"]]),
      section("Power & use", "الطاقة والاستخدام", [["power_source", "Power source", "مصدر الطاقة"], ["runtime", "Cordless runtime", "مدة التشغيل اللاسلكي", "minutes"], ["wet_dry", "Wet & dry use", "استخدام رطب وجاف"], ["input_voltage", "Voltage", "الجهد الكهربائي"]]),
    ] },
  },
  {
    id: "projectors", label: "Projectors", labelAr: "البروجكتور",
    aliases: ["projector", "projectors", "mini-projector", "mini-projectors", "home-projector", "بروجكتور", "بروجيكتور", "جهاز-عرض"],
    template: { sections: [
      section("Image", "الصورة", [["display_resolution", "Native resolution", "الدقة الأصلية"], ["brightness", "Brightness", "السطوع", "ANSI lumens"], ["projection_size", "Projection size", "حجم العرض", "inches"], ["contrast_ratio", "Contrast ratio", "نسبة التباين"]]),
      section("Smart & connections", "الذكاء والتوصيل", [["smart_platform", "Smart system", "النظام الذكي"], ["ports", "Ports", "المنافذ"], ["connectivity", "Wireless", "الاتصال اللاسلكي"], ["output_power", "Speaker output", "قدرة الصوت", "W"]]),
    ] },
  },
  // Keys match the Backpack and Bags categories already saved in the store.
  {
    id: "bags", label: "Bags & backpacks", labelAr: "الحقائب",
    aliases: ["bag", "bags", "backpack", "backpacks", "laptop-bag", "laptop-bags", "laptop-backpack", "laptop-backpacks", "laptop-sleeve", "laptop-sleeves", "حقيبة", "حقائب", "شنطة", "شنط"],
    template: { sections: [
      section("Details", "التفاصيل", [["bag_type", "Bag type", "نوع الحقيبة"], ["capacity", "Capacity", "السعة", "L"], ["device_fit", "Laptop fit", "مقاس الجهاز", "inches"], ["material", "Material", "المادة"], ["dimensions", "Dimensions", "الأبعاد"], ["pockets", "Pockets", "الجيوب"], ["water_resistance", "Water resistance", "مقاومة الماء"], ["weight", "Weight", "الوزن", "g"]]),
    ] },
  },
  // Keys match the PlayStation Games category already saved in the store.
  {
    id: "games", label: "Video games", labelAr: "ألعاب الفيديو",
    aliases: ["games", "video-games", "video-game", "playstation-games", "ps5-games", "ps4-games", "xbox-games", "nintendo-games", "switch-games", "ألعاب-فيديو", "العاب-فيديو", "ألعاب-بلايستيشن", "العاب-بلايستيشن"],
    template: { sections: [
      section("Game", "اللعبة", [["platform", "Platform", "المنصة"], ["genre", "Genre", "النوع"], ["edition", "Edition", "الإصدار"], ["players", "Players", "عدد اللاعبين"]]),
      section("Media", "الوسائط", [["format", "Format", "الصيغة"], ["region", "Region", "المنطقة"], ["languages", "Languages", "اللغات"], ["age_rating", "Age rating", "التصنيف العمري"]]),
    ] },
  },
];

function normalizeCategoryName(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

/** Suggest a starter only for an explicit category match; never assume a product spec value. */
export function recommendSpecificationPreset(category: string): Preset | null {
  const normalized = normalizeCategoryName(category);
  return SPECIFICATION_PRESETS.find((preset) =>
    preset.id === normalized || preset.aliases.some((alias) => normalizeCategoryName(alias) === normalized),
  ) ?? null;
}

export function specificationPresetById(id: string): Preset | null {
  return SPECIFICATION_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function copySpecificationPreset(preset: Preset): ProductSpecificationTemplate {
  return { sections: preset.template.sections.map((entry) => ({
    ...entry, fields: entry.fields.map((field) => ({ ...field })),
  })) };
}

/** Suggestions are choices, not verified facts. The merchant must select a value. */
const FIELD_CHOICES: Record<string, string[]> = {
  display_type: ["AMOLED", "OLED", "IPS LCD", "LCD", "Mini-LED"],
  refresh_rate: ["60", "90", "120", "144", "165", "240"],
  network: ["4G LTE", "5G"],
  sim_type: ["Nano-SIM", "eSIM", "Nano-SIM + eSIM", "Dual SIM"],
  form_factor: ["In-ear", "Over-ear", "On-ear", "Open-ear"],
  noise_cancellation: ["ANC", "Passive isolation", "No ANC"],
  connectivity: ["Bluetooth", "Wi-Fi", "USB-C", "3.5 mm wired"],
  charging_port: ["USB-C", "Lightning", "Micro-USB"],
  multipoint: ["Yes", "No"],
  stylus_support: ["Yes", "No"],
  cable_included: ["Yes", "No"],
  gan: ["Yes", "No"],
  gps: ["Built-in GPS", "Connected GPS", "No GPS"],
  hdr: ["Yes", "No"],
  ports: ["USB-C", "USB-A", "USB-C + USB-A", "HDMI + USB-C"],
  protocols: ["USB PD", "USB PD + PPS", "Quick Charge", "USB PD + Quick Charge"],
  connector_a: ["USB-C", "USB-A", "Lightning", "Micro-USB"],
  connector_b: ["USB-C", "USB-A", "Lightning", "Micro-USB"],
  // Keys used by the headphone template seeded in the database (see the
  // bilingual specification migration) get the same choices as the preset keys.
  fit: ["In-ear", "Over-ear", "On-ear", "Open-ear"],
  bluetooth: ["5.0", "5.1", "5.2", "5.3", "5.4"],
  bluetooth_version: ["5.0", "5.1", "5.2", "5.3", "5.4"],
  codecs: ["SBC", "AAC", "AAC, SBC", "LDAC", "aptX", "aptX Adaptive"],
  audio_codecs: ["SBC", "AAC", "AAC, SBC", "LDAC", "aptX", "aptX Adaptive"],
  connection: ["Bluetooth", "3.5 mm wired", "USB-C wired", "Bluetooth + 3.5 mm"],
  charging: ["USB-C", "Lightning", "Wireless (Qi)", "USB-C + Wireless"],
  water_resistance: ["IPX4", "IPX5", "IP54", "IP55", "IP67", "IP68"],
  smart_platform: ["Google TV", "Android TV", "Tizen", "webOS", "VIDAA", "Roku TV", "Not smart"],
  voice_assistant: ["Google Assistant", "Alexa", "Bixby", "None"],
  scale_type: ["Bathroom / body weight", "Body composition (smart)", "Kitchen", "Luggage"],
  body_metrics: ["Weight only", "Weight + BMI", "Body fat, muscle, water, BMI"],
  unit_options: ["kg", "kg / lb", "kg / lb / st", "g / oz / ml"],
  platform_material: ["Tempered glass", "ABS plastic", "Stainless steel"],
  power_source: ["AAA batteries", "CR2032 battery", "Rechargeable (USB-C)", "Corded", "Cordless rechargeable", "Corded + cordless"],
  app_connectivity: ["Bluetooth", "Wi-Fi", "Bluetooth + Wi-Fi", "No app"],
  max_video_resolution: ["1080p", "2.7K", "4K", "5.3K", "8K"],
  stabilization: ["Electronic (EIS)", "Optical (OIS)", "Gimbal", "None"],
  night_vision: ["Yes", "No", "Color night vision"],
  wifi_standard: ["Wi-Fi 5 (802.11ac)", "Wi-Fi 6 (802.11ax)", "Wi-Fi 6E", "Wi-Fi 7"],
  bands: ["Dual-band", "Tri-band", "Quad-band"],
  sim_support: ["No SIM", "4G LTE SIM", "5G SIM"],
  mesh_support: ["Yes", "No"],
  peripheral_type: ["Keyboard", "Mouse", "Keyboard + mouse combo", "Mouse pad"],
  switch_type: ["Membrane", "Mechanical (red)", "Mechanical (blue)", "Mechanical (brown)", "Optical"],
  rgb: ["Yes", "No"],
  storage_type: ["microSD", "SD card", "USB flash drive", "Portable SSD", "Portable HDD"],
  interface: ["USB 3.2", "USB-C", "USB-A + USB-C", "UHS-I", "UHS-II"],
  speed_class: ["Class 10", "U1", "U3", "V30", "A1", "A2", "U3 · V30 · A2"],
  device_type: ["Hair dryer", "Hair straightener", "Hair curler", "Shaver", "Trimmer", "Epilator"],
  wet_dry: ["Yes", "No"],
};
/** Choices that differ for a product type, e.g. watches rate water resistance in ATM. */
const LIVING_ROOM_CONNECTIVITY = ["Wi-Fi", "Bluetooth", "Wi-Fi + Bluetooth", "Ethernet"];
const TYPE_FIELD_CHOICES: Record<string, Record<string, string[]>> = {
  smartwatches: { water_resistance: ["3ATM", "5ATM", "10ATM", "IP68", "5ATM + IP68"] },
  bags: { water_resistance: ["Water-repellent", "Waterproof", "Not water-resistant"] },
  tvs: { hdr: ["HDR10", "HDR10+", "Dolby Vision", "HLG", "No HDR"], connectivity: LIVING_ROOM_CONNECTIVITY },
  consoles: { network: ["Wi-Fi 6 + Ethernet", "Wi-Fi 6", "Ethernet"], connectivity: LIVING_ROOM_CONNECTIVITY },
  projectors: { connectivity: LIVING_ROOM_CONNECTIVITY },
  cameras: { connectivity: ["Wi-Fi", "Bluetooth", "Wi-Fi + Bluetooth", "USB-C"] },
  accessories: { connection: ["None", "MagSafe", "Bluetooth", "USB-C"] },
  games: { platform: ["PlayStation 5", "PlayStation 4", "Xbox Series X|S", "Nintendo Switch", "PC"] },
};

export function specificationFieldSuggestions(key: string, productTypeId?: string | null): readonly string[] {
  return (productTypeId ? TYPE_FIELD_CHOICES[productTypeId]?.[key] : undefined) ?? FIELD_CHOICES[key] ?? [];
}
