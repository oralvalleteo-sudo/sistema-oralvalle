# Transferência de anexos: critérios antes da produção

O candidato de transição é **exclusivamente para a instância descartável do CI**. Não é uma migration aplicável ao projeto real. O ensaio usa bytes fictícios: copia sem sobrescrever, verifica a cópia, registra a referência, retira o base64 da linha sintética em uma transação, testa a reconstrução exata com acesso autorizado e restaura o original. O guard temporário rejeita atualização/exclusão por clientes antigos; não é uma política aceitável para uso clínico permanente.

Antes de executar qualquer transição real:

1. Verificar localmente, com a chave privada age sob custódia do titular, a autenticação e consistência do backup real de banco e Storage; restaurar em ambiente isolado. Backup criado com sucesso não prova recuperação.
2. Preparar o leitor da aplicação para referência emitida pelo servidor (não confiar em campos JSON graváveis pelo cliente), download autenticado por RLS, integridade SHA-256, troca de sessão/clínica, e reconstrução exata para visualização e exportações. Testar offline, permissões, documentos protegidos e versões antigas do PWA.
3. Criar bucket privado com limites explícitos, credencial de operador separada e políticas aprovadas; testar cópia apenas, sem remover o original. Nunca reutilizar credenciais públicas ou registrar caminhos clínicos em logs.
4. Garantir compatibilidade de todas as escritas, inclusive aplicativos desatualizados, edições e exclusões legítimas, sincronização concorrente e revisão clínica. Só então considerar remoção controlada do base64 (por lote), com reversão testada e backup verificado.
5. Medir espaço físico e crescimento: retirar o conteúdo de uma linha libera espaço para reutilização pelo PostgreSQL, mas não garante redução imediata de tamanho medido do banco. Não rodar VACUUM FULL ou reescrita de tabela em produção sem capacidade, janela e validação.

A triagem SQL preliminar deve retornar somente agregados ao operador autorizado; não é estimativa garantida de redução física nem validação byte a byte. Formatos não suportados, assinaturas, hashes divergentes e arquivos maiores ficam intactos. Não publique resultados de produção neste repositório.

## Contrato de leitura e revisão (candidato isolado)

O ensaio de protocolo usa PostgREST real na instância descartável: `clinic_load_start` informa a capacidade `attachment_read_protocol: 1`; somente o leitor que solicita explicitamente `clinic_row_chunk_external_v1` recebe a referência de nível superior emitida pelo registro privado. O download continua condicionado ao acesso Storage, ao hash, ao tamanho e ao contexto da conta/clínica. A chamada antiga `clinic_row_chunk` e o exportador legado `clinic_load` recusam os dados parcializados, não informam falsamente que o arquivo está ausente. Os caminhos de metadados, outros RPCs e todas as escritas devem ser revisados antes da implantação. Transição e reversão da fixture bloqueiam a revisão da clínica antes da linha; cada mudança aprovada incrementa a revisão na mesma transação. Leituras com revisão antiga são recusadas.

Este arquivo SQL é um candidato de contrato, não autorização de implantação. O cliente precisa negociar a capacidade no carregamento e selecionar o endpoint explicitamente; sem capacidade, usa o protocolo atual. Não ativar o servidor ou mover dados reais antes da verificação de recuperação, da compatibilidade de todos os clientes, das escritas e da exportação administrativa.

## Backups individuais e anexos externos

O backup individual atual (JSON v1) exporta linhas de banco por clínica e
**exclui binários do Storage**. O backup global preserva banco e Storage em
artefatos criptografados separados. O candidato
`scripts/attachment_clinic_backup_candidate.py` testa a reconstrução de URI
original e o escopo de uma clínica para o futuro formato de recuperação.
Recebe linhas, referências completas e inventário obtidos de uma mesma
transação consistente; não consulta o projeto, não publica arquivos e não
altera dados. Verifica caminho, versão, tamanho, integridade SHA-256 e
identidade do arquivo; recusa documentos protegidos e objetos inválidos.
O mapa em memória é limitado a 64 MiB e recusa volumes maiores. O novo formato experimental v2 em fluxo mantém somente um objeto limitado de cada vez, testa uma clínica sintética acima de 64 MiB e valida escopo, contagem, hash de todo o fluxo e cada URI contra o inventário independente. A criptografia age escreve diretamente a um arquivo temporário cifrado e só publica após revalidar o snapshot; não cria arquivo completo em claro.

Antes de ativar anexos externos, integrar o formato v2 em fluxo ao backup individual agendado, verificar
completude e consistência contra o inventário final, criptografar e testar
restauração em instância isolada. Não tratar o candidato ou o JSON v1 como
backup individual completo do Storage. Não introduzir credenciais de
produção no ensaio nem aplicar os arquivos diagnósticos como migrations.

O ensaio de fluxo não altera o JSON v1 atual nem é restauração completa do projeto. A leitura verificadora não grava registros clínicos; o operador deve usar o inventário independente e autenticar a saída do age até o EOF.

## Contrato de integração com a rotina individual (antes da ativação)

O registro futuro de produção é explicitamente `private.attachment_externalization`,
com as mesmas colunas do candidato isolado. A rotina individual detecta esse
registro somente quando existir, exige que esteja no inventário por clínica e
recusa a presença de um registro sintético. Com referências externas, gera um
companheiro `clinic-<id>.attachments.age` autenticado por age, mantendo o
JSON v1 compatível, com declaração de formato, nome, contagem e hash das
referências. Reconsulta o registro e as versões/metadados do Storage em
transação somente leitura antes de publicar o companheiro. O JSON passa a ser
serializado diretamente para age, sem arquivo JSON em claro no disco.
A rotina não cria a tabela nem move dados. Sem registro externo, gera os
mesmos backups individuais de banco. A chave do Storage só é usada quando há
referências, e não é transmitida ao processo age.

A verificação local do par individual usa
`python scripts/verify_clinic_attachment_pair.py --identity <arquivo-local> --database <json.age> --attachments <attachments.age>`.
Nunca envie a identidade ao GitHub ou ao chat. Esta verificação não executa
restauração clínica. Outras categorias de Storage continuam cobertas pelo
backup global. A transição de produção permanece condicionada a uma
restauração real aprovada e a procedimentos de edição/exclusão e reversão
segura; nenhum procedimento sintético é migration.
