# Verificação — Quadro PT-BR

## Atualização 1.4.0 — OCR mangá, fundo e atalho

- OCR: recortes sobrepostos limitados, coordenadas restauradas, ordem vertical japonesa e deduplicação de leituras conflitantes da mesma região; testes preservam SFX repetidos em posições diferentes. Usa modelos existentes, sem benchmark de acurácia em mangá real.
- Reconstrução: máscara de tinta e patches locais testados em gradiente/retícula com preservação de bordas e pixels externos. Limites de área verificados antes de ler/copiar pixels. É reparo tradicional experimental, sem modelo neural.
- Atalho Ctrl+Shift+Y editável via comandos do Firefox, com fallback de teclado confiável na página principal, sem disparo por eventos fabricados ou campos de digitação. Imagem escolhida pela área visível.
- Firefox real: atalho alterado para Alt+Shift+Q iniciou a tradução na aba ativa; perfil aprimorado e inpaint completaram OCR/tradução reais de fixture sintética em inglês, seleção conjunta e leitor persistente. Não comprova perfeição de japonês estilizado/SFX ou restauração de arte complexa.
- Revisão corrigiu alocação excessiva em páginas grandes e deduplicação que concatenava textos quase iguais sobrepostos.


## Atualização 1.3.1 — leitor acessível e fonte próxima da original

- Verificação final: `npm test` 65/65, sintaxe dos arquivos alterados válida, lint zero erros/zero notices e 15 avisos herdados. Firefox com o ZIP completo confirmou tradução individual das duas páginas seguida de seleção conjunta, abertura do leitor em ordem e persistência após fechar origem/recarregar.

- Reproduções corrigidas: selecionar páginas traduzidas individualmente não preparava lote, e o estado enviado ao popup incluía as imagens completas. Seleção agora sincroniza lote; o botão fica visível e desabilitado com motivo até completar. Estado usa miniaturas JPEG de até 160×240 e metadados; exportação preserva as imagens completas. Há teste com duas imagens de mais de 2 MB cujo estado permanece abaixo de 100 KB.
- Tipografia: metadados das linhas OCR preservados e escalonados/offsets corrigidos; estimativa considera altura de tinta/medidas da fonte e avanço do texto; cap na escala original, redução para traduções longas e reparo limitado à geometria. Cache invalidado com assinatura `quadro-renderer-v2`.
- Teste Firefox de tipografia com métricas reais de canvas/DOM: original 12 px, estimativa ~12 px, tradução curta ~11,98 px, longa ~9,55 px. Áreas do texto/fundo não expandiram o balão da fixture. Artefatos em `artifacts/typography-browser.png` e relatório gerado pelo teste do agente.
- A precisão ainda depende do OCR e da região fornecida pelo detector, especialmente em japonês vertical/YOLO. A família da fonte original não é descoberta automaticamente.
- Revisão independente não encontrou novos bugs importantes confirmados nos fluxos alterados.


## Atualização 1.3.0 — leitor em outra guia

- `npm test`: 52 testes passando. Novas verificações: mínimo duas imagens, todas concluídas, ordem do documento, falha parcial e retry, opção visível ao reabrir popup, persistência por página, autorização da aba de origem, rejeição de SVG/URLs remotas, leitura ausente, navegação, progresso, exclusão e cópias canceladas quando ocorre retradução durante a publicação.
- `node scripts/firefox-reader-smoke.cjs`: Firefox real, ZIP completo instalado em perfil temporário, OCR real de duas imagens sintéticas e tradução MyMemory real. Seleção invertida preservou ordem do site. A guia local abriu somente após sucesso do lote; sobreviveu ao fechamento da origem, recarregou as duas páginas e restaurou a posição na página 2.
- Leitor validado visualmente em `artifacts/reader.png`; resumo do smoke em `artifacts/reader-smoke-result.json`.
- Revisão independente encontrou corrida de retradução durante a cópia e reabertura após exclusão; corrigidas com revisão do lote, aborto de sessão obsoleta e recriação na mesma tentativa.
- Conforme resposta explícita do usuário, modo atual de tradução mantido. Nenhum Ollama/LM Studio foi instalado e nenhuma chave real foi usada nesses testes.


## Atualização 1.2.0 — APIs e botão direito

- Verificação final: 34 testes passaram, oito scripts passaram em `node --check`; lint com zero erros, zero notices e 15 avisos herdados. O ZIP final foi gerado e seus nove arquivos críticos comparados por SHA-256 com os fontes atuais.

