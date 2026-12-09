# CRM — fila de leads sem contato

## O que mudou

- A aba **Novos** da Base de Leads passa a se chamar **Sem contato**. Ela continua usando o status interno `novo`, então não exige recriar nem duplicar os leads.
- A aba **Todos** continua exibindo a base completa.
- Ao salvar o primeiro registro de contato pela ficha principal do CRM, um lead que estava em `novo` sai automaticamente da fila:
  - texto contendo “Não respondeu” → `sem_resposta`;
  - qualquer outro registro de contato → `primeiro_contato`.
- Na Base de Leads, ao registrar a resposta do atendimento e salvar, o lead que estava em `novo` também sai da fila:
  - “Não Foi Respondido” → `sem_resposta`;
  - “Foi Respondido” (ou interesse preenchido) → `primeiro_contato`.
- Leads que já estão em outra etapa não têm seu status sobrescrito por um novo registro de contato.
- A contagem da aba é calculada a partir do status atual e respeita o filtro de ano selecionado.

## Arquivos alterados

- `crm/index.html`
- `crm/js/base-leads-model.js`
- `crm/js/base-leads.js`
- `crm/js/crm.js`
- `tests/base-leads.test.cjs`

## Instalação

1. Faça backup do projeto atualmente publicado.
2. Substitua os arquivos listados acima pelos arquivos desta versão, mantendo a estrutura de pastas.
3. Publique/deploy o projeto normalmente.
4. Abra o CRM e faça uma atualização forçada do navegador (Ctrl + F5).
5. Entre em **Base de Leads** e confira a aba **Sem contato**.

## Banco de dados

Esta alteração reutiliza os status existentes `novo`, `primeiro_contato` e `sem_resposta`. Não cria coluna, não altera nem apaga os registros existentes e não exige uma migration nova. A instalação precisa já ter aplicado as migrations existentes `202612080031_crm_lead_triage.sql` e `202612080032_crm_lead_contact_attempts.sql`, que criam/validam `triage_status`.

## Testes

Executado: `node --check` nos três arquivos JavaScript alterados e `node --test tests/base-leads.test.cjs`.
