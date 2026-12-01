# Quadro — HQs em PT-BR

Extensão Firefox adaptada do ImageTrans: traduz mangás, HQs e tirinhas no próprio site, substituindo as imagens. Tem menu do botão direito e galeria no popup, seleção em lote, fila, original/traduzido, cache local e dois modos de tradução.

## Instalar para usar agora

1. Abra o Firefox 142 ou superior e entre em `about:debugging#/runtime/this-firefox`.
2. Clique em **Carregar extensão temporária…**.
3. Escolha `extensao/manifest.json` nesta pasta. Também é possível escolher o pacote ZIP em `dist`.
4. Fixe o Quadro na barra de extensões e **recarregue a página do site** que deseja ler.
5. Abra as configurações do Quadro e escolha o **idioma original**: japonês para mangá, inglês para HQ em inglês etc. O destino sempre é PT-BR.

Essa instalação temporária dura até reiniciar o Firefox. O pacote não está assinado pela Mozilla: instalar permanentemente no Firefox comum exige assinatura/publicação. Não precisa desativar proteções do navegador para testar temporariamente.

## Traduzir

### OCR de mangá e reconstrução de fundo — versão 1.4

Em **Configurações → Qualidade e velocidade**, escolha **Mangá detalhado** para dar mais atenção ao texto pequeno e à organização das colunas japonesas. A análise em recortes sobrepostos preserva detalhe em páginas grandes e remove resultados duplicados nas interseções. Esse perfil pode consumir mais tempo e memória que Equilibrado. Letras estilizadas e efeitos sonoros ainda podem exigir revisão.

Em **Limpeza do texto original**, escolha **Reconstruir fundo · experimental** para reparar a tinta reconhecida usando pixels próximos da própria imagem. O processamento é local e preserva pixels fora da máscara de reparo. Não é um modelo neural de restauração; desenhos complexos, retículas e texto encostado em bordas podem deixar artefatos. Os modos Balões brancos, Cor do fundo e Sobrepor sem limpar continuam disponíveis.

Depois de alterar o perfil ou a limpeza, salve, recarregue o site e traduza novamente para comparar os resultados.

**Atalho de tradução:** `Ctrl+Shift+Y` traduz a imagem com maior área visível na tela. Role até a página desejada e pressione a combinação, sem abrir menus. Em Configurações, altere o campo **Atalho para traduzir a imagem visível** e clique em **Salvar atalho**; o Firefox valida a combinação. O atalho opera no documento principal; imagens dentro de outro frame continuam acessíveis pelo menu de contexto nesse frame.

### Ler várias páginas em outra guia — versão 1.3

1. Abra o menu do Quadro no site e selecione **duas ou mais imagens**.
2. Clique em **Traduzir selecionadas**. Pode fechar o popup enquanto a aba do site continuar aberta.
3. O botão **Ler N páginas em outra guia** aparece ao selecionar várias páginas e fica habilitado quando **todas** terminarem com sucesso. Páginas já traduzidas individualmente também podem ser selecionadas para ler juntas, sem precisar traduzi-las novamente. Reabra o popup se necessário; o lote continua lembrado na aba.
4. Clique no botão. O Quadro salva uma cópia local das páginas traduzidas e abre seu leitor, na ordem em que elas aparecem no site.

Se alguma página falhar, o botão mostra o lote, mas continua desabilitado e informa o motivo. Tente novamente apenas as páginas com erro; elas podem completar o lote original. Uma única imagem não oferece essa opção. Selecionar imagens ainda não traduzidas permite ver o botão, mas é preciso traduzi-las para habilitá-lo.

Na versão 1.3.1, o popup recebe miniaturas pequenas em vez das imagens traduzidas completas, para manter a consulta de progresso leve em capítulos com várias páginas. A cópia para o leitor continua usando as imagens completas.

### Tamanho do texto da HQ

A versão 1.3.1 usa as linhas originais detectadas pelo OCR para estimar o tamanho da fonte e limita a tradução a essa escala. Se o português precisar de mais espaço, a fonte diminui; o tamanho mínimo configurado não força mais texto ou fundo para fora da região detectada. A família exata da fonte original não é identificada automaticamente, e a estimativa depende da precisão do OCR. Depois de atualizar a extensão, **recarregue o site e traduza novamente** para aplicar esse ajuste; traduções em cache anteriores usam uma assinatura de renderização diferente.

O leitor possui modos **Contínua** e **Por página**, controle de largura, contador, atalhos ←/→ e progresso salvo. Depois de aberto, pode fechar o site original e recarregar a guia do leitor. As cópias ficam no perfil do Firefox, inclusive quando o cache opcional de tradução está desativado: abrir o leitor é a ação que pede essa cópia. **Excluir leitura**, no leitor, remove essa cópia; as imagens do site não são apagadas. Nada dessa leitura é hospedado externamente.

O motor de tradução foi mantido como solicitado. OCR local e MyMemory/API continuam iguais; esta atualização acrescenta a guia de leitura e não instala servidor ou modelo de IA offline.

### Ações no site

- **Botão direito na imagem → Traduzir imagem para PT-BR · Quadro**. A tradução aparece no mesmo lugar do site. O andamento e eventuais falhas aparecem na galeria; uma mensagem na página informa quando começa ou falha.
- **Clique no ícone do Quadro**: veja as miniaturas, selecione uma ou várias e clique em **Traduzir selecionadas**. Pode fechar o popup: a fila continua enquanto a aba estiver aberta.
- **Original** restaura as imagens selecionadas, incluindo `srcset` e `<picture>`. O menu do botão direito também permite alternar original/tradução.
- **Parar fila** remove as próximas tarefas; a tradução que já começou termina. Não feche/recarregue a aba durante uma tradução.
- **↗ no cartão** localiza a imagem no site. **↻** atualiza o inventário. Se não aparecer a imagem desejada, role o site para carregá-la e experimente **Todas as imagens**.

