begin;
do $$
declare
  das uuid;
  mag uuid;
begin
  select id into strict das from public.structures where lower(trim(code))='das-sarl';
  select id into strict mag from public.structures where lower(trim(code))='magistere';
  insert into public.positions(name,structure_id,is_responsible_position)
  select x.title,x.org,x.site_lead
  from (values
    ('DG',null::uuid,false), ('Comptable',null,false), ('Commercial',null,false),
    ('Gérante de cave',mag,false), ('Responsable de cave',mag,true),
    ('Responsable Yaoundé',das,false), ('Responsable Bafoussam',das,false),
    ('Employé',das,false), ('Responsable de magasin',das,true), ('Magasinier',das,false)
  ) x(title,org,site_lead)
  where not exists (
    select 1 from public.positions p
    where translate(lower(trim(p.name)),'éèê','eee')=translate(lower(x.title),'éèê','eee')
  )
  on conflict do nothing;
end $$;
commit;
