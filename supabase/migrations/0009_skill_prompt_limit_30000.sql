-- Raises the skill preset prompt limit from 10000 to 30000 characters.
alter table public.skills drop constraint if exists skills_preset_prompt_check;
alter table public.skills
  add constraint skills_preset_prompt_check
  check (char_length(preset_prompt) <= 30000);
