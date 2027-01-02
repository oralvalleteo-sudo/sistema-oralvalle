# Monitor automático de backups

A cada seis horas e ao terminar uma das rotinas de backup na main, o monitor consulta somente os metadados do GitHub Actions. Exige a última execução concluída na main (agendada ou manual) bem-sucedida e iniciada nas últimas 36 horas. A rotina global exige os dois artefatos, banco e Storage; a individual exige o artefato por clínica. Artefatos precisam ter tamanho positivo, validade e nome associado à mesma execução.

Falhas abrem ou atualizam uma única issue automática. Quando as duas rotinas recuperam a saúde, o monitor fecha apenas as próprias issues identificadas por marcador e autor bot. As notificações dependem da configuração de notificações do GitHub do titular. Se o agendador do GitHub inteiro estiver indisponível, o monitor também pode atrasar; para garantia independente, é necessário monitoramento externo. Nenhum backup é baixado ou descriptografado.

Na auditoria de 02/01/2027, foi observada uma série de falhas agendadas entre 08/12 e 31/12, seguida de sucesso em 01/01 no backup do banco e no individual; o backup global completo banco+Storage teve sucesso em execução de teste em 02/01, fora da main. Por isso o monitor não aceita uma execução em branch de teste como comprovação da rotina de produção. A validação real da restauração continua um requisito separado.
