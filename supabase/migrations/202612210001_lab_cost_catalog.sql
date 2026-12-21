-- NexoDent: cadastros de laboratorios e custos por procedimento.
CREATE TABLE IF NOT EXISTS public.lab_laboratories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),clinic_id uuid NOT NULL,name text NOT NULL CHECK(char_length(trim(name)) BETWEEN 1 AND 160),phone text,city text,contact text,pix text,notes text,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(clinic_id,id));
CREATE TABLE IF NOT EXISTS public.lab_cost_tables (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),clinic_id uuid NOT NULL,laboratory_id uuid NOT NULL, FOREIGN KEY (clinic_id,laboratory_id) REFERENCES public.lab_laboratories(clinic_id,id) ON DELETE CASCADE,name text NOT NULL DEFAULT 'Tabela padrão',active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(clinic_id,id));
CREATE TABLE IF NOT EXISTS public.lab_cost_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),clinic_id uuid NOT NULL,cost_table_id uuid NOT NULL, FOREIGN KEY (clinic_id,cost_table_id) REFERENCES public.lab_cost_tables(clinic_id,id) ON DELETE CASCADE,procedure_name text NOT NULL CHECK(char_length(trim(procedure_name)) BETWEEN 1 AND 180),amount numeric(12,2) NOT NULL CHECK(amount>=0),active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_lab_laboratories_clinic_active ON public.lab_laboratories(clinic_id,active,name);
CREATE INDEX IF NOT EXISTS idx_lab_cost_tables_clinic_lab ON public.lab_cost_tables(clinic_id,laboratory_id,active);
CREATE INDEX IF NOT EXISTS idx_lab_cost_items_clinic_table ON public.lab_cost_items(clinic_id,cost_table_id,active);
ALTER TABLE public.lab_laboratories ENABLE ROW LEVEL SECURITY; ALTER TABLE public.lab_cost_tables ENABLE ROW LEVEL SECURITY; ALTER TABLE public.lab_cost_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY lab_laboratories_clinic_access ON public.lab_laboratories FOR ALL TO authenticated USING (EXISTS(SELECT 1 FROM public.clinic_members cm WHERE cm.clinic_id=lab_laboratories.clinic_id AND cm.user_id=auth.uid())) WITH CHECK (EXISTS(SELECT 1 FROM public.clinic_members cm WHERE cm.clinic_id=lab_laboratories.clinic_id AND cm.user_id=auth.uid()));
CREATE POLICY lab_cost_tables_clinic_access ON public.lab_cost_tables FOR ALL TO authenticated USING (EXISTS(SELECT 1 FROM public.clinic_members cm WHERE cm.clinic_id=lab_cost_tables.clinic_id AND cm.user_id=auth.uid())) WITH CHECK (EXISTS(SELECT 1 FROM public.clinic_members cm WHERE cm.clinic_id=lab_cost_tables.clinic_id AND cm.user_id=auth.uid()));
CREATE POLICY lab_cost_items_clinic_access ON public.lab_cost_items FOR ALL TO authenticated USING (EXISTS(SELECT 1 FROM public.clinic_members cm WHERE cm.clinic_id=lab_cost_items.clinic_id AND cm.user_id=auth.uid())) WITH CHECK (EXISTS(SELECT 1 FROM public.clinic_members cm WHERE cm.clinic_id=lab_cost_items.clinic_id AND cm.user_id=auth.uid()));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.lab_laboratories,public.lab_cost_tables,public.lab_cost_items TO authenticated;
CREATE OR REPLACE VIEW public.nexodent_lab_financial_obligations WITH (security_invoker=true) AS SELECT id AS source_order_id,clinic_id,patient_id,treatment_id,laboratory,work_description,laboratory_cost AS amount,COALESCE(received_at,due_at) AS reference_date,status,updated_at,('LAB-'||id::text) AS source_reference FROM public.nexodent_lab_orders WHERE COALESCE(laboratory_cost,0)>0;


