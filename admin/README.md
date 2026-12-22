# Nexodent Admin — painel de operação

A sequência abaixo registra a fundação inicial. Para uma instalação completa, valide as migrações posteriores e suas dependências em homologação.

1. Faça backup do banco antes de aplicar migrações.
2. Execute `supabase/migrations/202610290001_nexodent_admin_foundation.sql` no SQL Editor do projeto Supabase.
3. Identifique no Supabase Authentication o UUID exato da conta proprietária.
4. No SQL Editor, execute: `insert into public.nexodent_platform_admins(user_id) values ('UUID-DO-PROPRIETARIO');` substituindo o UUID.
5. Publique a pasta `admin/` junto com `assets/` e acesse `/admin/` em HTTPS.

**Segurança:** Não adicione chave service_role no navegador. O servidor valida o administrador em toda chamada RPC. Nenhum dado clínico é exposto pela RPC.

## Operação comercial

O painel inclui solicitações de teste, planos, lançamentos de mensalidades, histórico e permissões por módulo. Requer as funções correspondentes no servidor. A aprovação não cria uma sessão nem inicia o prazo. A ativação exige conta confirmada e solicitação aprovada. O período previsto na migração 202612220001 é de 7 dias.

Em Clínicas, combine a busca, o status e o prazo para identificar testes e renovações nos próximos sete dias. A lista considera o vencimento, sem descontar a tolerância. O filtro é informativo e não suspende contas. O registro manual de pagamento não emite nota ou efetua cobrança bancária. Confira o recebimento antes de marcar como pago.

Consulte o [roteiro comercial](../docs/comercializacao/PILOTO.md) antes de receber clientes.

## Endereço atual

Abrir https://app.nexodents.com.br/admin/. Os recursos e o manifesto usam caminhos relativos para manter a pasta de instalação, inclusive em GitHub Pages. As permissões da plataforma continuam verificadas no servidor.

O script address.js redireciona apenas oralvalle.vercel.app para o endereço acima e não transporta query, fragmentos ou sessão. Para atuar na hospedagem antiga, essa hospedagem também precisa receber este código. Publicar o GitHub Pages não comprova implantação no Vercel. Favoritos e PWAs instalados no domínio antigo devem ser substituídos pelo acesso no domínio atual; sessão não é transferida entre origens.
