# Plano de migração e rollback do banco

## Os dois bancos

| | Antigo | Novo |
| --- | --- | --- |
| Projeto | `gkmidias` (`wzvfpcasoxovlzkhqrhw`) | `GK-MIDIAS-PROD` (`dqortshtztaikzrwrlel`) |
| Região | EUA (us-east-1) | São Paulo (sa-east-1) |
| Usado por | versões no ar hoje | esta entrega |
| Estrutura | 35 tabelas, feitas fora deste repositório | migrações 0001 a 0018 deste repositório |
| Situação | **intacto**, nada foi alterado | criado e validado em 02/12/2026 |

## Backup do banco antigo

Feito antes de criar o novo, em 02/12/2026, em dois arquivos JSON:

- `backup-gkmidias-antigo-estrutura.json`: tabelas, colunas, políticas e funções;
- `backup-gkmidias-antigo-dados.json`: todas as linhas de todas as tabelas.

Os dois ficam **fora do repositório**, na pasta de entrega, porque contêm dados pessoais e a chave Pix. Não suba para o GitHub nem envie por mensagem.

## O que tem no banco antigo

Conferido no backup: os pedidos e agendamentos são de teste; os buckets de arquivos estão vazios. Os dados de configuração que importam (WhatsApp, Instagram, preços) já estão no banco novo pelas migrações, com os valores do Instagram. A chave Pix do banco antigo **não** foi copiada: o Kaique cadastra a chave no Studio (recomendado: chave aleatória em vez do CPF).

**Decisão pendente:** como só há dados de teste, a proposta é **não migrar dados**. Se houver algum pedido real que precise vir, ele é copiado à mão pelo Studio. Nada é migrado sem a sua confirmação.

## Ordem da troca

1. Banco novo pronto e testado (feito).
2. Equipe cadastrada, Auth configurado, chave Pix, e-mail e segredos das Edge Functions (manual de publicação, seção 2).
3. Publicar o Studio e o site no Netlify apontando para o banco novo.
4. Fazer um pedido de teste e cancelá-lo pela GK.
5. Usar o banco novo por pelo menos 30 dias antes de pausar o antigo. **Não apagar** o antigo: pausar no painel do Supabase mantém os dados.

## Rollback

| Situação | O que fazer | Perde algo? |
| --- | --- | --- |
| O site novo tem um problema | Netlify → Deploys → deploy anterior → Publish deploy | Não. O site antigo volta a usar o banco antigo, que continua igual |
| O Studio novo tem um problema | O mesmo, no site do Studio | Não |
| Uma migração futura quebra algo | Restaurar o backup do banco novo ou desfazer a mudança numa migração nova | O que foi feito depois do backup |
| Pedidos reais já entraram no banco novo e é preciso voltar ao site antigo | Antes de voltar, exportar os pedidos do banco novo (Studio ou SQL) e cadastrá-los no sistema antigo | Nada, se exportar antes |

Para recriar o banco novo do zero (por exemplo, numa conta nova): criar o projeto em São Paulo e aplicar os arquivos de `supabase/migrations` em ordem (`supabase db push`). O resultado é idêntico ao atual, sem pedidos.

## Migrações aplicadas no banco novo

| Arquivo | Conteúdo |
| --- | --- |
| 0001_base | equipe, papéis, configurações |
| 0002_schema | catálogo, clientes, pedidos, agenda, pagamentos, entregas, autorizações |
| 0003_functions | orçamento, deslocamento, agenda, pedido, pagamentos, produção |
| 0004_security | RLS e permissões |
| 0005_defaults | configuração inicial e termo em rascunho |
| 0006_public_events | eventos, equipes e campeonatos públicos |
| 0007_media_storage | bucket de fotos |
| 0008_pix_cancelamento_termos | Pix direto, cancelamento em 24 h, aceite dos termos, catálogo do Instagram |
| 0009_conteudo_partidas_atletas | conteúdo editável, partidas, atletas com camisa |
| 0010_seguranca | limite de tentativas, pagamento sem duplicidade |
| 0011_extensoes_supabase | compatibilidade com o esquema `extensions` do Supabase |
| 0012_endurecimento | ajustes do verificador de segurança |
| 0013_fotos_atuais_no_banco | fotos atuais do portfólio e da abertura cadastradas no banco, para o Studio editar |
| 0015_pix_automatico_deslocamento | Pix automático do sinal (na época pelo Mercado Pago, desligado por padrão; substituído pela 0018), prazo de espera, deslocamento ligável (taxa fixa ou por km, CEP de origem), CEP do local no pedido, limpeza automática de reservas vencidas |
| 0016_travel_origin_search_path | Caminho de busca fixo no gatilho do CEP de origem (aviso do verificador) |
| 0017_status_conferencia_pix | Novos status de pagamento `under_review` e `rejected` (só acrescenta valores ao tipo; precisa vir antes da 0018) |
| 0018_pix_direto_conferencia | Pix direto: tipo da chave e validação (CPF, CNPJ, celular, e-mail, aleatória), BR Code no banco, colunas do comprovante e da conferência em `payments`, bucket privado `comprovantes`, `prepare_pix_payment`, `register_payment_proof`, `review_pix_payment`, um pagamento aberto por pedido e tipo, comprovante e identificador únicos. Não apaga nem altera dados existentes. Volta: as colunas novas podem ficar; para desligar, basta desmarcar o Pix na hora no Studio |
| 0014_cms_midia_horario | Gerenciar Site, bucket privado, status das fotos, 2 fotos por pessoa, logo e redes sociais, preço só pelo responsável, jogo repetido e horário lotado, Realtime em pedidos |
