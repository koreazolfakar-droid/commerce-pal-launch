-- Security audit follow-up (2026-12-12).
--
-- 1. private.rebuild_customer_from_phone(text) is SECURITY DEFINER and was
--    created without an explicit ACL, so it inherited the default PUBLIC
--    EXECUTE grant. It rewrites/deletes CRM rows for any phone number and is
--    only meant to run from the private.sync_customer_from_order() trigger
--    (which executes as the function owner). No API role may call it.
revoke all on function private.rebuild_customer_from_phone(text) from public, anon, authenticated;

-- 2. customer-address-media accepted the wildcards image/* and audio/*, which
--    include active formats such as image/svg+xml. Restrict uploads to the
--    raster photo and voice-note formats the storefront actually records.
update storage.buckets
set
  public = false,
  file_size_limit = 8388608,
  allowed_mime_types = array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/aac',
    'audio/mpeg'
  ]::text[]
where id = 'customer-address-media';
