/**
 * Arabic for the short messages the dashboard shows after an action: toasts,
 * confirmation questions and the errors raised by the data layer. The code
 * keeps writing them in English (tests and logs read them that way) and
 * `localizeMessage` turns them into Arabic when the dashboard is in Arabic.
 */
export const messageTranslationsAr: Record<string, string> = {
  // Catalog
  "Product saved.": "انحفظ المنتج.",
  "Variant image adjustment saved. Storefront refresh requested.":
    "انحفظ تعديل صورة النسخة، والمتجر عم يتحدّث.",
  "Image adjustment saved. Storefront refresh requested.": "انحفظ تعديل الصورة، والمتجر عم يتحدّث.",
  "Product and collections saved.": "انحفظ المنتج والمجموعات.",
  "The product will be removed from the live storefront but kept in the dashboard, including its variants, media, inventory history and order references.":
    "المنتج بيختفي من المتجر وبيضل بالداشبورد مع نسخه وصوره وسجل مخزونه وطلباته.",
  "Archive product": "أرشف المنتج",
  "Archiving...": "عم نأرشف…",
  "Safe deletion is allowed only when the product has no protected stock, order references or inventory history. Otherwise the server will reject the deletion and the product will remain unchanged.":
    "الحذف بيمشي بس إذا المنتج ما إلو مخزون ولا طلبات ولا سجل حركة. غير هيك بينرفض الحذف وبيضل المنتج متل ما هو.",
  "Delete permanently": "احذف نهائياً",
  "Delete variant": "احذف النسخة",
  "This is the primary image. After deletion, the next image in the gallery will become primary automatically.":
    "هيدي الصورة الرئيسية. بعد الحذف بتصير الصورة اللي بعدها هي الرئيسية لحالها.",
  "The image will be removed from this product and its owned media file will be cleaned up when possible.":
    "الصورة بتنشال من هالمنتج، وملفها بينحذف إذا ما حدا غيره عم يستعمله.",
  "Add at least one product.": "أضف منتجاً واحداً على الأقل.",
  "All active primary product images already have card thumbnails.":
    "كل صور المنتجات الرئيسية النشطة عندها صور مصغّرة.",
  "Brand changes saved.": "تم حفظ تعديلات العلامة التجارية.",
  "Brand created successfully.": "تم إنشاء العلامة التجارية.",
  "Brand deleted safely. Product assignments were preserved.":
    "تم حذف العلامة التجارية مع الحفاظ على منتجاتها.",
  "Brand deletion failed.": "تعذّر حذف العلامة التجارية.",
  "Brand duplicated without its products.": "تم نسخ العلامة التجارية بدون منتجاتها.",
  "Brand duplication failed.": "تعذّر نسخ العلامة التجارية.",
  "Brand image removed and changes saved.": "تمت إزالة صورة العلامة وحفظ التعديلات.",
  "Brand name is required.": "اسم العلامة التجارية مطلوب.",
  "Brand order saved.": "تم حفظ ترتيب العلامات التجارية.",
  "Brand save failed.": "تعذّر حفظ العلامة التجارية.",
  "Brand update failed.": "تعذّر تحديث العلامة التجارية.",
  "Bulk update failed.": "تعذّر التحديث الجماعي.",
  "Category created.": "تم إنشاء التصنيف.",
  "Category deleted and its products updated.": "تم حذف التصنيف وتحديث منتجاته.",
  "Category deletion failed.": "تعذّر حذف التصنيف.",
  "Category duplicated without its products.": "تم نسخ التصنيف بدون منتجاته.",
  "Category duplication failed.": "تعذّر نسخ التصنيف.",
  "Category image removed.": "تمت إزالة صورة التصنيف.",
  "Category name is required.": "اسم التصنيف مطلوب.",
  "Category order saved.": "تم حفظ ترتيب التصنيفات.",
  "Category saved.": "تم حفظ التصنيف.",
  "Category update failed.": "تعذّر تحديث التصنيف.",
  "Category does not exist.": "التصنيف غير موجود.",
  "Category not found.": "التصنيف غير موجود.",
  "Choose a destination brand.": "اختر العلامة التجارية المطلوبة.",
  "Collection created.": "تم إنشاء المجموعة.",
  "Collection deleted.": "تم حذف المجموعة.",
  "Collection deletion failed.": "تعذّر حذف المجموعة.",
  "Collection order saved.": "تم حفظ ترتيب المجموعات.",
  "Collection products saved.": "تم حفظ منتجات المجموعة.",
  "Collection saved.": "تم حفظ المجموعة.",
  "Collection title is required.": "عنوان المجموعة مطلوب.",
  "The title is too long. Use up to 160 characters.": "العنوان طويل. استعمل 160 حرفاً كحد أقصى.",
  "The Arabic title is too long. Use up to 160 characters.":
    "العنوان العربي طويل. استعمل 160 حرفاً كحد أقصى.",
  "The handle is too long. Use up to 160 characters.":
    "معرّف الرابط طويل. استعمل 160 حرفاً كحد أقصى.",
  "The description is too long. Use up to 5000 characters.":
    "الوصف طويل. استعمل 5000 حرف كحد أقصى.",
  "The image address is too long. Use up to 2000 characters.":
    "رابط الصورة طويل. استعمل 2000 حرف كحد أقصى.",
  "The SEO title is too long. Use up to 200 characters.":
    "عنوان البحث طويل. استعمل 200 حرف كحد أقصى.",
  "The SEO description is too long. Use up to 500 characters.":
    "وصف البحث طويل. استعمل 500 حرف كحد أقصى.",
  "Enter a title with at least two characters.": "أدخل عنواناً من حرفين على الأقل.",
  "Enter a handle with English letters or numbers, such as summer-offers.":
    "أدخل معرّف رابط بحروف إنكليزية أو أرقام، مثل summer-offers.",
  "Enter an image address that starts with https:// or choose from the library.":
    "أدخل رابط صورة يبدأ بـ https:// أو اختر من المكتبة.",
  "Another collection already uses this handle. Choose a different one.":
    "معرّف الرابط مستعمل لمجموعة أخرى. اختر غيره.",
  "Collections need a database update first. Apply the collection management migration, then try again.":
    "تحتاج المجموعات إلى تحديث قاعدة البيانات أولاً. طبّق تحديث إدارة المجموعات ثم أعد المحاولة.",
  "Someone else saved this collection after you opened it. Your edits are still here.":
    "حفظ شخص آخر هذه المجموعة بعد أن فتحتها. تعديلاتك ما زالت هنا.",
  "Someone else changed this product list. The latest list is shown now.":
    "عدّل شخص آخر قائمة المنتجات. تظهر الآن آخر نسخة.",
  "This product is no longer in the collection. The latest list is shown now.":
    "هذا المنتج لم يعد في المجموعة. تظهر الآن آخر نسخة.",
  "Someone else changed the collections. The latest order is shown now.":
    "عدّل شخص آخر المجموعات. يظهر الآن آخر ترتيب.",
  "One of these products was deleted. The latest list is shown now.":
    "حُذف أحد هذه المنتجات. تظهر الآن آخر نسخة.",
  "This collection no longer exists.": "هذه المجموعة لم تعد موجودة.",
  "Only an administrator can delete a collection.": "المدير وحده يستطيع حذف مجموعة.",
  "Only an administrator can remove products from a collection.":
    "المدير وحده يستطيع إزالة منتجات من مجموعة.",
  "Your account cannot change collections. Sign in again, or ask an administrator.":
    "حسابك لا يستطيع تعديل المجموعات. سجّل الدخول من جديد أو اطلب ذلك من المدير.",
  "The connection was lost before the server answered, so this change is not confirmed.":
    "انقطع الاتصال قبل وصول الرد، ولذلك هذا التعديل غير مؤكد.",
  "The connection was lost before the server answered. The list shows what is saved now. Check it before you try again.":
    "انقطع الاتصال قبل وصول الرد. تعرض القائمة ما هو محفوظ الآن. راجعها قبل إعادة المحاولة.",
  "The connection was lost before the server answered. Load the list again to see what was saved.":
    "انقطع الاتصال قبل وصول الرد. أعد تحميل القائمة لترى ما حُفظ.",
  "The connection was lost before the server answered. Press Create again: the same collection is not added twice.":
    "انقطع الاتصال قبل وصول الرد. اضغط «إنشاء» مرة أخرى: لن تُضاف المجموعة نفسها مرتين.",
  "The connection was lost and nothing was saved. Try again.":
    "انقطع الاتصال ولم يُحفظ شيء. أعد المحاولة.",
  "Choose products and enter a valid collection title and handle.":
    "اختر المنتجات واكتب عنواناً ورابطاً صحيحين للمجموعة.",
  "Enter a valid brand slug.": "اكتب رابطاً صحيحاً للعلامة التجارية.",
  "Enter a valid category slug.": "اكتب رابطاً صحيحاً للتصنيف.",
  "That brand slug is already in use.": "رابط العلامة التجارية مستعمل من قبل.",
  "A brand with that name already exists.": "في علامة تجارية بهالاسم من قبل.",
  "Brand details exceed the supported field limits.": "في خانة أطول من المسموح. اختصرها وجرّب.",
  "Price saved to the catalog.": "انحفظ السعر بالكتالوج.",
  "That category slug is already in use.": "رابط التصنيف مستعمل من قبل.",
  "Keep at least one brand in the catalog.": "لازم تبقى علامة تجارية واحدة على الأقل.",
  "Keep at least one category in the catalog.": "لازم يبقى تصنيف واحد على الأقل.",
  "Moving product failed.": "تعذّر نقل المنتج.",
  "Product assignment failed.": "تعذّر ربط المنتج.",
  "Product assignments changed. Refresh before creating a collection.":
    "تغيّر ربط المنتجات. حدّث الصفحة قبل إنشاء المجموعة.",
  "Product assignment and movement are available below. Custom per-category product ordering is not stored in the current Product model.":
    "ربط المنتجات ونقلها موجود تحت. ترتيب المنتجات داخل كل تصنيف غير محفوظ حالياً.",
  "Product details and collections saved. Variant pricing and inventory stayed independent.":
    "تم حفظ تفاصيل المنتج ومجموعاته. أسعار النسخ ومخزونها لم تتغيّر.",
  "Product details saved. Variant pricing and inventory stayed independent.":
    "تم حفظ تفاصيل المنتج. أسعار النسخ ومخزونها لم تتغيّر.",
  "Product thumbnail backfill failed.": "تعذّر إنشاء الصور المصغّرة للمنتجات.",
  "Products update failed.": "تعذّر تحديث المنتجات.",
  "Removing product from brand failed.": "تعذّرت إزالة المنتج من العلامة التجارية.",
  "Removing product from category failed.": "تعذّرت إزالة المنتج من التصنيف.",
  "Reorder failed.": "تعذّر تغيير الترتيب.",
  "Saving brand order failed.": "تعذّر حفظ ترتيب العلامات التجارية.",
  "Saving category order failed.": "تعذّر حفظ ترتيب التصنيفات.",
  "Select at least one product to assign.": "اختر منتجاً واحداً على الأقل لربطه.",
  "Select at least one product.": "اختر منتجاً واحداً على الأقل.",
  "Select a valid product.": "اختر منتجاً صحيحاً.",
  "Sort order must be a positive number.": "رقم الترتيب لازم يكون موجباً.",
  "Visibility update failed.": "تعذّر تغيير الظهور.",
  "A title and a valid product slug are required.": "العنوان ورابط صحيح للمنتج مطلوبان.",
  "A text field exceeds its limit.": "في حقل نص أطول من الحد المسموح.",
  "Compare-at price is below selling price.": "السعر قبل الخصم أقل من سعر البيع.",
  "Compare-at price must be zero or greater.": "السعر قبل الخصم لازم يكون صفراً أو أكثر.",
  "invalid variant price or stock": "السعر أو المخزون مش مقبول لهالنسخة.",
  "This price was changed somewhere else. Check the new one, then try again.":
    "هالسعر تغيّر من مكان تاني. شوف الجديد وجرّب مرة تانية.",
  "Unable to load the versions.": "ما قدرنا نجيب النسخ.",
  "Unable to save.": "ما انحفظ التعديل.",
  "Enter a valid variant price.": "اكتب سعراً صحيحاً للنسخة.",
  "Variant price must be zero or greater.": "سعر النسخة لازم يكون صفراً أو أكثر.",
  "Variant stock must be a non-negative whole number.":
    "مخزون النسخة لازم يكون رقماً صحيحاً غير سالب.",
  "Stock must be a non-negative whole number.": "المخزون لازم يكون رقماً صحيحاً غير سالب.",
  "Invalid discount or resulting price.": "الخصم أو السعر الناتج غير صحيح.",
  "Price or inventory changed, or access was denied. Reload before applying.":
    "تغيّر السعر أو المخزون، أو ما عندك صلاحية. حدّث الصفحة قبل التطبيق.",
  "Save the category before uploading an image.": "احفظ التصنيف قبل رفع صورة.",
  "Only dashboard admins can permanently delete products.": "حذف المنتجات نهائياً للمسؤول فقط.",
  "Only dashboard admins can permanently delete variants.": "حذف النسخ نهائياً للمسؤول فقط.",
  "Import failed.": "تعذّر الاستيراد.",
  "Invalid CSV": "ملف CSV غير صحيح.",
  "CSV is too large.": "ملف CSV كبير جداً.",

  // Orders and customers
  "Customers refreshed.": "تم تحديث العملاء.",
  "Delivery fee must be between 0 and 10000.": "رسوم التوصيل لازم تكون بين 0 و10000.",
  "Delivery fee must be a non-negative number with up to 2 decimals.":
    "رسوم التوصيل لازم تكون رقماً غير سالب بخانتين عشريتين كحد أقصى.",
  "Delivery fee updated.": "تم تحديث رسوم التوصيل.",
  "Free delivery applied.": "تم تطبيق التوصيل المجاني.",
  "Enter a valid customer name and phone.": "اكتب اسماً ورقم هاتف صحيحين للعميل.",
  "Order status update failed.": "تعذّر تحديث حالة الطلب.",
  "Orders refreshed.": "تم تحديث الطلبات.",
  "Unable to copy order number.": "تعذّر نسخ رقم الطلب.",
  "Unable to load order.": "تعذّر تحميل الطلب.",
  "Unable to load customer.": "تعذّر تحميل العميل.",
  "Unable to load customers.": "تعذّر تحميل العملاء.",
  "Customer not found.": "هالعميل مش موجود.",
  "Customers export failed.": "تعذّر تصدير العملاء.",
  "Customer save failed.": "تعذّر حفظ العميل.",
  "Customer tag added.": "انضاف الوسم.",
  "This tag is already there.": "هالوسم موجود من قبل.",
  "Customer note saved.": "انحفظت الملاحظة.",
  "Customer blocked.": "صار العميل محظور.",
  "Customer unblocked.": "انرفع الحظر عن العميل.",
  "Customer marked as VIP.": "صار العميل مميز.",
  "Customer is no longer VIP.": "ما عاد العميل مميز.",
  "Unable to activate warranty.": "تعذّر تفعيل الكفالة.",
  "Unable to update this device.": "تعذّر تحديث هذا الجهاز.",

  // Inventory, purchasing and receiving
  "Inventory adjustment failed.": "تعذّر تعديل المخزون.",
  "Inventory refreshed.": "تم تحديث المخزون.",
  "Inventory update failed.": "تعذّر تحديث المخزون.",
  "Inventory changed in another session. Refresh and try again.":
    "تغيّر المخزون من جلسة ثانية. حدّث الصفحة وجرّب من جديد.",
  "Stock changed in another session. Refresh the product before adjusting inventory.":
    "تغيّر المخزون من جلسة ثانية. حدّث المنتج قبل تعديل الكمية.",
  "Unable to load movement history.": "تعذّر تحميل سجل الحركة.",
  "Attachment upload failed.": "تعذّر رفع المرفق.",
  "Attachment uploaded.": "تم رفع المرفق.",
  "Attachment must be 20 MB or smaller.": "حجم المرفق لازم يكون 20 ميغابايت أو أقل.",
  "PO number is required.": "رقم أمر الشراء مطلوب.",
  "PO submission failed.": "تعذّر إرسال أمر الشراء.",
  "Purchase order action failed.": "تعذّر تنفيذ الإجراء على أمر الشراء.",
  "Purchase order creation failed.": "تعذّر إنشاء أمر الشراء.",
  "Purchase order draft created.": "تم إنشاء مسودة أمر الشراء.",
  "Purchase order draft deleted.": "تم حذف مسودة أمر الشراء.",
  "Purchase order draft updated.": "تم تحديث مسودة أمر الشراء.",
  "Purchase order was not found.": "أمر الشراء غير موجود.",
  "Only PDF, JPEG, PNG, WebP, HEIC or HEIF files can be attached.":
    "فيك ترفق ملفات PDF أو JPEG أو PNG أو WebP أو HEIC أو HEIF بس.",
  "Enter at least one received or damaged unit.": "اكتب قطعة واحدة على الأقل، مستلمة أو تالفة.",
  "Confirm the warning before receiving more than the remaining PO quantity.":
    "أكّد الكمية الزائدة قبل ما تستلم أكتر من الباقي بأمر الشراء.",
  "A reason is required for excess delivery.": "اكتب سبب الكمية الزائدة.",
  "The excess delivery reason must be 500 characters or fewer.":
    "سبب الكمية الزائدة لازم ما يزيد عن 500 حرف.",
  "Purchase order refreshed.": "تم تحديث أمر الشراء.",
  "Purchase order update failed.": "تعذّر تحديث أمر الشراء.",
  "Purchase orders and receiving refreshed.": "تم تحديث أوامر الشراء والاستلام.",
  "Receiving approval failed.": "تعذّر اعتماد الاستلام.",
  "Receiving approved and stock updated.": "تم اعتماد الاستلام وتحديث المخزون.",
  "Receiving document uploaded.": "تم رفع مستند الاستلام.",
  "Receiving draft created. Review serials, invoice matching, then approve.":
    "تم إنشاء مسودة الاستلام. راجع الأرقام التسلسلية ومطابقة الفاتورة ثم اعتمد.",
  "Receiving draft creation failed.": "تعذّر إنشاء مسودة الاستلام.",
  "Receiving draft updated.": "تم تحديث مسودة الاستلام.",
  "Receiving draft voided.": "تم إلغاء مسودة الاستلام.",
  "Receiving record was not found.": "سجل الاستلام غير موجود.",
  "Saving serials failed.": "تعذّر حفظ الأرقام التسلسلية.",
  "Serial / IMEI data saved.": "تم حفظ الأرقام التسلسلية / IMEI.",
  "Select a store / warehouse.": "اختر المتجر أو المستودع.",
  "Select a supplier.": "اختر المورّد.",
  "Select an open purchase order.": "اختر أمر شراء مفتوحاً.",
  "Invoice number is required.": "رقم الفاتورة مطلوب.",
  "Supplier created.": "تم إنشاء المورّد.",
  "Supplier creation failed.": "تعذّر إنشاء المورّد.",
  "Supplier name is required.": "اسم المورّد مطلوب.",
  "Location name and code are required.": "اسم الموقع ورمزه مطلوبان.",
  "Void failed.": "تعذّر الإلغاء.",
  "Void reason is required.": "سبب الإلغاء مطلوب.",
  "Cancellation reason is required.": "سبب الإلغاء مطلوب.",
  "Rejection reason is required.": "سبب الرفض مطلوب.",
  "Add at least one PO item.": "أضف صنفاً واحداً على الأقل لأمر الشراء.",
  "Add at least one receiving line.": "أضف سطر استلام واحداً على الأقل.",
  "Cost must be zero or greater.": "التكلفة لازم تكون صفراً أو أكثر.",
  "Unit cost must be zero or greater.": "تكلفة الوحدة لازم تكون صفراً أو أكثر.",
  "Enter a positive exchange rate.": "اكتب سعر صرف أكبر من صفر.",
  "Enter at least one received, damaged or rejected quantity.":
    "اكتب كمية مستلمة أو تالفة أو مرفوضة واحدة على الأقل.",
  "Only draft purchase orders can be edited.": "يمكن تعديل مسودات أوامر الشراء فقط.",
  "Only dashboard admins can delete procurement documents.": "حذف مستندات المشتريات للمسؤول فقط.",
  "The same product / variant cannot be added twice.": "لا يمكن إضافة المنتج / النسخة مرتين.",
  "The same product/variant cannot be added twice.": "لا يمكن إضافة المنتج / النسخة مرتين.",
  "This procurement record changed in another session. Refresh and try again.":
    "تغيّر هذا السجل من جلسة ثانية. حدّث الصفحة وجرّب من جديد.",
  "This procurement record needs to be refreshed before it can be changed.":
    "حدّث الصفحة قبل تعديل هذا السجل.",
  "Unable to load purchase order.": "تعذّر تحميل أمر الشراء.",
  "Unable to load receiving record.": "تعذّر تحميل سجل الاستلام.",
  "Unable to load suppliers.": "تعذّر تحميل الموردين.",

  // Homepage, hero, navigation, media and SEO
  "Add a primary button label before publishing.": "اكتب نص الزر الأساسي قبل النشر.",
  "Add a secondary button label before publishing.": "اكتب نص الزر الثانوي قبل النشر.",
  "Choose a destination before publishing the primary button.": "اختر وجهة الزر الأساسي قبل النشر.",
  "Choose a destination before publishing the secondary button.":
    "اختر وجهة الزر الثانوي قبل النشر.",
  "Choose a destination for the primary button.": "اختر وجهة الزر الأساسي.",
  "Choose a destination for the secondary button.": "اختر وجهة الزر الثانوي.",
  "Primary custom URL must be an internal /path or an HTTP(S) URL.":
    "رابط الزر الأساسي لازم يكون مساراً داخلياً /path أو رابط HTTP(S).",
  "Secondary custom URL must be an internal /path or an HTTP(S) URL.":
    "رابط الزر الثانوي لازم يكون مساراً داخلياً /path أو رابط HTTP(S).",
  "Core storefront sections cannot be deleted. Hide or set them to Draft instead.":
    "أقسام المتجر الأساسية لا تُحذف. أخفِها أو حوّلها لمسودة.",
  "Core storefront sections cannot be deleted. Hide them instead.":
    "أقسام المتجر الأساسية لا تُحذف. أخفِها بدل الحذف.",
  "Deleting homepage section failed.": "تعذّر حذف قسم الصفحة الرئيسية.",
  "End time must be after start time.": "وقت النهاية لازم يكون بعد وقت البداية.",
  "Save or discard unsaved Hero changes before changing this switch.":
    "احفظ تعديلات البنر أو تجاهلها قبل ما تغيّر هالمفتاح.",
  "GIF preserved to keep animation.": "ضلّت GIF لحتى تضل الحركة.",
  "HEIC/HEIF preserved because browser-side WebP conversion support is not reliable.":
    "ضلّت HEIC/HEIF لأن تحويلها إلى WebP بالمتصفح مش مضمون.",
  "Hero duplicated as draft.": "تم نسخ البنر كمسودة.",
  "Hero order saved.": "تم حفظ ترتيب البنرات.",
  "Hero slide created.": "تم إنشاء البنر.",
  "Hero slide deleted.": "تم حذف البنر.",
  "Hero slide saved.": "تم حفظ البنر.",
  "Homepage section deleted.": "تم حذف قسم الصفحة الرئيسية.",
  "Keep at least one homepage section.": "لازم يبقى قسم واحد على الأقل بالصفحة الرئيسية.",
  "Save or discard unsaved Hero changes before duplicating.":
    "احفظ تعديلات البنر أو تجاهلها قبل النسخ.",
  "Save or discard unsaved Hero changes before reordering slides.":
    "احفظ تعديلات البنر أو تجاهلها قبل تغيير الترتيب.",
  "Saving homepage sections failed.": "تعذّر حفظ أقسام الصفحة الرئيسية.",
  "Section duplicated locally. Save changes to persist it.":
    "تم نسخ القسم هنا. احفظ التعديلات لتثبيته.",
  "Unable to load homepage sections.": "تعذّر تحميل أقسام الصفحة الرئيسية.",
  "Unsaved section removed.": "تمت إزالة القسم غير المحفوظ.",
  "Upload a desktop image before publishing.": "ارفع صورة الديسكتوب قبل النشر.",
  "Upload or cancel the pending Hero image before saving the slide.":
    "ارفع الصورة المعلّقة أو ألغِها قبل حفظ البنر.",
  "Wait for the current Hero action to finish first.": "انتظر انتهاء العملية الحالية أولاً.",
  "Wait for the image upload to finish before saving.": "انتظر انتهاء رفع الصورة قبل الحفظ.",
  "Delete this Hero slide? Unsaved changes will be discarded. Uploaded media stays in Media Library.":
    "التعديلات غير المحفوظة بتضيع، والصور المرفوعة بتضل بمكتبة الوسائط.",
  "Delete this Hero slide? Uploaded media stays in Media Library.":
    "البنر بينحذف من المتجر، والصور المرفوعة بتضل بمكتبة الوسائط.",
  "Discard unsaved Hero changes?": "تجاهل تعديلات البنر غير المحفوظة؟",
  "Refresh and discard unsaved Hero changes?": "تحديث الصفحة وتجاهل تعديلات البنر غير المحفوظة؟",
  "Navigation delete failed.": "تعذّر حذف عنصر التنقل.",
  "Navigation item created.": "تم إنشاء عنصر التنقل.",
  "Navigation item deleted.": "تم حذف عنصر التنقل.",
  "Navigation item updated.": "تم تحديث عنصر التنقل.",
  "Navigation save failed.": "تعذّر حفظ عنصر التنقل.",
  "Navigation label is required.": "اسم عنصر التنقل مطلوب.",
  "Navigation URL must be a site path, #anchor, or a valid http(s) URL without embedded credentials.":
    "الرابط لازم يكون مساراً بالموقع أو #anchor أو رابط http(s) صحيحاً بدون بيانات دخول.",
  "Only admins can delete navigation items.": "حذف عناصر التنقل للمسؤول فقط.",
  "Only dashboard admins can delete navigation items.": "حذف عناصر التنقل للمسؤول فقط.",
  "Only admins can delete SEO pages.": "حذف صفحات SEO للمسؤول فقط.",
  "Only dashboard admins can delete SEO pages.": "حذف صفحات SEO للمسؤول فقط.",
  "Only dashboard admins can delete media.": "حذف الوسائط للمسؤول فقط.",
  "JSON-LD must be a valid JSON object.": "‏JSON-LD لازم يكون كائن JSON صحيحاً.",
  "JSON-LD must be a JSON object.": "‏JSON-LD لازم يكون كائن JSON.",
  "SEO delete failed.": "تعذّر حذف إعدادات SEO.",
  "SEO metadata saved.": "تم حفظ بيانات SEO.",
  "SEO row deleted.": "تم حذف إعدادات SEO للصفحة.",
  "SEO save failed.": "تعذّر حفظ بيانات SEO.",
  "The home SEO row is protected. Set it non-public instead.":
    "صفحة SEO الرئيسية محمية. اجعلها غير عامة بدل حذفها.",
  "Adjusted copy saved to the media library.": "تم حفظ النسخة المعدّلة بمكتبة الوسائط.",
  "Global image scan failed.": "تعذّر فحص الصور.",
  "Image adjustment failed.": "تعذّر تعديل الصورة.",
  "Image upload failed.": "تعذّر رفع الصورة.",
  "Logo editor failed.": "تعذّر فتح محرر الشعار.",
  "Logo upload failed.": "تعذّر رفع الشعار.",
  "Logo uploaded. Save changes to publish it.": "تم رفع الشعار. احفظ التعديلات لنشره.",
  "No safe old originals are waiting for cleanup.": "لا توجد صور أصلية قديمة جاهزة للتنظيف.",
  "Old-original cleanup scan failed.": "تعذّر فحص الصور الأصلية القديمة.",
  "Safe cleanup failed.": "تعذّر التنظيف.",
  "Unable to load media.": "تعذّر تحميل الوسائط.",
  "Unable to read image.": "تعذّرت قراءة الصورة.",
  "Alternative text must be 500 characters or fewer.": "النص البديل لازم يكون 500 حرف أو أقل.",
  "Image file is empty.": "ملف الصورة فارغ.",
  "Image must be 20 MB or smaller.": "حجم الصورة لازم يكون 20 ميغابايت أو أقل.",
  "Hero source images must be 20MB or smaller.": "حجم صورة الشريحة لازم يكون 20 ميغابايت أو أقل.",
  "The selected file is empty.": "الملف المختار فارغ.",
  "The selected image is empty.": "الصورة المختارة فارغة.",
  "The selected image could not be decoded.": "تعذّرت قراءة الصورة المختارة.",
  "Use JPG, PNG, WebP or AVIF images.": "استعمل صور JPG أو PNG أو WebP أو AVIF.",
  "Unsupported image type. Use JPG, PNG, WebP, AVIF, GIF, HEIC or HEIF. SVG is blocked for security.":
    "نوع الصورة غير مدعوم. استعمل JPG أو PNG أو WebP أو AVIF أو GIF أو HEIC أو HEIF. ملفات SVG ممنوعة لأسباب أمنية.",
  "WebP conversion failed.": "تعذّر تحويل الصورة إلى WebP.",
  "Image conversion is not supported in this browser.": "هذا المتصفح لا يدعم تحويل الصور.",
  "Generate lightweight 480px WebP thumbnails for all active primary product images still missing them? Processing stays sequential and original product images remain unchanged.":
    "إنشاء صور WebP مصغّرة (480px) لكل صور المنتجات الرئيسية النشطة التي تنقصها؟ تتم المعالجة واحدة بعد واحدة والصور الأصلية لا تتغيّر.",

  // AI assistant
  "AI assistant failed.": "تعذّر تشغيل المساعد الذكي.",
  "AI assistant request failed.": "تعذّر طلب المساعد الذكي.",
  "AI assistant returned an invalid response.": "وصل رد غير صالح من المساعد الذكي.",
  "AI returned no form results.": "لم يرجع المساعد الذكي أي نتائج.",
  "AI research query is too long.": "نص البحث طويل جداً.",
  "AI suggested an unsupported category icon, so the current icon was kept.":
    "اقترح المساعد أيقونة غير مدعومة، فبقيت الأيقونة الحالية.",
  "AI website suggestion was not a valid HTTP(S) URL, so it was not applied.":
    "الموقع المقترح ليس رابط HTTP(S) صحيحاً، فلم يُطبّق.",

  // Settings, security and general
  "All other sessions were revoked.": "تم إنهاء كل الجلسات الأخرى.",
  "Could not rename passkey.": "تعذّرت إعادة تسمية مفتاح المرور.",
  "Could not revoke all sessions.": "تعذّر إنهاء كل الجلسات.",
  "Could not revoke other sessions.": "تعذّر إنهاء الجلسات الأخرى.",
  "Dashboard session expired after 30 minutes of inactivity.":
    "انتهت الجلسة بعد 30 دقيقة بدون نشاط.",
  "Passkey authentication is not available for this dashboard yet.":
    "الدخول بمفاتيح المرور غير متاح بعد لهذه اللوحة.",
  "Brand color must be a six-digit hexadecimal color.": "لون الهوية لازم يكون رمز HEX من ستة أحرف.",
  "Optimized logo must be 5 MB or smaller.": "حجم الشعار بعد الضغط لازم ما يتخطى 5 MB.",
  "Dashboard authentication is required.": "لازم تسجّل الدخول للوحة التحكم.",
  "Dashboard MFA activation is incomplete.": "تفعيل التحقق بخطوتين ما اكتمل.",
  "Dashboard staff access is required before MFA enrollment.":
    "لازم يكون إلك صلاحية فريق قبل تفعيل التحقق بخطوتين.",
  "A verified authenticator factor already exists for this account.":
    "في تطبيق مصادقة مفعّل لهالحساب.",
  "Verification service is temporarily unavailable. Try again shortly.":
    "خدمة التحقق مش متاحة هلق. جرّب بعد شوي.",
  "Passkey service is temporarily unavailable. Try again shortly.":
    "خدمة مفاتيح المرور مش متاحة هلق. جرّب بعد شوي.",
  "Passkey settings could not be updated.": "تعذّر تحديث مفاتيح المرور.",
  "Passkey sign-in could not be completed.": "تعذّر إكمال الدخول بمفتاح المرور.",
  "Passkey verification failed. Try again.": "تعذّر التحقق من مفتاح المرور. جرّب من جديد.",
  "Passkey request was cancelled or timed out.": "انلغى طلب مفتاح المرور أو خلص وقته.",
  "Passkey authentication is not available on this site origin.":
    "الدخول بمفاتيح المرور مش متاح على هالعنوان.",
  "No matching passkey could be verified.": "ما في مفتاح مرور مطابق.",
  "The passkey request expired. Try again.": "خلص وقت طلب مفتاح المرور. جرّب من جديد.",
  "This account has reached the maximum number of registered passkeys.":
    "وصل الحساب لأكبر عدد من مفاتيح المرور.",
  "This passkey is already registered to the account.": "مفتاح المرور هيدا مسجّل بالحساب من قبل.",
  "Too many passkey requests. Wait a moment and try again.":
    "طلبات مفاتيح المرور كتيرة. انطر شوي وجرّب من جديد.",
  "Passkey removed.": "تمت إزالة مفتاح المرور.",
  "Passkey renamed.": "تمت إعادة تسمية مفتاح المرور.",
  "Passkey could not be registered. Try again.": "تعذّر تسجيل مفتاح المرور. جرّب من جديد.",
  "Passkey name must be between 1 and 120 characters.":
    "اسم مفتاح المرور لازم يكون بين 1 و120 حرفاً.",
  "Passkeys are not supported by this browser or secure context.":
    "مفاتيح المرور غير مدعومة بهذا المتصفح.",
  "A verified authenticator is required before changing passkeys.":
    "يلزم تطبيق مصادقة مفعّل قبل تعديل مفاتيح المرور.",
  "Complete second-factor verification before viewing passkeys.":
    "أكمل التحقق بخطوتين لعرض مفاتيح المرور.",
  "Fresh authenticator verification is required before adding a passkey.":
    "يلزم تحقق جديد من تطبيق المصادقة قبل إضافة مفتاح مرور.",
  "Fresh authenticator verification is required before changing passkeys.":
    "يلزم تحقق جديد من تطبيق المصادقة قبل تعديل مفاتيح المرور.",
  "Multi-factor authentication is required.": "التحقق بخطوتين مطلوب.",
  "Authenticator verification failed.": "تعذّر التحقق من رمز تطبيق المصادقة.",
  "Enter the numeric code from your authenticator app.": "اكتب الرمز من تطبيق المصادقة.",
  "Enter your dashboard email first.": "اكتب بريدك الإلكتروني أولاً.",
  "Enter a valid dashboard email address.": "اكتب بريداً إلكترونياً صحيحاً.",
  "Complete the security verification before signing in.": "أكمل التحقق الأمني قبل تسجيل الدخول.",
  "Complete the security verification before requesting a reset.":
    "أكمل التحقق الأمني قبل طلب إعادة التعيين.",
  "Password recovery link failed.": "تعذّر إرسال رابط استعادة كلمة المرور.",
  "Use at least 10 characters for the new password.":
    "كلمة المرور الجديدة لازم تكون 10 أحرف على الأقل.",
  "This password appears in known breach data. Choose a unique password that you have never used elsewhere.":
    "كلمة المرور هذه ظهرت بتسريبات معروفة. اختر كلمة جديدة لم تستعملها من قبل.",
  "Secure password update failed.": "تعذّر تحديث كلمة المرور.",
  "Too many verification attempts. Wait a moment and try again.":
    "محاولات تحقق كثيرة. انتظر قليلاً وجرّب من جديد.",
  "Verification code could not be confirmed.": "تعذّر تأكيد رمز التحقق.",
  "Unable to load security center.": "تعذّر تحميل مركز الأمان.",
  "Unable to load passkeys.": "تعذّر تحميل مفاتيح المرور.",
  "Remove this passkey? You will no longer be able to use it to sign in.":
    "إزالة مفتاح المرور؟ لن تقدر تستعمله لتسجيل الدخول بعد ذلك.",
  "Sign out failed.": "تعذّر تسجيل الخروج.",
  "Sign out every Space Call dashboard session on every device?":
    "تسجيل الخروج من كل جلسات لوحة التحكم على كل الأجهزة؟",
  "Sign out every other Space Call dashboard session and keep this device signed in?":
    "تسجيل الخروج من كل الجلسات الأخرى مع إبقاء هذا الجهاز؟",
  "Saving settings failed.": "تعذّر حفظ الإعدادات.",
  "Settings refreshed.": "تم تحديث الإعدادات.",
  "Store settings saved.": "تم حفظ إعدادات المتجر.",
  "Store name must be between 2 and 80 characters.": "اسم المتجر لازم يكون بين 2 و80 حرفاً.",
  "WhatsApp number is too short.": "رقم واتساب قصير جداً.",
  "Unable to load settings.": "تعذّر تحميل الإعدادات.",
  "Unable to load products.": "تعذّر تحميل المنتجات.",
  "Unable to load brands.": "تعذّر تحميل العلامات التجارية.",
  "Unable to load categories.": "تعذّر تحميل التصنيفات.",
  "Unable to load collections.": "تعذّر تحميل المجموعات.",
  "Unable to load collection.": "تعذّر تحميل المجموعة.",
  "Delete failed.": "تعذّر الحذف.",
  "Save failed.": "تعذّر الحفظ.",
  "Upload failed.": "تعذّر الرفع.",
  "Clipboard unavailable": "الحافظة غير متاحة.",
  "A service package variant no longer exists. Reload and try again.":
    "في باقة ما بقى موجودة. حدّث الصفحة وجرّب.",
  "The package image could not be linked. Retry saving the packages.":
    "صورة الباقة ما انربطت. احفظ الباقات مرة تانية.",
  "Enter the name or subject of this form first.": "اكتب الاسم أو الموضوع بالأول.",
  "Source information must be 12,000 characters or fewer.":
    "معلومات المصدر لازم تكون 12,000 حرف أو أقل.",
  "The form context is too large. Shorten the supplied information and try again.":
    "المعلومات طويلة كتير. اختصرها وجرّب مرة تانية.",
  "Image uploaded to the media library.": "ارتفعت الصورة عالمكتبة.",
  "Could not remove the background.": "ما قدرنا نشيل الخلفية.",
  "Could not save the edited image.": "ما قدرنا نحفظ الصورة المعدّلة.",
  "Turnstile failed to load.": "ما تحمّل فحص الأمان. حدّث الصفحة وجرّب.",
  "Collection creation failed.": "تعذّر إنشاء المجموعة.",
  "Unable to load inventory.": "تعذّر تحميل المخزون.",
  "Order not found.": "الطلب مش موجود.",
  "The picture could not be opened.": "ما قدرنا نفتح الصورة.",
  "Only JPG, PNG, WebP or AVIF images up to 20 MB are accepted.":
    "بس صور JPG أو PNG أو WebP أو AVIF لحد 20 MB.",
  "Compare-at price cannot be below the variant selling price.":
    "السعر قبل الخصم ما بيصير يكون أقل من سعر بيع النسخة.",
  "Only admins can permanently delete published sections.":
    "حذف الأقسام المنشورة نهائياً للمسؤول فقط.",
  "Orders export failed.": "تعذّر تصدير الطلبات.",
  "Unable to load procurement analytics.": "تعذّر تحميل تحليلات المشتريات.",
  "Moderation failed": "تعذّر تحديث التقييم.",
  "Feedback unavailable": "التقييمات مش متاحة هلق.",
  "Receiving record is not loaded.": "سجل الاستلام ما تحمّل بعد.",
  "Receiving draft is not loaded.": "مسودة الاستلام ما تحمّلت بعد.",
  "Inbox upgrade unavailable": "علبة الرسائل مش متاحة هلق.",
  "Homepage changes saved.": "انحفظت تعديلات الصفحة الرئيسية.",
  "Homepage sections published.": "انتشرت أقسام الصفحة الرئيسية.",
  "Duplicate homepage section internal ID.": "في قسمين بنفس المعرّف الداخلي.",
  "Only dashboard admins can permanently delete homepage sections.":
    "حذف أقسام الصفحة الرئيسية نهائياً للمسؤول فقط.",
  "The optimized image must be 10 MB or smaller.": "الصورة بعد الضغط لازم تكون 10 MB أو أقل.",
  "Brand website must be a site path, #anchor, or a valid http(s) URL without embedded credentials.":
    "رابط موقع العلامة غلط. اكتبه متل https://example.com.",
  "Import 1–100 brands.": "فيك تستورد من علامة لـ 100 علامة.",
  "Sign-in security check is temporarily unavailable. Try again shortly.":
    "فحص أمان الدخول مش متاح هلق. جرّب بعد شوي.",
  "Passkey verification could not be confirmed.": "ما تأكد مفتاح المرور.",
  "Passkey verification could not be started. Sign in again and try once more.":
    "ما بلّش التحقق من مفتاح المرور. سجّل دخولك من جديد وجرّب.",
  "Passkey verification did not produce a valid proof.": "ما تأكد مفتاح المرور. جرّب مرة تانية.",
  "Passkey verification did not unlock this dashboard session.":
    "ما انفتحت الجلسة بمفتاح المرور. جرّب مرة تانية.",
  "Supabase did not return a complete TOTP enrollment.":
    "ما اكتمل إعداد تطبيق المصادقة. جرّب مرة تانية.",
  "MFA verification did not promote this session to AAL2.":
    "ما اكتمل التحقق بخطوتين. جرّب مرة تانية.",
  "Dashboard security session is unavailable.": "الجلسة مش متاحة. سجّل دخولك من جديد.",
  "AAL2 multi-factor verification is required before changing the password.":
    "لازم التحقق بخطوتين قبل تغيير كلمة السر.",
  "Secure password update was rejected. Verify MFA and try a different password.":
    "انرفض تغيير كلمة السر. اعمل التحقق بخطوتين وجرّب كلمة تانية.",
  "CSV validation returned an invalid result.": "ما اكتمل فحص ملف CSV. جرّب مرة تانية.",
  "Import returned an invalid result.": "ما وصل تأكيد الاستيراد. حدّث الصفحة وتأكد قبل ما تعيد.",
  "Converted product image must be 10 MB or smaller.":
    "صورة المنتج بعد الضغط لازم تكون 10 MB أو أقل.",
  "Image no longer exists or cannot be edited.": "الصورة ما بقى موجودة أو ما فيك تعدّلها.",
  "Open this category in Categories to add its specification fields.":
    "افتح هالتصنيف من صفحة التصنيفات لتضيف خاناته.",
  "Open this category in Categories to show it in the store.":
    "افتح هالتصنيف من صفحة التصنيفات لتظهره بالمتجر.",
  "Converted category image must be 10 MB or smaller.":
    "صورة التصنيف بعد الضغط لازم تكون 10 MB أو أقل.",
  "Invalid hero schedule date.": "تاريخ البنر غلط.",
  "Optimized hero image must be 10MB or smaller.": "صورة البنر بعد الضغط لازم تكون 10 MB أو أقل.",
  "Only dashboard admins can bulk-optimize media.": "ضغط كل الصور سوا للمسؤول فقط.",
  "Invalid navigation area.": "مكان الرابط غلط.",
  "Invalid navigation icon type.": "نوع أيقونة الرابط غلط.",
  "Staff access is required": "هالصفحة لفريق المتجر بس.",
  dashboard_staff_required: "هالصفحة لفريق المتجر بس.",
  "Optimized variant image must be 10 MB or smaller.":
    "صورة النسخة بعد الضغط لازم تكون 10 MB أو أقل.",
  "Attachment must belong to a PO or receiving.": "المرفق لازم يكون تابع لأمر شراء أو استلام.",
  "Only administrators can view the staff directory.": "لائحة الفريق للمسؤول فقط.",
  "Analytics returned an invalid response. Refresh and try again.":
    "ما وصلت أرقام التحليلات كاملة. حدّث الصفحة وجرّب.",
  "Choose valid start and end dates.": "اختار تاريخ بداية وتاريخ نهاية صحيحين.",
  "The end date cannot be in the future.": "تاريخ النهاية ما بيصير يكون بالمستقبل.",
  "The end date must be on or after the start date.":
    "تاريخ النهاية لازم يكون بعد البداية أو بنفس اليوم.",
  "Choose a date range of up to 366 days.": "اختار فترة لحد 366 يوم.",
  "Canonical URL must point to a Space Call product.":
    "الرابط الأساسي لازم يكون لمنتج من Space Call.",
  "CSV needs a header and at least one data row.":
    "ملف CSV لازم يكون فيه سطر عناوين وسطر بيانات واحد على الأقل.",
  "Invalid product condition.": "حالة المنتج غلط.",
  "Use the condition column for product condition.": "اكتب حالة المنتج بعمود condition.",
  "Duplicate product or variant. Variants require the same explicit slug and distinct options.":
    "في منتج أو نسخة مكررة. النسخ لازم يكون إلها نفس الرابط وخيارات مختلفة.",
  "Duplicate SKU in the file.": "في SKU مكرر بالملف.",
  "Duplicate barcode in the file.": "في باركود مكرر بالملف.",
  "Security check is temporarily unavailable. Your password was not changed. Try again shortly.":
    "فحص الأمان مش متاح هلق، وكلمة السر ما تغيّرت. جرّب بعد شوي.",
  "Secure password screening is unavailable in this browser.":
    "هالمتصفح ما بيقدر يفحص أمان كلمة السر.",
  "Password breach screening timed out. Try again.": "طوّل فحص كلمة السر. جرّب مرة تانية.",
  "Password breach screening is temporarily unavailable.": "فحص كلمة السر مش متاح هلق.",
  "File cleanup failed and the library entry could not be restored. Refresh and contact support.":
    "تعذّر حذف الملف وما رجعت الصورة عالمكتبة. حدّث الصفحة وتواصل مع الدعم.",
  "File cleanup failed. The library entry was restored; try again.":
    "تعذّر حذف الملف ورجّعنا الصورة عالمكتبة. جرّب مرة تانية.",
  "Generated thumbnail is empty.": "الصورة المصغّرة طلعت فاضية.",
  "Media storage metadata is incomplete.": "معلومات تخزين الصورة ناقصة.",
  "Optimized image is empty.": "الصورة المضغوطة طلعت فاضية.",
  "Optimized output is empty.": "الصورة المضغوطة طلعت فاضية.",
  "Optimized image must be 10 MB or smaller.": "الصورة المضغوطة لازم تكون 10 MB أو أقل.",
  "Optimized output must be WebP.": "الصورة المضغوطة لازم تكون WebP.",
  "Page slug must use lowercase letters, numbers, slash, hyphen or underscore.":
    "معرّف الصفحة بيقبل أحرف إنجليزية صغيرة وأرقام و / و - و _ بس.",
  "Invalid image dimensions.": "أبعاد الصورة غلط.",
  "Unable to analyze this image.": "ما قدرنا نفحص هالصورة.",
  "Conversion failed.": "تعذّر تحويل الصورة.",
  "Only dashboard admins can optimize existing media.": "تحسين الصور الموجودة للمسؤول فقط.",
  "Media load failed.": "تعذّر تحميل الصور.",
  "SEO load failed.": "تعذّر تحميل صفحات SEO.",
  "Navigation load failed.": "تعذّر تحميل الروابط.",
  "Slug must use lowercase letters, numbers, and single hyphens":
    "الرابط لازم يكون بأحرف إنكليزية صغيرة وأرقام وشرطات",
  "This slug is already used by another catalog entry": "هالرابط مستعمل بمكان تاني بالكتالوج",
  "Unsupported dashboard icon": "هالأيقونة مش موجودة بالداشبورد",
  "Website must use HTTP(S)": "رابط الموقع لازم يبدأ بـ http أو https",
  "Website is not a valid URL": "رابط الموقع مش صحيح",
  "Empty suggestion": "الاقتراح فاضي",
  "This field changed after research. Run the assistant again to avoid overwriting your edits.":
    "هالخانة تغيّرت بعد البحث. شغّل المساعد من جديد حتى ما يمحي تعديلك.",
  "Existing value is protected by fill-empty mode.": "الخانة معبّاية، والمساعد عم يعبّي الفاضي بس.",
  "Add a reliable source, select a suggestion for review, or enter this value manually.":
    "أضف مصدر موثوق، أو اختار اقتراح للمراجعة، أو اكتب القيمة بإيدك.",
  "Not enough reliable information. Add a source or enter this value manually.":
    "ما في معلومات موثوقة كفاية. أضف مصدر أو اكتب القيمة بإيدك.",
  "Category slug availability could not be verified": "ما قدرنا نتأكد إذا رابط التصنيف متاح",
  "Slug is already used by another category": "الرابط مستعمل لتصنيف تاني",
  "Slug is available in Supabase": "الرابط متاح",
  "Brand slug availability could not be verified": "ما قدرنا نتأكد إذا رابط العلامة متاح",
  "Slug is already used by another brand": "الرابط مستعمل لعلامة تانية",
  "Collection handle availability could not be verified": "ما قدرنا نتأكد إذا رابط المجموعة متاح",
  "This handle is already used by another collection": "الرابط مستعمل لمجموعة تانية",
  "Collection handle is available": "رابط المجموعة متاح",
  "Brand mapping could not be verified": "ما قدرنا نتأكد من العلامة",
  "Brand does not map to an existing dashboard brand": "العلامة مش موجودة بالداشبورد",
  "Brand maps to an existing dashboard brand": "العلامة موجودة بالداشبورد",
  "Category mapping could not be verified": "ما قدرنا نتأكد من التصنيف",
  "Category does not map to an existing dashboard category": "التصنيف مش موجود بالداشبورد",
  "Category maps to an existing dashboard category": "التصنيف موجود بالداشبورد",
  "Barcode uniqueness could not be verified": "ما قدرنا نتأكد إذا الباركود مستعمل",
  "Barcode is already assigned to another product or variant":
    "الباركود مستعمل لمنتج أو نسخة تانية",
  "Barcode is not used by another product or variant": "الباركود مش مستعمل لمنتج تاني",
  "Supabase validation was temporarily unavailable": "التحقق من بيانات المتجر مش متاح هلق",
  "No meaningful change from the current value": "ما في فرق عن القيمة الحالية",
  "Slug format is invalid": "صيغة الرابط غلط",
  "Barcode / GTIN checksum or length is invalid": "رقم الباركود غلط أو ناقص",
  "Barcode / GTIN checksum is valid": "رقم الباركود صحيح",
  "Icon is not in the allowed set": "الأيقونة مش من المسموح",
  "Exact entity or product variant was not verified": "ما تأكدنا من الموديل أو النسخة بالزبط",
  "Entity match is not exact": "المطابقة مش كاملة",
  "Exact entity match reported": "المطابقة كاملة",
  "Slug does not closely match the entity name": "الرابط بعيد عن الاسم",
  "Slug is aligned with the entity name": "الرابط بيشبه الاسم",
  "Conflicting AI values were returned for this field": "المساعد رجّع قيم متضاربة لهالخانة",
  "Extracted from supplied information; confirm the exact model and value before saving":
    "مأخوذ من المعلومات اللي عطيتها. تأكد من الموديل والقيمة قبل الحفظ",
  "Specification requires direct grounded evidence for the exact product":
    "هالمواصفة بدها مصدر واضح لنفس الموديل",
  "User-provided information is not independently verified":
    "المعلومات منك وما تأكدنا منها من مصدر تاني",
  "Verified claim had no matching grounded source": "ما لقينا مصدر يأكد هالمعلومة",
  "A different model was rejected. Enter official source information to verify this exact product.":
    "رفضنا موديل مختلف. أضف معلومات من مصدر رسمي لنفس المنتج.",
  "Exact model existence cannot be checked without web research.":
    "ما فينا نتأكد من الموديل بلا بحث بالإنترنت.",
  "AI reported an exact match without a canonical entity name.":
    "المساعد قال إن المطابقة كاملة بس ما عطى الاسم الرسمي.",
  "The AI proposed a different model identifier. The original requested model was preserved.":
    "المساعد اقترح رقم موديل مختلف، فتركنا الموديل اللي طلبته.",
  "Copied exactly from the product name entered by the editor; it is not independently web-verified.":
    "منقول متل ما كتبت اسم المنتج، وما تأكدنا منه من الإنترنت.",
  "Live verification is unavailable. This does not mean the requested model is nonexistent.":
    "التحقق من الإنترنت مش متاح. هيدا ما بيعني إن الموديل مش موجود.",
  "Live web verification is unavailable. Suggestions require manual review.":
    "التحقق من الإنترنت مش متاح. راجع الاقتراحات بنفسك.",
  "No empty fields to complete. Choose improve existing fields to review changes.":
    "ما في خانات فاضية. اختار «حسّن الخانات الموجودة كمان» لتشوف اقتراحات.",
  "Unable to preview optimization.": "ما قدرنا نعاين ضغط الصورة.",
  "Could not load this image for editing.": "ما قدرنا نفتح الصورة للتعديل.",
  "Could not open this image.": "ما قدرنا نفتح هالصورة.",
  "Image canvas is unavailable.": "المتصفح ما قدر يجهّز الصورة.",
  "Could not create the edited image.": "ما قدرنا نجهّز الصورة المعدّلة.",
};

