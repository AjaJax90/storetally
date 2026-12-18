begin;

alter table public.staff_status_logs
  add column if not exists proof_path text;

commit;