- Correção de contexto com reprodução da falha antiga no Firefox: `info.srcUrl` do placeholder não correspondia à URL lazy do inventário. A seleção agora usa o elemento exato (API menus, evento contextmenu e aliases), inclusive em imagens duplicadas e frames. Resultado e erro aparecem na página; falhas de entrega aparecem no badge/título da extensão.
- `node scripts/firefox-context-smoke.cjs`: clique no menu nativo do Firefox, tradução simulada de imagem lazy/duplicada e erro simulado. Usa extensão temporária mínima com os blocos reais do código, não um serviço OCR real. `--legacy` reproduz a falha anterior.
- Perfis OpenRouter grátis, Groq e Gemini; credenciais separadas e locais, atualização de catálogos sob solicitação. OpenRouter filtra modelos de texto `:free` e o roteador `openrouter/free`. Outros provedores podem listar modelos pagos, conforme a conta.
- NVIDIA: modelo padrão antigo aposentado, substituto `google/gemma-3-12b-it` conferido na API pública; migração específica do padrão aposentado no início da extensão. Erros 410/404/401/403/429/402 agora orientam o usuário sem exibir o rótulo incorreto OpenAI para toda API.
- `node scripts/nvidia-smoke.cjs` passou com o ZIP 1.2.0: configurações NVIDIA, Groq, Gemini e OpenRouter salvas em perfil Firefox separado com chaves fictícias. Catálogos NVIDIA e OpenRouter consultados de verdade, sem chave; os modelos sugeridos estavam presentes. Nenhuma chamada autenticada de tradução foi feita com chaves reais desses serviços.
- A chave colada no chat não foi utilizada nem incluída no projeto. A rotação precisa ser feita pelo titular na NVIDIA.
- Revisão independente corrigiu preservação explícita de API personalizada e isolamento do atalho de captura ao frame principal.


## Atualização 1.1.0 — NVIDIA NIM

- `npm test`: 19 testes passando, incluindo preenchimento NVIDIA, salvamento local, migração por endpoint, preservação de modelo editado e separação de rascunhos/chaves entre provedores.
- URL e identificador do modelo conferidos na documentação oficial: https://docs.api.nvidia.com/nim/reference/llm-apis e https://build.nvidia.com/meta/llama-3_3-70b-instruct.
- Nenhuma chave real de NVIDIA foi fornecida; não foi feita chamada autenticada ao serviço. O teste de tela usa chave fictícia e perfil temporário do Firefox.
- `node scripts/nvidia-smoke.cjs`: pacote 1.1.0 instalado em Firefox temporário, seleção NVIDIA, preenchimento de URL/modelo e salvamento local verificados. Tela em `artifacts/nvidia-options.png`.
- Lint: zero erros, 15 avisos herdados. Hashes de manifesto e arquivos de opções no ZIP conferem com os arquivos finais.

## Base 1.0.0

- `npm test`: 16 testes passando (contratos de tradução, cache, concorrência, lista de modelos, galeria, restauração responsiva, fila, inicialização, modo IA e respostas incompletas).
- `node --check`: seis scripts próprios/integrados sem erros de sintaxe.
- `web-ext lint`: zero erros e zero notices. Permanecem 15 avisos relacionados a CSP/eval do OCR e operações HTML/bibliotecas herdadas. Isso não equivale a aprovação da Mozilla; o pacote é temporário e não assinado.
- `web-ext build`: ZIP gerado com o manifesto na raiz e modelos incluídos.
- Firefox real, perfil temporário separado: OCR de imagem sintética com HELLO WORLD / HOW ARE YOU, tradução grátis real para Olá, mundo! / TUDO BEM?, substituição de PNG no site, restauração, contexto encaminhado à fila e reaproveitamento de cache.
- Preview visual: assets reais do popup com estado capturado do teste da extensão; seleção habilita o botão de tradução. Imagens em `artifacts/popup.png` e `artifacts/translated-page.png`.

Não foi feita avaliação de mangá japonês real, benchmark de velocidade, nem chamada a provedor de IA pago com chave real. O caminho IA foi verificado com respostas controladas nos testes de integração. Não houve publicação ou instalação permanente no perfil pessoal do usuário.

A revisão independente encontrou e levou à correção de fila parada ao reenfileirar, inicialização sem aguardar preferências, contexto fora da fila e assinatura de cache sem configuração do detector. A ponte pública de download de modelos foi limitada ao repositório conhecido usado pela base.
