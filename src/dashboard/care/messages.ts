// Readable text for the stable care_* codes the database raises.

type Message = readonly [en: string, ar: string];

const MESSAGES: Record<string, Message> = {
  care_append_only: ["History cannot be changed.", "لا يمكن تعديل السجل."],
  care_attachment_immutable: [
    "This file record cannot be changed that way.",
    "لا يمكن تعديل سجل هذا الملف بهذه الطريقة.",
  ],
  care_attachment_invalid: [
    "Check the file: one of its details is not valid.",
    "تحقق من الملف: إحدى تفاصيله غير صالحة.",
  ],
  care_attachment_limit: [
    "Too many files for now. Finish the uploads in progress or try again later.",
    "عدد الملفات كبير حاليًا. أكمل الرفع الجاري أو حاول لاحقًا.",
  ],
  care_attachment_link_failed: [
    "The file could not be opened. Try again.",
    "تعذّر فتح الملف. حاول مرة أخرى.",
  ],
  care_attachment_not_found: [
    "This file is no longer available on this repair.",
    "هذا الملف لم يعد متاحًا في طلب الصيانة.",
  ],
  care_attachment_not_uploaded: [
    "The file has not finished uploading. Try attaching it again.",
    "لم يكتمل رفع الملف. حاول إرفاقه مجددًا.",
  ],
  care_attachment_not_scanned: [
    "This file can be shared once a virus scan marks it clean.",
    "يمكن مشاركة هذا الملف بعد أن يُظهر فحص الفيروسات أنه سليم.",
  ],
  care_attachment_not_verified: [
    "The file has not been checked yet. Try attaching it again.",
    "لم يتم فحص الملف بعد. حاول إرفاقه مجددًا.",
  ],
  care_attachment_rejected: [
    "The file was refused because its contents don't match its type. Nothing was kept.",
    "تم رفض الملف لأن محتواه لا يطابق نوعه. لم يُحفظ شيء.",
  ],
  care_attachment_check_failed: [
    "The file could not be checked. Try attaching it again.",
    "تعذّر فحص الملف. حاول إرفاقه مجددًا.",
  ],
  care_attachment_status_invalid: [
    "Files can be added once the device is received, and not after cancellation.",
    "يمكن إضافة الملفات بعد استلام الجهاز، ولا يمكن ذلك بعد الإلغاء.",
  ],
  care_attachment_upload_failed: [
    "The upload did not complete. Check the connection and try again.",
    "لم يكتمل الرفع. تحقق من الاتصال وحاول مجددًا.",
  ],
  care_attribute_invalid: [
    "A device detail has the wrong format.",
    "إحدى تفاصيل الجهاز بصيغة غير صحيحة.",
  ],
  care_attribute_out_of_range: [
    "A device detail is outside the allowed range.",
    "إحدى تفاصيل الجهاز خارج النطاق المسموح.",
  ],
  care_attribute_required: ["Fill in the required device details.", "أكمل تفاصيل الجهاز المطلوبة."],
  care_attribute_too_long: ["A device detail is too long.", "إحدى تفاصيل الجهاز طويلة جدًا."],
  care_attribute_unknown: [
    "A device detail is not defined for this device.",
    "إحدى تفاصيل الجهاز غير معرّفة لهذا الجهاز.",
  ],
  care_attributes_must_be_object: [
    "Device details have the wrong format.",
    "تفاصيل الجهاز بصيغة غير صحيحة.",
  ],
  care_attributes_too_large: ["Device details are too long.", "تفاصيل الجهاز طويلة جدًا."],
  care_authentication_required: ["Sign in again to continue.", "سجّل الدخول مجددًا للمتابعة."],
  care_catalog_entry_not_found: [
    "This catalog entry no longer exists.",
    "هذا العنصر لم يعد موجودًا في الكتالوج.",
  ],
  care_catalog_kind_unknown: ["Unknown catalog section.", "قسم كتالوج غير معروف."],
  care_catalog_value_invalid: [
    "Check the highlighted catalog values.",
    "تحقق من قيم الكتالوج المحددة.",
  ],
  care_category_cycle: [
    "A category cannot be placed inside itself.",
    "لا يمكن وضع الفئة داخل نفسها.",
  ],
  care_contact_channel_invalid: ["Choose a valid contact channel.", "اختر وسيلة تواصل صحيحة."],
  care_contact_email_invalid: ["Enter a valid email address.", "أدخل بريدًا إلكترونيًا صحيحًا."],
  care_contact_invalid: [
    "Customer contact details are missing.",
    "بيانات التواصل مع العميل ناقصة.",
  ],
  care_contact_name_invalid: ["The customer name is too long.", "اسم العميل طويل جدًا."],
  care_contact_name_required: ["Enter the customer's name.", "أدخل اسم العميل."],
  care_contact_phone_invalid: ["Enter a valid phone number.", "أدخل رقم هاتف صحيحًا."],
  care_contact_phone_required: ["A phone number is required.", "رقم الهاتف مطلوب."],
  care_contact_required: [
    "Add a phone, an email or a store customer so the customer can be reached.",
    "أضف هاتفًا أو بريدًا إلكترونيًا أو عميلًا من المتجر للتواصل مع العميل.",
  ],
  care_customer_note_invalid: ["The customer note is too long.", "ملاحظة العميل طويلة جدًا."],
  care_device_brand_invalid: ["Choose an active brand.", "اختر علامة تجارية فعّالة."],
  care_device_category_invalid: ["Choose an active device category.", "اختر فئة جهاز فعّالة."],
  care_device_description_invalid: ["The device description is too long.", "وصف الجهاز طويل جدًا."],
  care_device_imei_invalid: [
    "IMEI must be 14 to 16 digits.",
    "يجب أن يتكون رقم IMEI من 14 إلى 16 رقمًا.",
  ],
  care_device_imei_not_applicable: [
    "This device type has no IMEI.",
    "نوع الجهاز هذا لا يملك رقم IMEI.",
  ],
  care_device_imei_required: ["This device type needs an IMEI.", "نوع الجهاز هذا يتطلب رقم IMEI."],
  care_device_model_brand_mismatch: [
    "The model does not belong to this brand.",
    "الطراز لا يتبع هذه العلامة التجارية.",
  ],
  care_device_model_invalid: ["Choose an active model.", "اختر طرازًا فعّالًا."],
  care_device_model_type_mismatch: [
    "The model does not match this device type.",
    "الطراز لا يطابق نوع الجهاز.",
  ],
  care_device_name_invalid: ["The device name is too long.", "اسم الجهاز طويل جدًا."],
  care_device_name_required: [
    "Choose a type or model, or enter a device name.",
    "اختر نوعًا أو طرازًا، أو أدخل اسم الجهاز.",
  ],
  care_device_not_allowed: [
    "An existing device cannot be used here.",
    "لا يمكن استخدام جهاز مسجّل هنا.",
  ],
  care_device_not_found: ["Device not found.", "الجهاز غير موجود."],
  care_device_purchase_date_invalid: ["Enter a valid purchase date.", "أدخل تاريخ شراء صحيحًا."],
  care_device_purchase_flag_invalid: ["Invalid purchase information.", "معلومات الشراء غير صحيحة."],
  care_device_required: ["Add the device details.", "أضف تفاصيل الجهاز."],
  care_device_serial_invalid: ["The serial number is too long.", "الرقم التسلسلي طويل جدًا."],
  care_device_serial_not_applicable: [
    "This device type has no serial number.",
    "نوع الجهاز هذا لا يملك رقمًا تسلسليًا.",
  ],
  care_device_serial_required: [
    "This device type needs a serial number.",
    "نوع الجهاز هذا يتطلب رقمًا تسلسليًا.",
  ],
  care_device_type_category_mismatch: [
    "The type does not belong to this category.",
    "النوع لا يتبع هذه الفئة.",
  ],
  care_diagnostic_invalid: [
    "Check the diagnosis: one of its fields is not valid.",
    "تحقق من التشخيص: أحد الحقول غير صالح.",
  ],
  care_diagnostic_locked: [
    "This diagnosis was submitted and cannot be changed. Add a new one instead.",
    "تم إرسال هذا التشخيص ولا يمكن تعديله. أضف تشخيصًا جديدًا بدلًا منه.",
  ],
  care_diagnostic_not_found: [
    "This diagnosis no longer exists on this repair.",
    "هذا التشخيص لم يعد موجودًا في طلب الصيانة.",
  ],
  care_diagnostic_status_invalid: [
    "Diagnoses can only be recorded while the device is being worked on.",
    "لا يمكن تسجيل التشخيص إلا أثناء العمل على الجهاز.",
  ],
  care_device_type_invalid: ["Choose an active device type.", "اختر نوع جهاز فعّالًا."],
  care_disabled: ["Care is switched off.", "خدمة الصيانة متوقفة."],
  // Given by the data layer to plain constraint errors on catalog writes.
  care_duplicate: ["This value is already used.", "هذه القيمة مستخدمة مسبقًا."],
  care_field_identity_immutable: [
    "A field's key, scope and type cannot change after creation.",
    "لا يمكن تغيير مفتاح الحقل أو نطاقه أو نوعه بعد إنشائه.",
  ],
  care_field_not_allowed: ["This field cannot be set here.", "لا يمكن تعيين هذا الحقل هنا."],
  care_filter_invalid: ["A filter has an invalid value.", "أحد عوامل التصفية بقيمة غير صحيحة."],
  care_filters_must_be_object: ["Invalid filters.", "عوامل تصفية غير صحيحة."],
  care_idempotency_conflict: [
    "This request was already sent with different details.",
    "تم إرسال هذا الطلب سابقًا بتفاصيل مختلفة.",
  ],
  care_idempotency_key_required: ["Try submitting again.", "حاول الإرسال مجددًا."],
  care_intake_accessories_invalid: [
    "Up to 50 accessories, each 1 to 120 characters.",
    "حتى 50 ملحقًا، كل منها من 1 إلى 120 حرفًا.",
  ],
  care_intake_condition_invalid: ["The condition notes are too long.", "ملاحظات الحالة طويلة جدًا."],
  care_invalid_value: ["Check the values and try again.", "تحقق من القيم وحاول مجددًا."],
  care_intake_invalid: [
    "Intake details have the wrong format.",
    "تفاصيل الاستلام بصيغة غير صحيحة.",
  ],
  care_note_required: ["Write a note first.", "اكتب الملاحظة أولًا."],
  care_payload_must_be_object: ["The form could not be read.", "تعذّرت قراءة النموذج."],
  care_payload_too_large: ["The form is too large.", "النموذج كبير جدًا."],
  care_permission_denied: [
    "You do not have permission for this action.",
    "ليست لديك صلاحية لهذا الإجراء.",
  ],
  care_priority_invalid: ["Choose a valid priority.", "اختر أولوية صحيحة."],
  care_problem_category_invalid: ["The problem category is too long.", "فئة المشكلة طويلة جدًا."],
  care_problem_description_invalid: [
    "The problem description is too long.",
    "وصف المشكلة طويل جدًا.",
  ],
  care_problem_description_required: ["Describe the problem.", "صف المشكلة."],
  care_problem_invalid: [
    "Problem details have the wrong format.",
    "تفاصيل المشكلة بصيغة غير صحيحة.",
  ],
  care_problem_started_on_invalid: [
    "The start date cannot be in the future.",
    "لا يمكن أن يكون تاريخ البدء في المستقبل.",
  ],
  care_problem_symptoms_invalid: ["The symptoms are too long.", "الأعراض طويلة جدًا."],
  care_quality_check_invalid: [
    "Check the quality check: one of its fields is not valid.",
    "تحقق من فحص الجودة: أحد الحقول غير صالح.",
  ],
  care_quality_check_required: [
    "Record a passed quality check before marking the device ready for pickup.",
    "سجّل فحص جودة ناجحًا قبل تحديد الجهاز جاهزًا للاستلام.",
  ],
  care_quality_check_self_review: [
    "Someone other than the repairing technician must check this repair.",
    "يجب أن يفحص هذا الإصلاح شخص غير الفني الذي أصلحه.",
  ],
  care_quality_check_status_invalid: [
    "Quality checks are recorded only during the quality check stage.",
    "يُسجَّل فحص الجودة فقط خلال مرحلة فحص الجودة.",
  ],
  care_reassignment_reason_required: [
    "Give a reason for the reassignment.",
    "اذكر سبب إعادة الإسناد.",
  ],
  care_repair_closed: ["This repair is closed.", "طلب الصيانة هذا مغلق."],
  care_repair_not_found: ["Repair not found.", "طلب الصيانة غير موجود."],
  care_search_too_long: ["The search text is too long.", "نص البحث طويل جدًا."],
  care_service_mode_unavailable: [
    "This service option is not available.",
    "خيار الخدمة هذا غير متاح.",
  ],
  care_setting_invalid: ["A setting has an invalid value.", "أحد الإعدادات بقيمة غير صحيحة."],
  care_setting_unknown: ["Unknown setting.", "إعداد غير معروف."],
  care_settings_must_be_object: ["Settings could not be read.", "تعذّرت قراءة الإعدادات."],
  care_sort_invalid: ["Invalid sort order.", "ترتيب غير صحيح."],
  care_store_customer_not_found: ["The store customer was not found.", "عميل المتجر غير موجود."],
  care_technician_already_assigned: [
    "This technician is already assigned.",
    "هذا الفني مُسند بالفعل.",
  ],
  care_technician_invalid: ["Choose an active technician.", "اختر فنيًا فعّالًا."],
  care_terms_required: ["The terms must be accepted.", "يجب قبول الشروط."],
  care_text_too_long: ["The text is too long.", "النص طويل جدًا."],
  care_transition_invalid: [
    "This status change is not allowed now.",
    "تغيير الحالة هذا غير مسموح الآن.",
  ],
  care_transition_not_permitted: [
    "You cannot make this status change.",
    "لا يمكنك إجراء تغيير الحالة هذا.",
  ],
  care_transition_reason_required: ["Give a reason for this change.", "اذكر سبب هذا التغيير."],
  care_user_not_found: ["User not found.", "المستخدم غير موجود."],
  care_version_conflict: [
    "Someone else changed this just now. The latest version has been loaded.",
    "قام شخص آخر بتعديل هذا للتو. تم تحميل أحدث نسخة.",
  ],
};

