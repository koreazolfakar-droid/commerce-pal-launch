-- A linked support case may later be rejected or blocked by staff.
-- Keep the ownership audit link immutable while all owner RPCs continue to
-- require status='approved'; moderation must never fail on the old CHECK.
alter table private.guest_support_cases
  drop constraint if exists guest_case_link_requires_approved;

alter table private.guest_support_cases
  add constraint guest_case_link_requires_timestamp
  check (linked_user_id is null or linked_at is not null);

comment on constraint guest_case_link_requires_timestamp
  on private.guest_support_cases is
  'A claimed case retains its owner audit reference after moderation; access RPCs independently require approved status.';