## Grátis e IA

**Grátis:** usa PaddleOCR no computador e MyMemory para traduzir os textos. Não exige chave. Está sujeito a limites do serviço e a qualidade varia, principalmente em trocadilhos, japonês e falas ambíguas. Se o limite for atingido, a imagem original é preservada e o cartão mostra o erro.

**IA:** em Configurações, escolha IA e preencha URL base, chave e modelo do seu provedor compatível com `/chat/completions`. Não inclua esse caminho no final da URL. Uma assinatura de aplicativo de chat não substitui a chave de API do provedor. A extensão envia todos os balões da imagem juntos e instrui a IA a adaptar as falas para português brasileiro. Modelos e serviços podem cobrar por uso; nenhuma credencial vem embutida.

**NVIDIA NIM:** em Configurações → Motor de tradução, escolha **IA**; em **Provedor de IA**, escolha **NVIDIA NIM**. A URL `https://integrate.api.nvidia.com/v1` e o modelo sugerido `google/gemma-3-12b-it` são preenchidos automaticamente. Cole sua chave do [NVIDIA API Catalog](https://build.nvidia.com), altere o modelo se desejar e salve. **Atualizar modelos** consulta a lista atual da API sem enviar sua chave. O antigo padrão Llama 3.3, desativado na NVIDIA, é migrado ao iniciar a extensão. Modelos podem sair do catálogo; HTTP 410 agora explica como trocar.

### Mais provedores de IA na versão 1.2

| Provedor | Padrão sugerido | Chave e condições |
|---|---|---|
| OpenRouter · grátis | `openrouter/free` | [Criar chave](https://openrouter.ai/settings/keys). O roteador usa modelos grátis disponíveis. A lista mostra somente modelos de texto `:free` com preço de entrada/saída zero. |
| Groq | `openai/gpt-oss-20b` | [Criar chave](https://console.groq.com/keys). Plano grátis com cotas; confirme elegibilidade e limites na sua conta. |
| Google Gemini | `gemini-3.8-flash` | [Criar chave](https://aistudio.google.com/apikey). Cota grátis para contas/regiões/modelos elegíveis; o catálogo também pode incluir modelos pagos. |
| NVIDIA NIM | `google/gemma-3-12b-it` | [NVIDIA API Catalog](https://build.nvidia.com). Disponibilidade e créditos conforme sua conta. |

Selecione o provedor, cole a chave, clique em **Atualizar modelos** se quiser escolher outra opção e salve. Para Groq e Gemini, o catálogo precisa da chave do próprio provedor. As chaves e modelos de cada perfil são guardados separadamente em `storage.local`, sem sincronização. Nada é copiado automaticamente de um provedor para outro. Na API personalizada, você continua podendo configurar outros serviços e modelos compatíveis.

Nenhum plano externo é garantido gratuito para sempre. Os padrões foram conferidos nas fontes oficiais e/ou nos catálogos públicos durante esta atualização. Consulte [OpenRouter grátis](https://openrouter.ai/openrouter/free), [limites Groq](https://console.groq.com/docs/rate-limits) e [preços Gemini](https://ai.google.dev/gemini-api/docs/pricing). O OCR continua local; chamadas de tradução para essas APIs são online. Trocar de provedor é manual: a extensão não envia seus textos a outro serviço como fallback sem você escolher.

**Equilibrado:** OCR com os modelos da base. **Qualidade:** adiciona detector de mangá para japonês e pode demorar mais. No Firefox o caminho de compatibilidade usa CPU/WASM; a opção GPU é herdada da base e atualmente também usa esse caminho no Firefox. A primeira inicialização é mais demorada; coreano e alguns idiomas podem baixar modelos adicionais. Cache e modelos são locais ao perfil.

## Limites práticos

O Quadro cobre e redesenha as regiões de texto identificadas; não reconstrói artisticamente o fundo. Balões muito pequenos, texto vertical complexo, fontes decoradas e páginas longas podem precisar de mais tempo e revisão. Não há garantia de latência fixa ou tradução perfeita.

A galeria lista elementos `<img>` no documento principal, incluindo imagens lazy com atributos comuns. Não lista desenhos internos de canvas, imagens CSS ou conteúdo de iframes de outro documento. Páginas internas do Firefox, a loja de complementos e outros sites protegidos bloqueiam extensões. Sites podem usar políticas ou scripts que dificultem a captura/substituição; mensagens de erro ficam na galeria.

As chaves e preferências usam `storage.local`, sem sincronização. O OCR é local; os textos saem para o serviço escolhido somente quando você pede uma tradução. Cache de imagens/traduções pode ser desativado ou limpo nas configurações.

## Desenvolvimento e verificações

```
npm ci
npm test
npm run lint:extension
npx web-ext build --source-dir extensao --artifacts-dir dist --overwrite-dest
node scripts/firefox-smoke.cjs
node scripts/firefox-reader-smoke.cjs
```

O smoke test exige Firefox no caminho padrão do Windows. Selenium usa um perfil temporário separado e instala o pacote de `dist` apenas nele. O teste reconhece uma imagem sintética em inglês, usa MyMemory de verdade e verifica substituição, restauração, cache e ação de contexto. Não comprova qualidade de tradução de um mangá real. Os testes automatizados de IA validam contratos e erros; avaliação de um provedor real exige uma chave configurada pelo usuário.

Código de referência intacto em `referencia/`. Proveniência e dependências em `extensao/THIRD_PARTY_NOTICES.md`.
