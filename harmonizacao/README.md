# Harmonização Facial — implantação
- Módulo interno do NexoDent; usa apenas pacientes da clínica ativa e herda o menor nível de Pacientes, Dados cadastrais e Evolução.
- Antes de publicar o front-end, aplique `supabase/migrations/202612270001_harmonizacao.sql` em um banco de homologação, execute `node --test tests/harmonizacao.test.cjs` no ambiente com dependências instaladas e valide fluxos no computador e no Safari.
- Depois de confirmar a migração no Supabase de produção, integrar o PR à main para disparar Pages. Sem a migração o módulo falha fechado e não permite cadastrar sessões.
- Dados, fotografias compactadas e assinaturas desenhadas são guardados em uma única sessão privada; o limite total é 12 MiB. Não há dados clínicos no cache ou no armazenamento local. Não funciona offline. A captura manuscrita não é assinatura certificada ICP-Brasil.
- O vínculo é com o cadastro do paciente (não cria automaticamente uma evolução odontológica). O banco impede a exclusão definitiva de um paciente com sessão vinculada, preservando os registros. Sessões finalizadas não podem ser regravadas. Não há edição de adendos nesta entrega.
