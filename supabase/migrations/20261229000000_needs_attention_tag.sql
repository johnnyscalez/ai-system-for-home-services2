-- "Needs attention" is a tag on a lead, not a pipeline stage (Dec 29, 2026).
alter table public.leads add column if not exists needs_attention boolean not null default false;
create index if not exists leads_needs_attention_idx on public.leads (company_id) where needs_attention;

create or replace function public.leads_needs_attention_is_a_tag() returns trigger
language plpgsql as $$
begin
  -- The retired status becomes the tag; the lead keeps the stage it was in.
  if new.status = 'needs_attention' then
    new.needs_attention := true;
    if tg_op = 'UPDATE' and old.status is distinct from 'needs_attention' then
      new.status := old.status;
    elsif new.last_inbound_at is not null then
      new.status := 'active_conversation';
    else
      new.status := 'just_came_in';
    end if;
  -- The tag comes off by itself once the lead has an outcome.
  elsif tg_op = 'UPDATE'
     and new.needs_attention and old.needs_attention
     and new.status is distinct from old.status
     and new.status in ('appointment_booked','measure_done','quote_sent','closed','closed_won','lost','closed_lost','unqualified') then
    new.needs_attention := false;
  end if;
  return new;
end $$;

drop trigger if exists leads_needs_attention_is_a_tag on public.leads;
create trigger leads_needs_attention_is_a_tag
  before insert or update on public.leads
  for each row execute function public.leads_needs_attention_is_a_tag();
