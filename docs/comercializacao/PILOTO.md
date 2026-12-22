# Nexodent | Preparação do piloto

Escopo da revisão sobre a base 87a6db3. Uso interno. As alterações estão em revisão e os testes utilizam dados sintéticos.

## Decisão de lançamento

Demonstrações isoladas com dados fictícios podem avançar. Para operar com dados reais, conclua os itens P0 do [checklist](CHECKLIST.md). Registre a evidência em ambiente privado, com data, responsável e versão. Nunca envie registros médicos ou chaves ao repositório.

| Ordem | Responsável | Ação e evidência esperada |
|---|---|---|
| 1 | Administrador Supabase | Confirmar a revogação da credencial mencionada no README, verificar serviços dependentes, MFA e recuperação dos administradores. Registrar somente a data e o identificador da alteração. |
| 2 | Operação técnica | Comparar as migrações instaladas com o repositório. Em homologação, criar duas clínicas fictícias, testar perfis, arquivos e desligamento. Confirmar que uma não vê nem altera dados da outra. |
| 3 | Operação técnica | Recuperar banco, contas e arquivos em infraestrutura isolada. Medir tempo, perda máxima e anexos recuperados conforme o [procedimento](RECUPERACAO.md). Validar cópia externa e alertas de falha. |
| 4 | Responsável comercial e contador | Concluir a [ficha](FICHA-COMERCIAL.md), confirmar CNPJ e NFS-e e homologar a mensalidade. Começar com conciliação manual se aprovada. |
| 5 | Jurídico e privacidade | Validar contrato, anexo, bases legais, fornecedores, guarda do prontuário, canal do titular, incidentes e encerramento. Publicar apenas documentos aprovados com versão e hash iguais no aplicativo e no servidor. |
| 6 | Produto e suporte | Conferir o destino do botão Entrar do site, o endereço oficial e os links dos e-mails. Testar cadastro, atendimento e exportação de saída de ponta a ponta antes de convidar uma clínica. |

## Ensaio de atendimento

1. Abra solicitar-teste/ no ambiente escolhido. Use endereço de teste controlado e dados fictícios. Solicite duas vezes e confirme apenas uma pendência.
2. No admin, aprove a solicitação. Confirme que o usuário ainda precisa validar o e-mail e entrar em ativar-teste/. Confira se o aceite corresponde ao catálogo aprovado. Uma minuta não vale como aceite.
3. Verifique a nova clínica e o prazo original de 15 dias. Entre novamente e confira que o vencimento não mudou. Valide o acesso da recepção, dentista e profissional desligado.
4. Cadastre paciente fictício, consulta e proposta. Inclua uma imagem de teste. Confira o mesmo arquivo após fechar e reabrir o sistema. Teste o modo offline e a sincronização.
5. Em Clínicas, confira prazos e tolerância. Vincule somente um plano aprovado. Registre uma mensalidade fictícia em homologação e confirme um só lançamento. Não use o pagamento de um paciente para quitar a assinatura.
6. Simule cancelamento e saída. Confirme exportação dos registros e anexos, guarda acordada, retirada dos acessos e preservação dos documentos assinados. Não apague prontuários por inadimplência.
7. Ao registrar falhas, informe módulo, horário, versão e passos com dados fictícios. Incidentes de privacidade seguem o [procedimento específico](../privacidade/adequacao/OPERACAO-E-ATIVACAO.md).

## Evidências técnicas locais

- Testes Node com PGlite cobrem, entre outros fluxos, acesso, arquivos, permissões, solicitações e ativação. O ensaio da assinatura executa as migrações de fundação, solicitação e ativação com tabelas auxiliares sintéticas. Não reproduz toda a infraestrutura do Supabase.
- Chromium com dados artificiais cobriu painel, aceite, perfis, saída, privacidade, operação offline e galeria. O bloqueio de clique repetido vale na interface durante a requisição. Antes de repetir um lançamento após falha de conexão, confira o histórico.
- No PostgreSQL 16 local, duas clínicas com um registro fictício cada foram exportadas em arquivos distintos. O teste usou conexão local de teste e a biblioteca pyrage em lugar do executável age. Um arquivo foi decriptado e recuperado em banco vazio. Conferidos vínculo, conteúdo, sequência e recusa de sobreposição. Não houve acesso a backup de produção.
- Para verificar um JSON novo já decriptado em área restrita, execute `python scripts/clinic_inventory.py CAMINHO --usage`. A ferramenta não conecta ao banco. Confira os totais com o inventário independente da origem. O tamanho é o do JSON, não o uso total de Storage. A contagem não autentica o arquivo e não detecta substituição de conteúdo com o mesmo número de linhas. O restaurador local aceita versões antigas sem contagens e emite um aviso.
- Antes de aprovar uma entrega, aguarde a validação dos testes. A publicação do GitHub Pages está configurada em paralelo aos testes e o sucesso de uma implantação Vercel não comprova esses resultados.