/**
 * The data layer reports "<Doing> <something> failed: <reason>". These two lists
 * turn the ones without a sentence of their own above into Arabic; a thing that
 * is not listed is left out instead of showing in English.
 */
const FAILED_ACTIONS: Record<string, string> = {
  Activating: "تفعيل",
  Adding: "إضافة",
  Adjusting: "تعديل",
  Approving: "الموافقة على",
  Assigning: "ربط",
  Cancelling: "إلغاء",
  Changing: "تغيير",
  Checking: "فحص",
  Clearing: "إزالة",
  Closing: "إغلاق",
  Counting: "عدّ",
  Creating: "إنشاء",
  Deleting: "حذف",
  Duplicating: "نسخ",
  Importing: "استيراد",
  Issuing: "إصدار",
  Linking: "ربط",
  Loading: "تحميل",
  Moving: "نقل",
  Registering: "تسجيل",
  Rejecting: "رفض",
  Reloading: "تحميل",
  Removing: "إزالة",
  Reopening: "إعادة فتح",
  Reordering: "ترتيب",
  Replacing: "تبديل",
  Saving: "حفظ",
  Searching: "البحث عن",
  Setting: "حفظ",
  Submitting: "إرسال",
  Updating: "تعديل",
  Uploading: "رفع",
  Voiding: "إلغاء",
};
const FAILED_THINGS: Record<string, string> = {
  "SEO page": "صفحة الـ SEO",
  "ad card": "بطاقة الإعلان",
  "alternative text": "النص البديل",
  brand: "العلامة التجارية",
  brands: "العلامات التجارية",
  "brand images": "صور العلامة",
  "brand order": "ترتيب العلامات",
  "brand visibility": "ظهور العلامة",
  categories: "التصنيفات",
  category: "التصنيف",
  "category image": "صورة التصنيف",
  "category order": "ترتيب التصنيفات",
  collection: "المجموعة",
  collections: "المجموعات",
  "collection products": "منتجات المجموعة",
  "device assignment": "ربط الجهاز",
  "device assignments": "أجهزة الطلب",
  "hero image": "صورة البنر",
  "hero slide": "البنر",
  "hero slides": "البنرات",
  "homepage section": "قسم الرئيسية",
  "homepage sections": "أقسام الرئيسية",
  inventory: "المخزون",
  "inventory page": "المخزون",
  "inventory summary": "ملخّص المخزون",
  "inventory movement history": "حركة المخزون",
  location: "الموقع",
  media: "الوسائط",
  "media library": "مكتبة الوسائط",
  navigation: "القوائم",
  "navigation item": "عنصر القائمة",
  order: "الطلب",
  orders: "الطلبات",
  "order delivery": "توصيل الطلب",
  "order payment status": "حالة دفع الطلب",
  "order stats": "أرقام الطلبات",
  "order status": "حالة الطلب",
  "procurement attachment": "المرفق",
  "procurement attachments": "المرفقات",
  product: "المنتج",
  products: "المنتجات",
  "products to brand": "المنتجات بالعلامة",
  "products to category": "المنتجات بالتصنيف",
  "product categories": "التصنيفات",
  "product collections": "مجموعات المنتج",
  "product image": "صورة المنتج",
  "product images": "صور المنتج",
  "product status": "حالة المنتج",
  "product variants": "نسخ المنتج",
  "purchase order": "أمر الشراء",
  "purchase order draft": "مسودة أمر الشراء",
  "purchase orders": "أوامر الشراء",
  receiving: "الاستلام",
  "receiving draft": "مسودة الاستلام",
  "receiving record": "سجل الاستلام",
  receivings: "سجلات الاستلام",
  sales: "المبيعات",
  "section banner": "بنر القسم",
  "section banners": "بنرات الأقسام",
  "serial / IMEI data": "أرقام IMEI",
  "store logo": "شعار المتجر",
  "store settings": "إعدادات المتجر",
  supplier: "المورد",
  suppliers: "الموردين",
  variant: "النسخة",
  variants: "النسخ",
  "variant image": "صورة النسخة",
  warranty: "الكفالة",
};

