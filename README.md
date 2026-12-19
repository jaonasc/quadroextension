# Quadro — HQs e mangás em português brasileiro

Traduza o texto das imagens e leia as páginas em PT-BR. O projeto oferece duas formas independentes de uso: um aplicativo para imagens baixadas e uma extensão para ler diretamente nos sites.

| | Quadro Desktop | Extensão Firefox |
| --- | --- | --- |
| Versão | 1.4.0 | 1.4.0 |
| Uso | Arrastar ou selecionar arquivos | Botão direito, atalho e galeria do site |
| Leitor | Integrado, com biblioteca persistente | Outra guia para lotes traduzidos |
| Plataforma | Windows 10/11, 64 bits | Firefox 142 ou superior |
| Código | [desktop/](desktop/) | [extensao/](extensao/) |

## Baixar o aplicativo

[**Quadro Desktop para Windows — versão 1.4.0**](https://github.com/jaonasc/quadroextension/releases/tag/v1.4.0)

Baixe `Quadro-Desktop-1.4.0.exe` na seção **Assets** da release. O executável é portátil: não precisa de Firefox nem de Node.js instalado para usar. O botão **Code → Download ZIP** baixa o código-fonte, que precisa ser compilado para gerar o EXE.

## Usar o desktop

1. Abra o EXE, entre em uma pasta ou crie uma nova. Arraste imagens ou capítulos ZIP/CBZ para a janela, ou clique em **Adicionar imagens ou capítulo**.
2. Escolha o idioma original em **Configurações**. O destino é PT-BR.
3. Selecione as páginas e clique em **Traduzir selecionadas**.
4. Pressione **L** para abrir o modo leitura e **F** para tela cheia. A última página fica marcada em cada pasta.
5. Exporte as traduções ou remova páginas pelo **×** e por **Remover selecionadas do Quadro**.

Aceita PNG, JPEG, WebP, GIF e BMP, além de capítulos ZIP e CBZ sem senha. Imagens animadas são processadas como um quadro estático. Os nomes são ordenados numericamente: a página 2 vem antes da 10. A biblioteca permanece disponível entre sessões. A exclusão remove as cópias do Quadro e preserva os arquivos de origem e os arquivos já exportados.

### Limpeza dos balões

A limpeza remove as letras antes de desenhar a tradução, com tratamento para texto pequeno e contornado e proteção do contorno do balão. Há opções de reconstrução local, cor do fundo e branco. Fundos complexos ainda podem deixar marcas.

**Refazer limpeza** reutiliza o original e as falas salvas, por página ou seleção. Funciona sem repetir OCR, sem chamar o tradutor e sem consumir créditos de tradução. Para mudar as falas, use **Traduzir selecionadas** novamente.

[Guia completo do aplicativo](desktop/README.md)

### Importar capítulos ZIP/CBZ

Arraste um ZIP/CBZ ou escolha o arquivo em **Adicionar imagens ou capítulo**. As imagens são importadas localmente, inclusive quando estão em subpastas, sem exigir extração manual. Arquivos auxiliares são ignorados. As páginas recebem o nome do capítulo e mantêm a ordem natural dos caminhos internos: 1, 2, 10.

As cópias ficam salvas na biblioteca e os arquivos de origem são preservados. Páginas inválidas são informadas sem ocultar as páginas válidas importadas. O leitor carrega imagens conforme aparecem na tela e mantém um cache limitado para capítulos grandes.

Use arquivos sem senha, com compressão Deflate ou sem compressão. Limites por capítulo: até 500 imagens, 1 GiB no arquivo e 1 GiB de dados descompactados, com até 128 MiB por imagem.

## Tradução e qualidade

O OCR e a composição rodam no computador. O desktop inclui modelos locais de tradução.

- **Desktop grátis** — O modo local traduz inglês e japonês sem internet. O japonês passa pelo inglês antes do português. Google e MyMemory são opções online sujeitas a limites de uso. Para chinês e coreano, escolha um provedor online.
- **Extensão grátis:** MyMemory.
- **IA com chave:** NVIDIA NIM, OpenRouter, Groq, Gemini e APIs compatíveis com chat OpenAI. Disponibilidade, limites e custos dependem do provedor e da conta.

No desktop, a IA recebe os balões da cena e pode usar as duas últimas páginas concluídas do lote como referência. **Revisar tradução**, ativo por padrão, faz uma chamada adicional para comparar o rascunho com o original. Isso pode aumentar o tempo e o custo; a opção pode ser desativada.

O tratamento do OCR normaliza quebras de linha e preserva palavras e pontuação. Respostas incompletas são rejeitadas. A qualidade depende da resolução, do reconhecimento e do tradutor: não há garantia de precisão em todas as falas. A fonte original é estimada, não identificada exatamente.

## Instalar a extensão no Firefox

1. Baixe e extraia o código do repositório.
2. Abra `about:debugging#/runtime/this-firefox` no Firefox.
3. Clique em **Carregar extensão temporária** e escolha `extensao/manifest.json`.
4. Recarregue o site e configure o idioma original.

Use **Traduzir imagem para PT-BR · Quadro** no botão direito ou abra a galeria pelo ícone da extensão. Há também um atalho editável. Lotes concluídos podem ser lidos em outra guia.

A instalação temporária é removida quando o Firefox reinicia. Esta versão não está assinada pela Mozilla. O aplicativo Windows funciona separadamente.

## Privacidade

- O repositório não inclui perfis pessoais, chaves reais, imagens importadas, traduções de usuários, capturas nem logs de execução.
- O desktop guarda dados em `%APPDATA%\Quadro Desktop`, separado do Firefox. Chaves de API ficam no arquivo local de configurações; não compartilhe esse arquivo.
- A tradução envia o texto reconhecido ao serviço selecionado e, na IA, o contexto limitado das páginas anteriores do lote. A alternativa MyMemory pode receber o texto quando acionada.
- Não há tradução neural totalmente offline embutida. **Refazer limpeza** é local.
- Os testes públicos usam dados sintéticos, credenciais fictícias e servidores locais de teste. Evidências e imagens pessoais de diagnóstico ficam fora do Git.

## Desenvolvimento

Com Git, Node.js e npm instalados:

```powershell
git clone https://github.com/jaonasc/quadroextension.git
cd quadroextension
npm ci
npm --prefix desktop ci
npm --prefix desktop run prepare:engine
npm --prefix desktop start
```

Executar os testes da extensão e do aplicativo:

```powershell
npm test
npm --prefix desktop test
```

Gerar o EXE no Windows:

```powershell
npm --prefix desktop run build
```

A saída fica em `desktop/dist/`. O build copia o motor da extensão para `desktop/engine/`, gerado localmente e não versionado. Dependências, perfis, diagnósticos e pacotes gerados ficam fora do Git.

Para empacotar a extensão:

```powershell
npm run lint:extension
npx web-ext build --source-dir extensao --artifacts-dir dist --overwrite-dest
```

## Créditos e licença

Baseado no [ImageTrans Firefox Extension](https://github.com/xulihang/ImageTrans_firefox_extension), de xulihang e colaboradores, com componentes como PaddleOCR, ONNX Runtime e OpenCV.

Consulte os [avisos de terceiros](extensao/THIRD_PARTY_NOTICES.md). O snapshot original da extensão Firefox não inclui uma licença própria na raiz; este repositório não atribui uma nova licença às dependências ou ao código de terceiros.
