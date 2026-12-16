-- Raises the skill preset prompt limit from 2000 to 10000 characters.
alter table public.skills drop constraint if exists skills_preset_prompt_check;
alter table public.skills
  add constraint skills_preset_prompt_check
  check (char_length(preset_prompt) <= 10000);
