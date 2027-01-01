alter table public.cms_brands
  add column if not exists logo_scale numeric(4,2) not null default 1,
  add column if not exists logo_offset_x numeric(5,2) not null default 0,
  add column if not exists logo_offset_y numeric(5,2) not null default 0;

alter table public.cms_brands
  drop constraint if exists cms_brands_logo_scale_range,
  add constraint cms_brands_logo_scale_range check (logo_scale between 0.5 and 2.5),
  drop constraint if exists cms_brands_logo_offset_x_range,
  add constraint cms_brands_logo_offset_x_range check (logo_offset_x between -50 and 50),
  drop constraint if exists cms_brands_logo_offset_y_range,
  add constraint cms_brands_logo_offset_y_range check (logo_offset_y between -50 and 50);
