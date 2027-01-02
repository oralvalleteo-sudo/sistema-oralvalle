-- Run exclusively as the project operator; output is confidential business metadata.
-- Aggregate payload estimates, not physical allocated database usage.
WITH other_payload AS (
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.appointments GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.budget_items GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.budgets GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.clinic_settings GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.commission_payments GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.dental_plans GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.dentists GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.document_models GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.installments GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.materials GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.odontogram_history GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.patient_anamneses GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.patient_conditions GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.patient_evolutions GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.patient_odontograms GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.patients GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.procedure_materials GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.procedures GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.receipts GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.reminders GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.sales GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.treatment_materials GROUP BY clinic_id
  UNION ALL
  SELECT clinic_id, sum(pg_column_size(dados))::bigint AS bytes FROM public.treatments GROUP BY clinic_id
), other_totals AS (
  SELECT clinic_id,sum(bytes)::bigint AS bytes FROM other_payload GROUP BY clinic_id
), attachments AS (
  SELECT clinic_id,count(*) AS rows,coalesce(sum(pg_column_size(dados)),0)::bigint AS bytes
  FROM public.patient_files GROUP BY clinic_id
), hof AS (
  SELECT clinic_id,coalesce(sum(pg_column_size(payload)),0)::bigint AS bytes
  FROM public.nexodent_hof_sessions GROUP BY clinic_id
), chat AS (
  SELECT clinic_id,coalesce(sum(pg_column_size(content)),0)::bigint AS bytes
  FROM public.nexodent_chat_files GROUP BY clinic_id
), memberships AS (
  SELECT clinic_id,count(*) AS rows FROM public.clinic_members GROUP BY clinic_id
), patient_counts AS (
  SELECT clinic_id,count(*) AS rows FROM public.patients GROUP BY clinic_id
), objects AS (
  SELECT o.id, o.bucket_id, o.name,
    CASE WHEN jsonb_typeof(o.metadata->'size')='number' AND (o.metadata->>'size') ~ '^[0-9]{1,18}$'
         THEN (o.metadata->>'size')::bigint END AS bytes
  FROM storage.objects o
), object_owners AS (
  SELECT o.id, o.bytes, CASE WHEN count(DISTINCT d.clinic_id)=1
         THEN min(d.clinic_id::text)::uuid END AS clinic_id
  FROM objects o LEFT JOIN public.nexodent_signature_documents d
    ON o.bucket_id='nexodent-signed-documents' AND d.storage_path=o.name
  GROUP BY o.id,o.bytes
), storage_totals AS (
  SELECT clinic_id,count(*) AS rows,count(*) FILTER(WHERE bytes IS NULL) AS unknown_sizes,
         coalesce(sum(bytes),0)::bigint AS bytes FROM object_owners GROUP BY clinic_id
), per_clinic AS (
  SELECT c.id::text AS clinic_id,c.nome AS clinic_name,
    coalesce(m.rows,0) AS memberships,coalesce(p.rows,0) AS patient_rows,
    coalesce(a.rows,0) AS patient_file_rows,coalesce(a.bytes,0) AS patient_file_payload_bytes,
    coalesce(h.bytes,0) AS hof_payload_bytes,coalesce(ch.bytes,0) AS chat_file_payload_bytes,
    coalesce(t.bytes,0) AS other_selected_payload_bytes,
    coalesce(a.bytes,0)+coalesce(h.bytes,0)+coalesce(ch.bytes,0)+coalesce(t.bytes,0) AS selected_db_payload_bytes,
    coalesce(s.rows,0) AS attributed_storage_objects,coalesce(s.bytes,0) AS attributed_storage_known_bytes,
    coalesce(s.unknown_sizes,0) AS attributed_storage_unknown_sizes
  FROM public.clinics c LEFT JOIN memberships m ON m.clinic_id=c.id
  LEFT JOIN patient_counts p ON p.clinic_id=c.id LEFT JOIN attachments a ON a.clinic_id=c.id
  LEFT JOIN hof h ON h.clinic_id=c.id LEFT JOIN chat ch ON ch.clinic_id=c.id
  LEFT JOIN other_totals t ON t.clinic_id=c.id LEFT JOIN storage_totals s ON s.clinic_id=c.id
)
SELECT jsonb_build_object(
  'database_physical_bytes',pg_database_size(current_database()),
  'storage_unattributed_objects',coalesce((SELECT rows FROM storage_totals WHERE clinic_id IS NULL),0),
  'storage_unattributed_known_bytes',coalesce((SELECT bytes FROM storage_totals WHERE clinic_id IS NULL),0),
  'storage_unattributed_unknown_sizes',coalesce((SELECT unknown_sizes FROM storage_totals WHERE clinic_id IS NULL),0),
  'clinics',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.clinic_id) FROM per_clinic p),'[]'::jsonb)
) AS report;
