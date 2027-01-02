# Backup do Storage NexoDent

O dump PostgreSQL não guarda os binários do Storage. O workflow de backup diário (05:00 UTC / 02:00 BRT) agora publica o dump criptografado como antes e, **em um job separado**, cria um TAR criptografado com age para os objetos de todos os buckets, com o mesmo ID de execução. Nenhum arquivo clínico é removido ou modificado.

## Ativação obrigatória

Crie uma chave secreta de servidor dedicada ao backup no painel do Supabase (Project Settings > API Keys; nome recomendado: nexodent-storage-backup). Não use uma chave publishable. Essa chave tem privilégios amplos e ignora RLS: guarde somente em GitHub Actions Secrets, nunca no código, chat, frontend ou logs; revogue quando não for mais usada. Em repositório privado, proteja a branch principal e as alterações de workflows.

Em Settings > Secrets and variables > Actions do repositório, crie o segredo `SUPABASE_STORAGE_BACKUP_KEY` com a nova chave. Os três segredos existentes de banco e criptografia permanecem intactos. A chave não entra no comando nem em logs; é usada apenas no runner, em GETs autenticados no host fixo do projeto. Redirecionamentos são recusados. Credenciais legadas são aceitas apenas por compatibilidade.

Execute manualmente o workflow **Backup criptografado do Supabase**. Verifique os dois jobs e os dois artefatos com o mesmo run ID:
- supabase-backup-RUN_ID (dump .age)
- supabase-storage-backup-RUN_ID (tar.age)
Se faltar a chave ou o inventário mudar, apenas o job de Storage falha explicitamente, e o artefato do banco já publicado permanece disponível. Não considere a proteção completa até que o segundo job tenha sucesso.

## Integridade e consistência

Inventário lido por transação somente leitura, antes do dump e antes/depois da cópia de arquivos. Se mudar, não publica ciphertext de Storage. Manifesta tamanhos, nomes, versão, metadados e SHA-256 de todos os objetos; confere tamanhos e ETag (quando registrado). Nenhum nome, URL, dado de paciente ou credencial é registrado em log. Só o arquivo criptografado final é publicado por 30 dias. A rotina não usa a chave privada de descriptografia. Uma versão de cada arquivo pode ocupar um temporário não nomeado no runner protegido por vez; não há TAR em claro persistente. Cópia consistente por detecção de mudanças, não snapshot atômico do serviço Storage e PostgreSQL.

## Ensaio de restauração

Em máquina autorizada e isolada, use a chave privada age que corresponde ao destinatário já configurado. Verifique sem gravar:
```bash
set -o pipefail
age -d -i /caminho/privado/chave.age storage.tar.age | python3 scripts/backup_storage.py verify
```
Depois recupere para diretório novo local, protegido e seguro:
```bash
umask 077
set -o pipefail
age -d -i /caminho/privado/chave.age storage.tar.age | python3 scripts/backup_storage.py verify recuperacao-isolada
```
Os arquivos recuperados usam nomes numéricos; manifest.json (privado) associa os nomes originais. Não enviar os dados a terceiros. Se pipeline falhar, descarte resultados parciais. Nunca restaurar por inserção direta na tabela storage.objects. Importação em projeto de teste pela API Storage e comparação com manifesto são etapas posteriores, antes da migração dos anexos de produção. Não substitui teste de restauração do dump.

## Critério que bloqueia migração

Somente transferir anexos clínicos existentes após backup do banco **e** dos objetos reais aprovado, validação das políticas privadas e restauração em projeto separado. Testes de arquivo sintético não certificam a recuperação do documento real.
