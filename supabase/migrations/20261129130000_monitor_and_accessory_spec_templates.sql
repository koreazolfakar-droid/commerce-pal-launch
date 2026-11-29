-- Seed empty display and accessory templates without changing configured category fields.
update public.store_categories as category
set spec_template = preset.template
from (values
  (array['monitor','monitors','display','displays','gaming-monitor','شاشة','شاشات'], $preset${
  "sections": [
    {
      "title": "Display",
      "titleAr": "الشاشة",
      "fields": [
        {
          "key": "display_size",
          "label": "Screen size",
          "labelAr": "حجم الشاشة",
          "unit": "inches"
        },
        {
          "key": "display_resolution",
          "label": "Resolution",
          "labelAr": "الدقة"
        },
        {
          "key": "display_type",
          "label": "Panel technology",
          "labelAr": "تقنية الشاشة"
        },
        {
          "key": "refresh_rate",
          "label": "Refresh rate",
          "labelAr": "معدل التحديث",
          "unit": "Hz"
        },
        {
          "key": "response_time",
          "label": "Response time",
          "labelAr": "زمن الاستجابة",
          "unit": "ms"
        },
        {
          "key": "hdr",
          "label": "HDR support",
          "labelAr": "دعم HDR"
        }
      ]
    },
    {
      "title": "Connections & mounting",
      "titleAr": "التوصيل والتركيب",
      "fields": [
        {
          "key": "ports",
          "label": "Ports",
          "labelAr": "المنافذ"
        },
        {
          "key": "vesa",
          "label": "VESA mount",
          "labelAr": "تثبيت VESA"
        },
        {
          "key": "speaker_support",
          "label": "Built-in speakers",
          "labelAr": "مكبرات الصوت المدمجة"
        }
      ]
    }
  ]
}$preset$::jsonb),
  (array['accessory','accessories','phone-accessories','mobile-accessories','اكسسوارات','إكسسوارات'], $preset${
  "sections": [
    {
      "title": "Compatibility & construction",
      "titleAr": "التوافق والتصميم",
      "fields": [
        {
          "key": "compatibility",
          "label": "Device compatibility",
          "labelAr": "الأجهزة المتوافقة"
        },
        {
          "key": "material",
          "label": "Material",
          "labelAr": "الخامة"
        },
        {
          "key": "dimensions",
          "label": "Dimensions",
          "labelAr": "الأبعاد"
        },
        {
          "key": "weight",
          "label": "Weight",
          "labelAr": "الوزن",
          "unit": "g"
        },
        {
          "key": "finish",
          "label": "Finish",
          "labelAr": "التشطيب"
        },
        {
          "key": "attachment_type",
          "label": "Attachment type",
          "labelAr": "طريقة التركيب"
        },
        {
          "key": "included_accessories",
          "label": "In the box",
          "labelAr": "محتويات العلبة"
        }
      ]
    }
  ]
}$preset$::jsonb)
) as preset(slugs, template)
where category.slug = any(preset.slugs)
  and coalesce(category.spec_template->'sections', '[]'::jsonb) = '[]'::jsonb;
