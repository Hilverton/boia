-- Adds the two review states to the element lifecycle.
-- Values are appended: existing rows keep 'Sem status', 'andamento' or 'aprovado'.
alter type public.element_status add value if not exists 'Precisa de revisão';
alter type public.element_status add value if not exists 'Rejeitado';
