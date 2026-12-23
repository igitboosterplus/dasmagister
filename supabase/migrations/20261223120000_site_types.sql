begin;
alter table public.sites drop constraint if exists sites_type_check;
alter table public.sites add constraint sites_type_check
  check (type in ('magasin','cave','bureau'));

create or replace function public.validate_site_structure_type()
returns trigger language plpgsql set search_path = '' as $$
declare
  code_structure text;
begin
  if tg_op = 'UPDATE' and new.type is not distinct from old.type
      and new.structure_id is not distinct from old.structure_id then
    return new;
  end if;
  select lower(trim(code)) into strict code_structure
    from public.structures where id = new.structure_id;
  if (code_structure = 'das-sarl' and new.type = 'cave')
    or (code_structure = 'magistere' and new.type = 'magasin')
    or (coalesce(code_structure,'') not in ('das-sarl','magistere') and new.type = 'bureau') then
    raise exception 'Type de site non autorisé pour cette structure.';
  end if;
  return new;
end $$;
drop trigger if exists validate_site_structure_type on public.sites;
create trigger validate_site_structure_type before insert or update of type, structure_id
on public.sites for each row execute function public.validate_site_structure_type();
commit;
