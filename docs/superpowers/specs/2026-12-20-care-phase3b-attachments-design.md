# Space Call Care Phase 3B: attachments and photos

Status: implemented on PR #751 (not merged, not deployed).
Builds on Phase 1 (`can_access_repair`, `care_can_use_internal_notes`) and
Phase 3A. Blueprint §7 is the source design; this records what was built and
where it differs.

## Intent

Staff who work a repair (reception, managers, admins, the assigned
technician) keep photos, short videos and documents with the repair: intake
condition, damage, diagnostic evidence, progress, the final state, and
paperwork. Some of them can be shared with the customer, who sees them in
their account. Nothing reaches the public tracking page.

## Goals

- A private bucket `repair-private`. No public URL can ever exist for a
  repair file.
- Server-chosen object names: `repairs/<repair_id>/<attachment_id>.<ext>`.
  The original file name is stored as metadata only.
- Storage access follows the internal-notes rule exactly. Finance, reports,
  unassigned technicians, customers and anon cannot read or write objects.
- No overwrite and no delete through the client. A mistaken or wrongly
  shared file is archived (hidden), not destroyed.
- Customers download only files marked `customer`, through a 5-minute signed
  URL from `care-customer` after the ownership check.

## Non-goals

- Customer uploads (the Phase 2 decision stands: no customer photo uploads).
- Guest or public-tracking access to any file.
- Image processing, thumbnails, virus scanning (noted as a production
  follow-up).

## Approaches considered

1. **Register first, then upload into a reserved name (chosen).**
   `care_prepare_attachment` checks the caller and reserves a pending row and
   its object name. The storage INSERT policy accepts only that exact name,
   by that uploader, within an hour. `care_confirm_attachment` then checks
   that the object exists, its real MIME type matches and its real size is
   within the limit. The client can never choose a path or write anywhere
   else.
2. Upload anywhere under `repairs/<repair_id>/`, then register. Simpler
   policies, but the client picks names, can fill a repair's folder with
   unregistered files, and the policy has to parse a repair id from the path.
3. Upload through an Edge Function with the service role. All checks run in
   one place, but files stream through the function (size and time limits),
   and the service role is used for staff traffic that RLS already handles.

## Design

### Data

`private.repair_attachments` (RLS on, no client grants):
`id`, `repair_request_id`, `kind ∈ {intake, damage, diagnostic, progress,
final, document}`, `visibility ∈ {internal, customer}`, `storage_path`
(unique), `mime_type`, `declared_size_bytes`, `size_bytes` (real, set on
confirm), `file_name` (≤ 200), `caption` (≤ 500), `uploaded_by`,
`created_at`, `confirmed_at`, `archived_at`, `archived_by`, `archive_reason`,
`version`. A trigger forbids delete and truncate, and allows updates to
`confirmed`, `visibility` and `archived` only. Identity, path and type never
change.

### Bucket

`repair-private`: `public = false`, 50 MB limit, MIME allowlist
`image/jpeg, image/png, image/webp, image/heic, image/heif, video/mp4,
video/webm, video/quicktime, application/pdf`. Per-type limits are enforced
on prepare and confirm: images and PDF up to 15 MB, video up to 50 MB.

### Storage policies (storage.objects)

- SELECT: `bucket_id = 'repair-private'` and
  `private.care_can_read_attachment_object(name)`. True when a non-archived
  attachment row has that path and the caller may use internal notes on its
  repair. Pending rows count, so `insert … returning` works for the uploader.
- INSERT: `bucket_id = 'repair-private'` and
  `private.care_can_upload_attachment_object(name)`. True only for a pending,
  non-archived row with that path, `uploaded_by = auth.uid()`, created within
  the last hour, while the caller still may use internal notes on the repair.
- No UPDATE and no DELETE policy, so upsert and removal are refused.

### RPCs (authenticated, SECURITY INVOKER wrappers over private impls)

- `care_prepare_attachment(p_repair_id, p_payload)`: payload `{kind,
visibility, mime_type, size_bytes, file_name, caption}`. Allowed for the
  internal-notes group. Refused while the repair is `requested` or
  `cancelled`. At most 30 pending reservations per user per hour and 200
  attachments per repair. Returns the row, including `storage_path`.
- `care_confirm_attachment(p_attachment_id)`: by the uploader only. Requires
  the object, a matching `mimetype` and a real size within the limit. It is
  idempotent for an attachment that is already confirmed.
- `care_set_attachment_visibility(p_attachment_id, p_visibility,
p_expected_version)`: admin and manage, or the uploader while they keep
  access. Confirmed, non-archived rows only.
- `care_archive_attachment(p_attachment_id, p_reason, p_expected_version)`:
  admin and manage only. A reason is required.

Error codes: `care_attachment_invalid` (detail is the field name),
`care_attachment_status_invalid`, `care_attachment_not_found`,
`care_attachment_not_uploaded`, `care_attachment_limit`,
`care_permission_denied`, `care_version_conflict`.

### Views

- Staff JSON adds `attachments` (confirmed, not archived) for the
  internal-notes group. Finance and reports get an empty list.
- Owner JSON adds `attachments`: `id, kind, mime_type, caption, created_at`
  of confirmed, non-archived, customer-visible rows. There is no path.
- Public tracking: unchanged.

### Customer download

`care-customer` action `attachment` `{reference, attachment_id}` calls the
service-role-only `care_customer_attachment_internal(p_user_id, p_reference,
p_attachment_id)`. That returns the path only for the owner's repair, a
confirmed, non-archived, customer-visible attachment, and only while Care
and the portal are on. The function then signs the path for 300 seconds.
Every failure is the same 404. The signed URL is never logged.

### UI

- Staff: an "Attachments" card on the repair page for the internal-notes
  group. It has an upload form (file, kind, caption, share with customer),
  a list with on-demand previews through signed URLs, a share/unshare toggle,
  and archive for managers.
- Owner: a "Photos and documents" section on the repair page, using the
  same `care-customer` action. Images render with `referrerpolicy=no-referrer`.

## Decisions (my calls, open to change)

1. No hard delete. Archive hides the file from everyone using a client. The
   object stays for audit and for service-role recovery.
2. The uploader chooses the visibility at upload. Afterwards, the uploader or
   a manager may change it.
3. Staff can attach files in every status except `requested` (the device is
   not in the shop) and `cancelled`.
4. `approval` is not a kind yet. It arrives with quotations in Phase 5.

## Production notes

The bucket and the policies are created by the migration. Applying it to
production is a separate, approved step. Virus scanning of uploads is
recommended before customer sharing goes live.
