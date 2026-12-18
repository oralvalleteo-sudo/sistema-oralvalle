-- NexoDent 468: vínculo idempotente entre item de orçamento e trabalho laboratorial.
-- Execute no SQL Editor do Supabase antes de publicar os arquivos desta atualização.
-- A chave identifica uma única combinação clínica + orçamento + item.

ALTER TABLE public.nexodent_lab_orders
  ADD COLUMN IF NOT EXISTS auto_source_key text;

-- Preserva trabalhos antigos sem apagar registros. Se já houver chaves repetidas,
-- mantém a chave no registro mais antigo e libera os demais para revisão manual.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY clinic_id, auto_source_key
           ORDER BY id
         ) AS position
  FROM public.nexodent_lab_orders
  WHERE auto_source_key IS NOT NULL
)
UPDATE public.nexodent_lab_orders AS orders
SET auto_source_key = NULL
FROM ranked
WHERE orders.id = ranked.id
  AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_nexodent_lab_orders_clinic_auto_source
  ON public.nexodent_lab_orders (clinic_id, auto_source_key);
