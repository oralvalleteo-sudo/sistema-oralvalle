# Retenção operacional e capacidade de armazenamento — 01/01/2027 (BRT)

Inventário agregado de produção, sem conteúdo de pacientes: 488.199.859 bytes de banco; 289.636.352 bytes em patient_files; 138.510.336 bytes em cron.job_run_details. A coleção arquivos tem 807 objetos com data inline e 277.240.133 bytes de JSON armazenado (não é estimativa exata de economia em disco). O bucket existente de documentos assinados é privado e não é alvo desta alteração.

Backup criptografado do banco confirmado no GitHub Actions (run 53143968074, artefato 211.142.533 bytes, expira em 30 dias). Não se deve confundir esse sucesso com restauração real de produção ou backup dos objetos do Storage.

## Implementado

Migração 20270102025201: tarefa pg_cron a cada 15 minutos, remove no máximo 5.000 registros por rodada, somente execuções bem-sucedidas concluídas há mais de 14 dias das tarefas de lembrete, chat e da própria retenção. Mantém falhas, execuções em andamento, demais tarefas, histórico clínico e auditoria. As frequências do lembrete (1 minuto) e chat (15 segundos) foram verificadas inalteradas. Teste de seleção com sete casos sintéticos retornou somente os três elegíveis. Primeiro lote real removeu 5.000 registros; 68.806 elegíveis restantes no levantamento subsequente. O tamanho físico permaneceu igual: DELETE não garante retorno de espaço ao disco; autovacuum permite reutilização. Não executar VACUUM FULL sem janela de manutenção e avaliação de espaço temporário.

Para desativar somente a manutenção, administrar a tarefa pelo nome nexodent-cron-history-retention no painel de Cron. Não desativar as outras tarefas. Não alterar retenção de auditoria clínica.

## Etapa seguinte: anexos ordinários em Storage privado

O protótipo scripts/attachment_storage_plan.py e testes sintéticos existentes preservam bytes e hash. Antes de migrar dados reais, implementar/validar políticas de acesso por clínica e paciente, transporte com verificação SHA-256, leitura compatível com arquivos inline, gravação idempotente, backup criptografado de objetos e manifesto com restauração verificada, migração em lotes com reversibilidade. Assinaturas, documentos protegidos, conteúdo original e arquivos incompatíveis não devem ser convertidos ou removidos. Não remover base64 do banco antes da verificação do objeto e da cobertura de backup. Capacidade por clínica/usuário depende da distribuição de pacientes e anexos, quota contratada, concorrência, egress e backups; não há capacidade certificada em GB por usuário nesta fase.
