# Transferência de anexos: critérios antes da produção

O candidato de transição é **exclusivamente para a instância descartável do CI**. Não é uma migration aplicável ao projeto real. O ensaio usa bytes fictícios: copia sem sobrescrever, verifica a cópia, registra a referência, retira o base64 da linha sintética em uma transação, testa a reconstrução exata com acesso autorizado e restaura o original. O guard temporário rejeita atualização/exclusão por clientes antigos; não é uma política aceitável para uso clínico permanente.

Antes de executar qualquer transição real:

1. Verificar localmente, com a chave privada age sob custódia do titular, a autenticação e consistência do backup real de banco e Storage; restaurar em ambiente isolado. Backup criado com sucesso não prova recuperação.
2. Preparar o leitor da aplicação para referência emitida pelo servidor (não confiar em campos JSON graváveis pelo cliente), download autenticado por RLS, integridade SHA-256, troca de sessão/clínica, e reconstrução exata para visualização e exportações. Testar offline, permissões, documentos protegidos e versões antigas do PWA.
3. Criar bucket privado com limites explícitos, credencial de operador separada e políticas aprovadas; testar cópia apenas, sem remover o original. Nunca reutilizar credenciais públicas ou registrar caminhos clínicos em logs.
4. Garantir compatibilidade de todas as escritas, inclusive aplicativos desatualizados, edições e exclusões legítimas, sincronização concorrente e revisão clínica. Só então considerar remoção controlada do base64 (por lote), com reversão testada e backup verificado.
5. Medir espaço físico e crescimento: retirar o conteúdo de uma linha libera espaço para reutilização pelo PostgreSQL, mas não garante redução imediata de tamanho medido do banco. Não rodar VACUUM FULL ou reescrita de tabela em produção sem capacidade, janela e validação.

A triagem SQL preliminar deve retornar somente agregados ao operador autorizado; não é estimativa garantida de redução física nem validação byte a byte. Formatos não suportados, assinaturas, hashes divergentes e arquivos maiores ficam intactos. Não publique resultados de produção neste repositório.