const GENERIC: Message = ["Something went wrong. Try again.", "حدث خطأ. حاول مجددًا."];

export function careErrorMessage(code: string, lang: "en" | "ar"): string {
  const message = MESSAGES[code] ?? GENERIC;
  return lang === "ar" ? message[1] : message[0];
}

const REJECTED_FILE: Record<string, Message> = {
  signature_mismatch: [
    "The file was refused: its contents are not the type it claims to be. Nothing was kept.",
    "تم رفض الملف: محتواه ليس من النوع الذي يدّعيه. لم يُحفظ شيء.",
  ],
  truncated: [
    "The file was refused because it is incomplete. Upload it again.",
    "تم رفض الملف لأنه غير مكتمل. ارفعه مجددًا.",
  ],
  too_large: ["The file was refused because it is too large.", "تم رفض الملف لأن حجمه كبير جدًا."],
  empty: ["The file was refused because it is empty.", "تم رفض الملف لأنه فارغ."],
  unsupported_type: [
    "The file was refused because this type is not allowed.",
    "تم رفض الملف لأن هذا النوع غير مسموح.",
  ],
  active_content: [
    "The PDF was refused because it contains scripts, actions or embedded files.",
    "تم رفض ملف PDF لأنه يحتوي على نصوص برمجية أو إجراءات أو ملفات مضمّنة.",
  ],
  size_mismatch: [
    "The file was refused because its size changed during the upload. Upload it again.",
    "تم رفض الملف لأن حجمه تغيّر أثناء الرفع. ارفعه مجددًا.",
  ],
};

/** Why the byte check refused a file; unknown reasons fall back to the general text. */
export function careRejectedFileMessage(
  reason: string | null | undefined,
  lang: "en" | "ar",
): string {
  const message = (reason && REJECTED_FILE[reason]) || MESSAGES.care_attachment_rejected;
  return lang === "ar" ? message[1] : message[0];
}

export function hasCareErrorMessage(code: string) {
  return code in MESSAGES;
}

/** Errors that mean the session is gone or no longer strong enough. */
export function isCareAuthError(error: { code?: string; message?: string }) {
  const code = error.code ?? "";
  const message = error.message ?? "";
  return (
    code === "PGRST301" ||
    code === "PGRST303" ||
    message === "care_authentication_required" ||
    /\bJWT\b/i.test(message)
  );
}
