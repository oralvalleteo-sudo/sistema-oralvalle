# Preparação para armazenamento de anexos clínicos

A auditoria de leitura de 02/01/2027 classificou 807 anexos inline (277.238.873 bytes de JSON armazenado, uma clínica): 794 potenciais candidatos (275.723.729 bytes de JSON; estimativa de 209.650.804 bytes binários) e 13 protegidos (1.515.144 bytes de JSON). A classificação usa metadados e prefixos, não valida o conteúdo nem o limite individual; não equivale a 794 arquivos efetivamente elegíveis. A economia física depende do armazenamento, metadados e manutenção do PostgreSQL. A cópia do Storage existente e o backup PostgreSQL estão separados e criptografados. Não confundir os anexos inline com os objetos já existentes no Storage.

## Contrato de cópia experimental

- `scripts/attachment_storage_stage.py` recebe um adaptador privado e somente cria objetos ausentes. Não possui adaptador de produção e não altera o banco.
- Caminho determinístico com identificação da clínica, hash da identidade do anexo e hash do conteúdo. O caminho não é um controle de autorização; todas as permissões precisam ser configuradas e testadas no Storage.
- Confere os bytes recuperados e reconstrói exatamente o registro original, inclusive metadados e base64. Se houver conflito, corrupção, indisponibilidade ou identidade inválida, falha sem sobrescrever.
- Documentos assinados/protegidos, tipos não aceitos, base64 inválido e arquivos com mais de 10 MiB ficam inline; limite conservador do piloto, não limite do produto.
- Recibos têm metadados clínicos: jamais publicar, registrar em logs ou persistir sem criptografia.
- Testes usam apenas conteúdo sintético em memória; não comprovam RLS real, conectividade, restauração do backup de produção ou economia de disco.

## Portões obrigatórios antes da migração real

1. Verificar a descriptografia dos backups reais de banco e Storage com a identidade age mantida pelo titular. Restaurar em ambiente separado e conferir inventário, contagem e integridade. Não adicionar a chave privada ao GitHub ou ao chat.
2. Criar um bucket privado de quarentena via API oficial, com acesso restrito ao serviço de migração. Testar explicitamente que usuários comuns de todas as clínicas não conseguem listar, ler, gravar ou alterar objetos da quarentena.
3. Construir adaptador autenticado, com criação condicional, paginação, limites de concorrência e verificação de bytes; testar com dados sintéticos, inclusive falhas e tentativas entre clínicas.
4. Após esses testes, realizar piloto somente de cópia; manter arquivos inline, registrar recibos criptografados. Em seguida, testar leitura e fallback nos módulos clínicos, incluindo PWA/offline.
5. Trocar referências apenas após validação da equipe; remover conteúdo inline somente em etapa distinta, transacional, com inventário reconciliado, rollback validado e backup recuperável. Medir disco depois da manutenção apropriada.

O código atual não executa nenhuma dessas etapas de produção automaticamente. Não há remoção de documentos nem alteração no funcionamento do aplicativo.
