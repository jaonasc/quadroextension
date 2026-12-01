# Quadro — traduza HQs e mangás para PT-BR

Extensão para Firefox que reconhece textos em imagens, traduz as falas e escreve a tradução diretamente na página. Feita para ler mangás, HQs, tirinhas e webtoons com menos interrupções.

## O que ela faz

- Tradução pelo botão direito da imagem ou pela galeria da extensão.
- Seleção de várias páginas com fila de tradução e acompanhamento de erros.
- Leitor do Quadro em outra guia para lotes com duas ou mais páginas traduzidas, com ajuste de largura e progresso salvo.
- OCR no computador, reconhecimento de texto japonês e ajuste do tamanho da fonte à região detectada.
- Perfil Mangá detalhado para análise por recortes e texto vertical; reconstrução local experimental do fundo nas regiões de texto.
- Tradução grátis com MyMemory ou por IA usando NVIDIA NIM, OpenRouter, Groq, Gemini e APIs compatíveis.
- Cache local e opção de alternar entre a imagem original e a tradução.

## Instalação no Firefox

1. Baixe o repositório pelo botão **Code → Download ZIP** e extraia os arquivos.
2. No Firefox 142 ou superior, abra `about:debugging#/runtime/this-firefox`.
3. Clique em **Carregar extensão temporária** e escolha `extensao/manifest.json`.
4. Recarregue a página que deseja traduzir e escolha o idioma original nas configurações do Quadro.

A instalação temporária é removida quando o Firefox reinicia. Esta versão não está assinada pela Mozilla.

## Como usar

Clique com o botão direito em uma imagem e escolha **Traduzir imagem para PT-BR · Quadro**. Para várias páginas, abra o ícone da extensão, selecione as imagens e clique em **Traduzir selecionadas**. Quando todas terminarem, use **Ler N páginas em outra guia**. Caso alguma falhe, tente novamente a página indicada.

Nas configurações, escolha MyMemory para o modo grátis ou IA para configurar um provedor e sua chave. OpenRouter oferece o modelo `openrouter/free`; disponibilidade, limites e custos dependem da conta e do provedor. As chaves ficam no armazenamento local do perfil do Firefox.

O OCR é local; a tradução envia o texto reconhecido ao serviço escolhido. O leitor salva as páginas traduzidas no perfil do navegador para que continuem disponíveis após fechar a página original. O resultado depende da qualidade da imagem, do OCR e do serviço de tradução; a fonte original é estimada e não identificada exatamente.

## Desenvolvimento

```sh
npm ci
npm test
npm run lint:extension
npx web-ext build --source-dir extensao --artifacts-dir dist --overwrite-dest
```

A pasta `extensao/` contém a extensão. O guia completo está em [LEIA-ME.md](LEIA-ME.md) e as verificações em [VERIFICACAO.md](VERIFICACAO.md).

## Créditos e licença

Adaptado de [ImageTrans Firefox Extension](https://github.com/xulihang/ImageTrans_firefox_extension), de xulihang e colaboradores. Informações sobre a origem do código, modelos e dependências estão em [THIRD_PARTY_NOTICES.md](extensao/THIRD_PARTY_NOTICES.md). Consulte esses avisos antes de redistribuir: o snapshot original Firefox não possui arquivo de licença próprio na raiz.
