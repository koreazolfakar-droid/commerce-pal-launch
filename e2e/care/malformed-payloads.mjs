// Malformed guest/customer repair payloads and the stable care_* code each
// must produce. Shared by the database tests (care-phase1.stack.mjs) and the
// end-to-end gateway tests (care-public.stack.mjs), so a client mistake is
// proven to reach the caller as a 422 with a specific code, never as a raw
// Postgres error or a generic 503.

/** A valid guest payload; each case below breaks exactly one thing. */
export function validGuestPayload(categoryId) {
  return {
    device: { category_id: categoryId, custom_name: "Fuzzed device" },
    contact: { name: "Guest", phone: "+961 76 555 444" },
    problem: { description: "Does not start" },
    terms_accepted: true,
  };
}

const long = (n) => "x".repeat(n);

/** [name, mutate(payload), expected error code] */
export const malformedGuestCases = [
  ["contact is a string", (p) => (p.contact = "Ali"), "care_contact_invalid"],
  ["contact is an array", (p) => (p.contact = []), "care_contact_invalid"],
  ["contact name missing", (p) => delete p.contact.name, "care_contact_name_required"],
  ["contact name blank", (p) => (p.contact.name = "   "), "care_contact_name_required"],
  ["contact name too long", (p) => (p.contact.name = long(121)), "care_contact_name_invalid"],
  ["contact name is a number", (p) => (p.contact.name = 42), "care_contact_name_invalid"],
  ["phone is a number", (p) => (p.contact.phone = 70123456), "care_contact_phone_invalid"],
  ["email is an object", (p) => (p.contact.email = {}), "care_contact_email_invalid"],
  ["unknown channel", (p) => (p.contact.preferred_channel = "fax"), "care_contact_channel_invalid"],
  [
    "channel is a boolean",
    (p) => (p.contact.preferred_channel = true),
    "care_contact_channel_invalid",
  ],
  ["problem is a string", (p) => (p.problem = "broken"), "care_problem_invalid"],
  ["description missing", (p) => delete p.problem.description, "care_problem_description_required"],
  ["description blank", (p) => (p.problem.description = ""), "care_problem_description_required"],
  [
    "description too long",
    (p) => (p.problem.description = long(4001)),
    "care_problem_description_invalid",
  ],
  [
    "description is an array",
    (p) => (p.problem.description = ["a"]),
    "care_problem_description_invalid",
  ],
  ["category too long", (p) => (p.problem.category = long(81)), "care_problem_category_invalid"],
  ["symptoms too long", (p) => (p.problem.symptoms = long(2001)), "care_problem_symptoms_invalid"],
  [
    "impossible start date",
    (p) => (p.problem.started_on = "2026-02-30"),
    "care_problem_started_on_invalid",
  ],
  [
    "start date in the future",
    (p) => (p.problem.started_on = "2999-01-01"),
    "care_problem_started_on_invalid",
  ],
  ["intake is an array", (p) => (p.intake = []), "care_intake_invalid"],
  [
    "intake condition is a string",
    (p) => (p.intake = { condition: "scratched" }),
    "care_intake_condition_invalid",
  ],
  [
    "intake condition too large",
    (p) => (p.intake = { condition: { notes: long(8200) } }),
    "care_intake_condition_invalid",
  ],
  [
    "accessories is a string",
    (p) => (p.intake = { accessories: "charger" }),
    "care_intake_accessories_invalid",
  ],
  [
    "too many accessories",
    (p) => (p.intake = { accessories: Array.from({ length: 51 }, (_, i) => `item ${i}`) }),
    "care_intake_accessories_invalid",
  ],
  [
    "accessory is an object",
    (p) => (p.intake = { accessories: [{}] }),
    "care_intake_accessories_invalid",
  ],
  ["note too long", (p) => (p.customer_note = long(2001)), "care_customer_note_invalid"],
  ["note is a number", (p) => (p.customer_note = 5), "care_customer_note_invalid"],
  ["terms as a string", (p) => (p.terms_accepted = "true"), "care_terms_required"],
  ["terms not a boolean", (p) => (p.terms_accepted = "maybe"), "care_terms_required"],
  [
    "category id not a uuid",
    (p) => (p.device.category_id = "not-a-uuid"),
    "care_device_category_invalid",
  ],
  ["type id not a uuid", (p) => (p.device.device_type_id = "x"), "care_device_type_invalid"],
  ["brand id is a number", (p) => (p.device.brand_id = 12), "care_device_brand_invalid"],
  ["model id not a uuid", (p) => (p.device.model_id = "x"), "care_device_model_invalid"],
  ["guest names a device id", (p) => (p.device.device_id = "x"), "care_device_not_allowed"],
  ["device name too long", (p) => (p.device.custom_name = long(161)), "care_device_name_invalid"],
  ["device name is an object", (p) => (p.device.custom_name = {}), "care_device_name_invalid"],
  [
    "device description too long",
    (p) => (p.device.description = long(2001)),
    "care_device_description_invalid",
  ],
  [
    "purchase flag not a boolean",
    (p) => (p.device.purchased_from_space_call = "yes"),
    "care_device_purchase_flag_invalid",
  ],
  ["imei is a number", (p) => (p.device.imei = 352099001761481), "care_device_imei_invalid"],
  ["serial is an array", (p) => (p.device.serial_number = ["x"]), "care_device_serial_invalid"],
  [
    "purchase date is a number",
    (p) => (p.device.purchase_date = 20200101),
    "care_device_purchase_date_invalid",
  ],
  ["attributes is a string", (p) => (p.device.attributes = "x"), "care_attributes_must_be_object"],
  ["service mode is an object", (p) => (p.service_mode = {}), "care_service_mode_unavailable"],
];

export function malformedGuestPayloads(categoryId) {
  return malformedGuestCases.map(([name, mutate, code]) => {
    const payload = structuredClone(validGuestPayload(categoryId));
    mutate(payload);
    return { name, payload, code };
  });
}
