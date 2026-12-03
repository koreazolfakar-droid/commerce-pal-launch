package store.spacecallapp.app

internal data class ProductHighlight(val key: String, val label: String, val labelAr: String, val value: String)

/** The storefront's highlight rules: derive facts only from merchant specs or explicit title terms. */
internal object ProductHighlights {
    private class Rule(val key: String, val label: String, val labelAr: String, pattern: String) {
        val match = Regex(pattern, RegexOption.IGNORE_CASE)
        fun with(value: String) = ProductHighlight(key, label, labelAr, value)
    }

    private val rules = listOf(
        Rule("power", "Power", "القدرة", "power|watt|charging speed|القدرة"),
        Rule("technology", "Technology", "التقنية", "\\bgan\\b|technology|charging protocol|التقنية"),
        Rule("processor", "Processor", "المعالج", "processor|chipset|المعالج"),
        Rule("port", "Connection", "الاتصال", "\\bports?\\b|connector|usb|interface|\\bconnection\\b|الاتصال|التوصيل|المنفذ"),
        Rule("display", "Display", "الشاشة", "display|screen|panel|الشاشة"),
        Rule("cable", "Included", "المرفقات", "cable|box contents|included"),
        Rule("battery", "Battery", "البطارية", "battery|\\bmah\\b|البطارية"),
        Rule("storage", "Storage", "التخزين", "storage|capacity|التخزين"),
        Rule("ram", "Memory", "الذاكرة", "\\bram\\b|memory|الذاكرة"),
        Rule("camera", "Camera", "الكاميرا", "camera|الكاميرا"),
        Rule("bluetooth", "Bluetooth", "بلوتوث", "bluetooth|بلوتوث")
    )
    private val omittedValue = Regex("(?:n/a|unknown|not specified|غير محدد|غير متوفر)", RegexOption.IGNORE_CASE)
    private val storageOption = Regex("storage|التخزين", RegexOption.IGNORE_CASE)
    private val memoryOption = Regex("(?:ram|memory|الذاكرة)", RegexOption.IGNORE_CASE)

    fun from(specs: Map<String, String>, title: String, options: Set<String>): List<ProductHighlight> {
        val matched = linkedMapOf<String, ProductHighlight>()
        for ((name, raw) in specs) {
            val value = raw.trim()
            val rule = rules.firstOrNull { it.match.containsMatchIn(name) } ?: continue
            if (value.isNotEmpty() && !omittedValue.matches(value)) matched.putIfAbsent(rule.key, rule.with(value))
        }
        fun explicit(key: String, pattern: String, value: (MatchResult) -> String) {
            if (key in matched) return
            val fact = Regex(pattern, RegexOption.IGNORE_CASE).find(title) ?: return
            matched[key] = rules.first { it.key == key }.with(value(fact))
        }
        explicit("power", "\\b(\\d{1,3}(?:\\.\\d+)?)\\s?W\\b") { it.groupValues[1] + "W" }
        explicit("technology", "\\bGaN\\b") { "GaN" }
        explicit("port", "\\bUSB[ -]?C\\b") { "USB-C" }
        explicit("display", "\\bLED\\s+display\\b") { "LED display" }
        explicit("cable", "(?:\\bwith\\s+(?:(?:a|an)\\s+)?(?:USB[ -]?C\\s+)?|&\\s*(?:USB[ -]?C\\s+)?)cable\\b") { "Cable" }
        if (options.any(storageOption::containsMatchIn)) matched.remove("storage")
        if (options.any { memoryOption.matches(it.trim()) }) matched.remove("ram")
        return matched.values.take(6)
    }
}