-- Recria a baixa por conta sem filtrar status clínico.
-- NexoDent: baixa de pagamento pelo saldo total do laboratório.
-- O valor informado é aplicado automaticamente aos saldos em aberto do laboratório,
-- preservando os custos originais dos trabalhos. Toda a operação é atômica.
CREATE OR REPLACE FUNCTION public.nexodent_add_lab_account_payment(
  p_clinic uuid,
  p_laboratory text,
  p_amount numeric,
  p_paid_at date,
  p_method text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  lab text := trim(coalesce(p_laboratory, ''));
  total_cents bigint := 0;
  remaining_cents bigint;
  amount_cents bigint;
  allocated_cents bigint := 0;
  affected_jobs integer := 0;
  job record;
  part_cents bigint;
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF p_clinic IS NULL
    OR char_length(lab) NOT BETWEEN 1 AND 160
    OR lower(lab) IN ('a definir', 'na clínica', 'na clinica')
    OR p_amount IS NULL
    OR p_amount NOT BETWEEN 0.01 AND 999999999999.99
    OR round(p_amount, 2) <> p_amount
    OR p_paid_at IS NULL OR p_paid_at > today
    OR p_method IS NULL
    OR p_method NOT IN ('Pix','Dinheiro','Transferência','Cartão','Boleto','Outro')
  THEN
    RAISE EXCEPTION 'Confira laboratório, valor, data e forma de pagamento.';
  END IF;

  amount_cents := round(p_amount * 100)::bigint;

  -- Bloqueia os trabalhos da conta durante a apuração para impedir duas baixas
  -- concorrentes sobre o mesmo saldo.
  FOR job IN
    SELECT
      o.id,
      round(coalesce(o.laboratory_cost, 0) * 100)::bigint
      - GREATEST(
          round(coalesce(s.legacy_paid, 0) * 100)::bigint,
          round(coalesce(e.opening_paid, 0) * 100)::bigint
        )
      - round(coalesce(e.installment_paid, 0) * 100)::bigint AS balance_cents
    FROM public.nexodent_lab_orders o
    LEFT JOIN LATERAL (
      SELECT max(x.paid_amount) AS legacy_paid
      FROM public.nexodent_lab_settlements x
      WHERE x.clinic_id = p_clinic
        AND x.source_order_id::text = o.id::text
    ) s ON true
    LEFT JOIN LATERAL (
      SELECT
        coalesce(sum(x.amount) FILTER (WHERE x.kind = 'opening'), 0) AS opening_paid,
        coalesce(sum(x.amount) FILTER (WHERE x.kind <> 'opening'), 0) AS installment_paid
      FROM public.nexodent_lab_payment_events x
      WHERE x.clinic_id = p_clinic
        AND x.source_order_id::text = o.id::text
    ) e ON true
    WHERE o.clinic_id = p_clinic
      AND lower(trim(coalesce(o.laboratory, ''))) = lower(lab)
    ORDER BY o.created_at NULLS FIRST, o.id
    FOR UPDATE OF o
  LOOP
    total_cents := total_cents + job.balance_cents;
  END LOOP;

  total_cents := greatest(0, total_cents);\n\n  IF amount_cents > total_cents THEN
    RAISE EXCEPTION 'O pagamento informado é maior que a dívida atual do laboratório. Saldo disponível: R$ %.',
      to_char(total_cents::numeric / 100, 'FM999999999999990D00');
  END IF;

  remaining_cents := amount_cents;

  -- A distribuição é interna e automática, por ordem de cadastro dos trabalhos.
  -- O usuário faz uma única baixa pela conta do laboratório; os custos não mudam.
  FOR job IN
    SELECT
      o.id,
      GREATEST(
        0,
        round(coalesce(o.laboratory_cost, 0) * 100)::bigint
        - GREATEST(
            round(coalesce(s.legacy_paid, 0) * 100)::bigint,
            round(coalesce(e.opening_paid, 0) * 100)::bigint
          )
        - round(coalesce(e.installment_paid, 0) * 100)::bigint
      ) AS balance_cents
    FROM public.nexodent_lab_orders o
    LEFT JOIN LATERAL (
      SELECT max(x.paid_amount) AS legacy_paid
      FROM public.nexodent_lab_settlements x
      WHERE x.clinic_id = p_clinic
        AND x.source_order_id::text = o.id::text
    ) s ON true
    LEFT JOIN LATERAL (
      SELECT
        coalesce(sum(x.amount) FILTER (WHERE x.kind = 'opening'), 0) AS opening_paid,
        coalesce(sum(x.amount) FILTER (WHERE x.kind <> 'opening'), 0) AS installment_paid
      FROM public.nexodent_lab_payment_events x
      WHERE x.clinic_id = p_clinic
        AND x.source_order_id::text = o.id::text
    ) e ON true
    WHERE o.clinic_id = p_clinic
      AND lower(trim(coalesce(o.laboratory, ''))) = lower(lab)
    ORDER BY o.created_at NULLS FIRST, o.id
    FOR UPDATE OF o
  LOOP
    EXIT WHEN remaining_cents <= 0;
    part_cents := least(remaining_cents, job.balance_cents);
    IF part_cents > 0 THEN
      EXECUTE format(
        'SELECT public.nexodent_add_lab_payment_event(p_clinic => %L, p_order_id => %L, p_amount => %L, p_paid_at => %L, p_method => %L)',
        p_clinic, job.id, part_cents::numeric / 100, p_paid_at, p_method
      );
      remaining_cents := remaining_cents - part_cents;
      allocated_cents := allocated_cents + part_cents;
      affected_jobs := affected_jobs + 1;
    END IF;
  END LOOP;

  IF remaining_cents <> 0 OR allocated_cents <> amount_cents THEN
    RAISE EXCEPTION 'Não foi possível aplicar integralmente a baixa. Nenhuma alteração foi confirmada; atualize os saldos.';
  END IF;

  RETURN jsonb_build_object(
    'laboratory', lab,
    'amount', allocated_cents::numeric / 100,
    'affected_jobs', affected_jobs,
    'paid_at', p_paid_at,
    'payment_method', p_method
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nexodent_add_lab_account_payment(uuid, text, numeric, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.nexodent_add_lab_account_payment(uuid, text, numeric, date, text) TO authenticated;
