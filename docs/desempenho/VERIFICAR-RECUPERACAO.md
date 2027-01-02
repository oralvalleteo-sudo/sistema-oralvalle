# Verificar os backups reais localmente

**Não envie a chave privada age ao GitHub, ao chat ou a terceiros.** O script não usa credenciais do Supabase nem abre conexões com produção.

1. No GitHub Actions, abra a mesma execução bem-sucedida do backup e baixe os dois artefatos: `supabase-backup-<run_id>` e `supabase-storage-backup-<run_id>`. Extraia os ZIPs sem descriptografar os arquivos.
2. No computador administrado pelo titular, tenha Python 3.12, age e Docker com contêineres Linux. Baixe previamente a imagem com `docker pull postgres:17`.
3. Com este repositório local, execute (substitua apenas os caminhos):
   
   ```powershell
   python scripts/verify_recovery_pair.py --identity "C:\seguro\backup.key" --database "C:\backup\oralvalle.dump.age" --storage "C:\backup\nexodent-storage.tar.age"
   ```
   
   A identidade age deve ser a chave privada correspondente ao destinatário que criptografou os dois backups. O banco é decodificado em um contêiner sem rede, com até 2 GiB de tmpfs, sem salvar SQL no disco do host; o Storage é autenticado e conferido em fluxo. O computador deve ter memória suficiente. O arquivo de identidade nunca é montado no contêiner. O processo verifica as duas saídas da descriptografia e falha se qualquer etapa não concluir.
4. Guarde apenas o resultado textual (não encaminhe os arquivos). Confira que ambos vieram da mesma execução: o utilitário não autentica a associação entre artefatos.

A aprovação verifica a integridade dos arquivos e a leitura do dump. A restauração integral do projeto requer um ambiente Supabase isolado compatível com extensões, funções, Auth e Storage. O workflow de ensaio reconstrói um banco **sintético** de duas clínicas e testa rejeição de arquivo truncado; não substitui a restauração integral de produção. Não migre nem remova anexos reais até esse portão adicional ser aprovado.
