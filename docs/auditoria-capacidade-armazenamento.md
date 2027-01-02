# Próxima etapa: capacidade e armazenamento (01/01/2027, horário de Brasília)

## Medição do banco real (somente catálogo)
- Banco: 488.142.515 bytes. patient_files: 289.636.352 bytes, ~59,3% do banco.
- TOAST de patient_files: 288.571.392 bytes (inclui overhead/índice TOAST); heap: 303.104; índices principais: 729.088.
- Estimativa de 964 linhas vivas e zero mortas. Não é evidência de que VACUUM FULL liberaria espaço significativo; não executar operação com bloqueio nem apagar dados.
- Agregação detalhada por MIME foi cancelada pelo limite de 15 s; não insistir em leituras completas do JSON clínico no plano atual.
- Diagnóstico repetível: supabase/diagnostics/storage_inventory.sql.

## Ensaio de carga
4 clínicas, 1.000 identidades fictícias e 4.000 pacientes. Teste direto de 1/10/25/50 sessões e rajadas de 100/250/500/1.000 clientes virtuais com no máximo 50 conexões reais reutilizadas. Cada cliente envia 3 transações (clinic_load_start + clinic_query_page, 50 pacientes). Medir p95 de transação, fila e conclusão da jornada. Cada leitura verifica o prefixo da clínica esperada. Não é carga HTTP, escrita, anexos ou capacidade máxima de produção.

## Preparação para reduzir armazenamento relacional
Hoje o JSONB contém o conteúdo base64. A alternativa é mover bytes binários para um bucket privado e manter uma referência com hash. Base64 pode adicionar cerca de 33% ao tamanho lógico do binário, mas o TOAST comprime; economia física real precisa ser medida, não presumida.

A prova local em scripts/attachment_storage_plan.py e tests/python/test_storage_roundtrip.py não usa Supabase nem dados reais. Testa o transporte de bytes fictícios, reconstrução exata do JSON e recusa de corrupção, assinaturas/documentos protegidos e formato inválido.

Antes da migração real:
1. Validar restauração do backup real com chave privada age em ambiente seguro. Backups atuais não incluem objetos do Storage; ampliar backup/restauração de forma criptografada e verificada antes do primeiro objeto de produção.
2. Criar ambiente isolado compatível com produção. Bucket exclusivamente privado; políticas por associação ativa de clínica, paciente e permissões; sem URL pública, sem confiar em caminho enviado pelo cliente e sem service_role no frontend.
3. Implementar leitura dupla (inline/objeto) com compatibilidade offline e integridade; testar autorização, revogação, falhas, escrita concorrente, backup, restauração e exportação.
4. Copiar sem remover o inline; validar hash/bytes e inventário; publicar leitura compatível; simular rollback. Anexos assinados, históricos ou não canônicos permanecem intocados.
5. Somente após revisão e restauração verificada, retirar inline em lotes pequenos com controle de revisão, observando espaço, quota e carga. Não realizar VACUUM FULL sem plano de manutenção, espaço e necessidade comprovada.

NENHUMA migração, exclusão ou recompressão de arquivos reais foi realizada nesta etapa.