/** Arabic for "<Doing> <something> failed: <reason>", or null for any other text. */
export function failureInArabic(message: string): string | null {
  const match = /^([A-Z][a-z]+) (?:the |all )?(.+?) failed(?:: ([\s\S]+))?\.?$/.exec(message);
  const action = match && FAILED_ACTIONS[match[1]];
  if (!match || !action) return null;
  const thing = FAILED_THINGS[match[2]];
  const reason = match[3] ? `: \u2068${match[3]}\u2069` : ".";
  return `تعذّر ${thing || !/^(الموافقة على|البحث عن)$/.test(action) ? action : "إكمال العملية"}${thing ? ` ${thing}` : ""}${reason}`;
}

const NO_RESULT = "لم يصل تأكيد من الخادم. حدّث الصفحة وتأكد قبل إعادة المحاولة.";

/** Messages that carry a number or a name: "$1" is what the English text had there. */
export const messagePatternsAr: readonly (readonly [RegExp, string])[] = [
  [
    /^Converted to WebP before upload \(max (\d+)px edge\)\.$/,
    "تحوّلت إلى WebP قبل الرفع (أقصى ضلع $1 بكسل).",
  ],
  [
    /^"(.+)" will be permanently removed\. The server will reject deletion when protected inventory or order history requires the variant to be preserved\.$/,
    "النسخة ⁨$1⁩ بتنحذف نهائياً. إذا إلها مخزون أو طلبات بينرفض الحذف وبتضل متل ما هي.",
  ],
  [/^CSV is too large\.$/, "ملف CSV كبير كتير."],
  [
    /^CSV must contain a header and at least one brand\.$/,
    "ملف CSV لازم يكون فيه سطر عناوين وعلامة وحدة على الأقل.",
  ],
  [/^CSV requires Name and Slug columns\.$/, "ملف CSV بدّو عمود Name وعمود Slug."],
  [/^Duplicate CSV column names\.$/, "في أعمدة مكررة بملف CSV."],
  [/^Import up to 100 brands at a time\.$/, "فيك تستورد 100 علامة بالمرة."],
  [
    /^(?:Unclosed quoted CSV field|Unexpected quote in CSV field|Invalid characters after a quoted CSV field)\.$/,
    "في علامات اقتباس غلط بملف CSV.",
  ],
  [/^Row (\d+): incorrect number of columns\.$/, "السطر $1: عدد الأعمدة غلط."],
  [/^Row (\d+): invalid name or slug\.$/, "السطر $1: الاسم أو الرابط غلط."],
  [/^Row (\d+): metadata is too long\.$/, "السطر $1: الوصف أو نص البحث أطول من المسموح."],
  [/^Row (\d+): duplicate brand name or slug\.$/, "السطر $1: اسم أو رابط مكرر."],
  [/^Creating customer failed: (.+)$/, "تعذّر إنشاء العميل: ⁨$1⁩"],
  [/^Updating customer failed: (.+)$/, "تعذّر حفظ العميل: ⁨$1⁩"],
  [/^Loading customers? failed: (.+)$/, "تعذّر تحميل العملاء: ⁨$1⁩"],
  [/^Loading customer orders failed: (.+)$/, "تعذّر تحميل طلبات العميل: ⁨$1⁩"],
  [/^Counting customers failed: (.+)$/, "تعذّر تحميل العملاء: ⁨$1⁩"],
  [/^Loading customer lifetime value failed: (.+)$/, "تعذّر تحميل العملاء: ⁨$1⁩"],
  [/^Order #(\S+) copied\.$/, "تم نسخ رقم الطلب ‎#$1."],
  [/^PO (.+) approved\.$/, "تمت الموافقة على أمر الشراء ⁨$1⁩."],
  [/^PO (.+) cancelled\.$/, "تم إلغاء أمر الشراء ⁨$1⁩."],
  [/^PO (.+) closed\.$/, "تم إغلاق أمر الشراء ⁨$1⁩."],
  [/^PO (.+) issued and ready for receiving\.$/, "تم إصدار أمر الشراء ⁨$1⁩ وهو جاهز للاستلام."],
  [/^PO (.+) rejected\.$/, "تم رفض أمر الشراء ⁨$1⁩."],
  [/^PO (.+) reopened as draft\.$/, "أُعيد فتح أمر الشراء ⁨$1⁩ كمسودة."],
  [/^PO (.+) submitted for approval\.$/, "تم إرسال أمر الشراء ⁨$1⁩ للموافقة."],
  [
    /^Submit PO (.+) for approval\? Draft lines will be locked until review\.$/,
    "إرسال أمر الشراء ⁨$1⁩ للموافقة؟ ستُقفل أصناف المسودة حتى المراجعة.",
  ],
  [
    /^Submit PO (.+)\? Draft lines will become locked for receiving\.$/,
    "إرسال أمر الشراء ⁨$1⁩؟ ستُقفل أصناف المسودة للاستلام.",
  ],
  [/^Delete draft (.+)\? This cannot be undone\.$/, "حذف المسودة ⁨$1⁩؟ لا يمكن التراجع عن الحذف."],
  [
    /^Approve receipt #(\S+) for PO (.+)\? This will add (\d+) usable unit\(s\) to stock and record purchase movements\.$/,
    "اعتماد الإيصال ‎#$1 لأمر الشراء ⁨$2⁩؟ سيُضاف $3 وحدة صالحة للمخزون وتُسجّل حركة الشراء.",
  ],
  [
    /^Approve receiving #(\S+)\? Latest draft fields and serials will be saved first, then stock will update\.$/,
    "اعتماد الاستلام ‎#$1؟ تُحفظ آخر الحقول والأرقام التسلسلية أولاً، ثم يتحدّث المخزون.",
  ],
  [
    /^Receiving approved: \+(\d+) stock unit\(s\), (\d+) damaged recorded\.$/,
    "تم اعتماد الاستلام: +$1 وحدة للمخزون، و$2 تالفة مسجّلة.",
  ],
  [/^(.+) stock updated to (\d+)\.$/, "صار مخزون ⁨$1⁩: $2."],
  [/^Delete "(.+)" from managed navigation\?$/, "حذف «$1» من قائمة التنقل؟"],
  [/^Delete SEO configuration for "(.+)"\?$/, "حذف إعدادات SEO لصفحة «$1»؟"],
  [
    /^Remove (.+)\? You will no longer be able to use it to sign in\.$/,
    "إزالة ⁨$1⁩؟ لن تقدر تستعمله لتسجيل الدخول بعد ذلك.",
  ],
  [/^Store email is not a valid email address\.$/, "بريد المتجر مش صحيح."],
  [/^Support email is not a valid email address\.$/, "بريد الدعم مش صحيح."],
  [/^(.+) URL must be a valid URL\.$/, "رابط ⁨$1⁩ مش صحيح."],
  [/^(.+) URL must use http:\/\/ or https:\/\/\.$/, "رابط ⁨$1⁩ لازم يبدأ بـ ⁨https://⁩."],
  [/^Passkey added(?:: (.+?))?\.?$/, "تمت إضافة مفتاح المرور. ⁨$1⁩"],
  [/^Category created\. Image converted to WebP: (.+)\.$/, "تم إنشاء التصنيف. حجم الصورة: ⁨$1⁩."],
  [/^Category saved\. Image converted to WebP: (.+)\.$/, "تم حفظ التصنيف. حجم الصورة: ⁨$1⁩."],
  [/^Brand saved\. WebP optimized: (.+)\.$/, "تم حفظ العلامة التجارية. حجم الصور: ⁨$1⁩."],
  [/^Image is in use: (.+)$/, "الصورة مستعملة في: ⁨$1⁩"],
  [
    /^This image is in use: (.+)\. Replace it in that content before deleting it\.$/,
    "الصورة مستعملة في: ⁨$1⁩. بدّلها هناك قبل حذفها.",
  ],
  [
    /^AI suggested brand "(.+)"\. Create or select that brand before saving\.$/,
    "اقترح المساعد العلامة «$1». أنشئها أو اخترها قبل الحفظ.",
  ],
  [
    /^AI suggested category "(.+)"\. Create or select that category before saving\.$/,
    "اقترح المساعد التصنيف «$1». أنشئه أو اختره قبل الحفظ.",
  ],
  [
    /^Use the existing "(.+)" category instead of creating a duplicate family\.$/,
    "استعمل التصنيف الموجود «$1» بدل إنشاء تصنيف مكرر.",
  ],
  [
    /^Found (\d+) image references? across the dashboard\.$/,
    "تم العثور على $1 صورة في لوحة التحكم.",
  ],
  [
    /^Found (\d+) safe old originals? · (.+) reclaimable\.$/,
    "$1 صورة أصلية قديمة جاهزة للحذف · ⁨$2⁩.",
  ],
  [
    /^Deleted (\d+) safe old originals? · reclaimed (.+)\.$/,
    "حُذفت $1 صورة أصلية قديمة · تم توفير ⁨$2⁩.",
  ],
  [
    /^Generated (\d+) product card thumbnails? · about (.+) lighter for card requests\.$/,
    "تم إنشاء $1 صورة مصغّرة · أخف بحوالي ⁨$2⁩.",
  ],
  [/^(\d+) old image references? optimized\.$/, "تم تحسين $1 صورة قديمة."],
  [/^(\d+) images? needs? manual review\.$/, "$1 صورة تحتاج مراجعة يدوية."],
  [
    /^(\d+) files? could not be deleted and (?:was|were) left untouched\.$/,
    "تعذّر حذف $1 ملف وبقيت كما هي.",
  ],
  [
    /^(\d+) thumbnails? could not be generated and the original images remain untouched\.$/,
    "تعذّر إنشاء $1 صورة مصغّرة، والصور الأصلية لم تتغيّر.",
  ],
  [
    /^Convert (\d+) analyzed image references? to WebP and update their database references\? Existing source files are kept for safety\.$/,
    "تحويل $1 صورة إلى WebP وتحديث روابطها؟ تبقى الملفات الأصلية محفوظة.",
  ],
  [
    /^Permanently delete (\d+) unreferenced old originals? and reclaim about (.+)\? References will be checked again immediately before deletion\. This cannot be undone\.$/,
    "حذف $1 صورة أصلية قديمة غير مستعملة نهائياً وتوفير حوالي ⁨$2⁩؟ يُعاد فحص الاستعمال قبل الحذف مباشرة، ولا يمكن التراجع.",
  ],
  [
    /^(.+) added as an unsaved draft\. Save changes to persist it\.$/,
    "أُضيف «$1» كمسودة غير محفوظة. احفظ التعديلات لتثبيته.",
  ],
  [
    /^(.+): quantities must be non-negative whole numbers\.$/,
    "⁨$1⁩: الكميات لازم تكون أرقاماً صحيحة غير سالبة.",
  ],
  [/^(.+): (?:unit )?cost must be zero or greater\.$/, "⁨$1⁩: التكلفة لازم تكون صفراً أو أكثر."],
  [
    /^(.+): received quantity must be a non-negative whole number\.$/,
    "⁨$1⁩: الكمية المستلمة لازم تكون رقماً صحيحاً غير سالب.",
  ],
  [
    /^(.+): damaged quantity must be a non-negative whole number\.$/,
    "⁨$1⁩: الكمية التالفة لازم تكون رقماً صحيحاً غير سالب.",
  ],
  [
    /^(.+): excess delivery requires confirmation and a reason\.$/,
    "⁨$1⁩: الكمية الزائدة تحتاج تأكيداً وسبباً.",
  ],
  [/^(.+) must be zero or greater\.$/, "⁨$1⁩ لازم يكون صفراً أو أكثر."],
  [/^Product assigned to (.+)\.$/, "تم ربط المنتج بـ ⁨$1⁩."],
  [/^(\d+) products assigned to (.+)\.$/, "تم ربط $1 منتج بـ ⁨$2⁩."],
  [/^(.+) moved to (?:Unbranded|Uncategorized)\.$/, "تم فصل ⁨$1⁩."],
  [/^(.+) moved to (.+)\.$/, "تم نقل ⁨$1⁩ إلى ⁨$2⁩."],
  [/^Exceeds the (\d+)-character field limit$/, "أطول من المسموح ($1 حرف)"],
  [/^(\d+) grounded sources? bound to this suggestion$/, "عدد المصادر اللي بتأكد هالاقتراح: $1"],
  [
    /^Server verification downgraded the match because variant token "(.+)" is missing from the canonical entity\.$/,
    "خفّضنا المطابقة لأن «$1» مش موجودة بالاسم الرسمي.",
  ],
  [/^Server verification downgraded the entity match: (.+)$/, "خفّضنا المطابقة بعد التحقق: ⁨$1⁩"],
  [/ returned no (?:record|row|id|result|valid result)\.$/, NO_RESULT],
  [/^Product save completed without a valid result\.$/, NO_RESULT],
  [/^Open Graph image must be a valid URL\.$/, "رابط صورة المشاركة غلط."],
  [/^Canonical URL must be a valid URL\.$/, "الرابط الأساسي غلط."],
  [
    /^Open Graph image must use http:\/\/ or https:\/\/\.$/,
    "رابط صورة المشاركة لازم يبلّش بـ https://",
  ],
  [/^Canonical URL must use http:\/\/ or https:\/\/\.$/, "الرابط الأساسي لازم يبلّش بـ https://"],
  [/^(?:Source download|Download) failed \((?:HTTP )?(\d+)\)\.$/, "تعذّر تنزيل الصورة (⁨$1⁩)."],
  [/^Downloading (.+) failed \((\d+)\)\.$/, "تعذّر تنزيل ⁨$1⁩ (⁨$2⁩)."],
  [/^Listing storage folder .+ failed: (.+)$/, "تعذّر فحص ملفات التخزين: ⁨$1⁩"],
  [/^Unable to create a backup for (.+)\.$/, "ما قدرنا ناخد نسخة احتياطية عن ⁨$1⁩."],
  [/^Unsupported (?:legacy|source) format: (.+)\.$/, "صيغة الصورة غير مدعومة: ⁨$1⁩"],
  [
    /^(Sign out|Signing out other sessions|Signing out all sessions) failed(?:: .+)?$/,
    "تعذّر تسجيل الخروج. جرّب مرة تانية.",
  ],
  [/^Starting MFA enrollment failed(?:: .+)?$/, "تعذّر إعداد تطبيق المصادقة. جرّب مرة تانية."],
  [/^Password reset request failed(?:: .+)?$/, "تعذّر إرسال رابط كلمة السر. جرّب مرة تانية."],
  [
    /^Password recovery (?:link|session) failed(?:: .+)?$/,
    "رابط كلمة السر ما اشتغل. اطلب رابط جديد.",
  ],
  [/^CSV validation failed(?:: (.+))?$/, "تعذّر فحص ملف CSV. ⁨$1⁩"],
  [/^Import failed(?:: (.+))?$/, "تعذّر الاستيراد. ⁨$1⁩"],
  [/^HIBP password screening failed with status \d+\.$/, "فحص كلمة السر مش متاح هلق."],
  [
    /^Section ID "(.*)" must use only lowercase letters, numbers, hyphens or underscores\.$/,
    "معرّف القسم «$1» بيقبل أحرف إنجليزية صغيرة وأرقام و - و _ بس.",
  ],
  [/^Homepage section "(.+)" has an invalid internal ID\.$/, "القسم ⁨$1⁩ معرّفه الداخلي غلط."],
  [/^Duplicate homepage Section ID: (.+)$/, "في قسمين بنفس المعرّف: ⁨$1⁩"],
  [/^(.+) must be a valid URL\.$/, "⁨$1⁩: الرابط غلط."],
  [/^(.+) must use http:\/\/ or https:\/\/\.$/, "⁨$1⁩: الرابط لازم يبلّش بـ https://"],
  [/^(.+) is not a valid email address\.$/, "⁨$1⁩: البريد الإلكتروني غلط."],
  [
    /^(.+) must be a non-negative whole number within the stock limit\.$/,
    "⁨$1⁩: لازم رقم صحيح، صفر أو أكتر.",
  ],
  [/^(.+): receiving draft data is missing\.$/, "⁨$1⁩: معلومات الاستلام ناقصة."],
  [/^Row (\d+): column limit exceeded\.$/, "السطر $1: أعمدة أكتر من المسموح."],
  [/^Row (\d+): invalid control character\.$/, "السطر $1: في رمز غير مقبول."],
  [/^Row (\d+): (?:invalid|unterminated) quoted field\.$/, "السطر $1: علامات التنصيص مش مزبوطة."],
  [/^Import up to (\d+) data rows\.$/, "فيك تستورد لحد $1 سطر."],
  [/^(.+) must be a JSON object\.$/, "⁨$1⁩: لازم يكون كائن JSON."],
  [/^Invalid (.+) entries\.$/, "⁨$1⁩: في قيم غلط."],
  [
    /^(.+) must be an amount with up to two decimal places\.$/,
    "⁨$1⁩: لازم مبلغ بخانتين بعد الفاصلة بالأكتر.",
  ],
  [/^Found (\d+) image references? across the dashboard\.$/, "لقينا $1 صورة بالداشبورد."],
  [/^Found (\d+) safe old originals? · (.+) reclaimable\.$/, "فيك تحذف $1 نسخة قديمة وتوفّر ⁨$2⁩."],
  [/^Deleted (\d+) safe old originals? · reclaimed (.+)\.$/, "انحذفت $1 نسخة قديمة وتوفّر ⁨$2⁩."],
  [
    /^(\d+) files? could not be deleted and were left untouched\.$/,
    "$1 ملف ما انحذف وبقي متل ما هو.",
  ],
  [
    /^Generated (\d+) product card thumbnails? · about (.+) lighter for card requests\.$/,
    "انعملت $1 صورة مصغّرة، أخف بحوالي ⁨$2⁩.",
  ],
  [
    /^(\d+) thumbnails? could not be generated and the original images remain untouched\.$/,
    "$1 صورة مصغّرة ما انعملت، والصور الأصلية متل ما هي.",
  ],
  [/^(\d+) old image references? optimized\.$/, "انضغطت $1 صورة قديمة."],
  [/^(\d+) images? need manual review\.$/, "$1 صورة بدها مراجعة منك."],
];
