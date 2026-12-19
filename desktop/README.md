# Quadro Desktop

Aplicativo independente para Windows 10/11 de 64 bits. Traduza imagens baixadas para português brasileiro e leia o capítulo no próprio programa. A extensão Firefox continua disponível separadamente na pasta `extensao/`.

## Pastas e leitura na versão 1.4.0

Crie uma pasta em **Minhas pastas** e arraste imagens ou capítulos ZIP/CBZ para a janela. O seletor mostra quantas páginas há em cada pasta. Arquivos antigos aparecem em **Sem pasta**. Para reorganizar a biblioteca, marque as páginas e use **Mover selecionadas**. A leitura, a tradução em lote e a exportação usam a pasta aberta. Excluir uma pasta devolve seu conteúdo a **Sem pasta**. Os nomes e vínculos das pastas ficam no perfil local do aplicativo.

Use **Refazer limpeza** para atualizar páginas antigas a partir dos originais. O aplicativo procura o interior do balão, agrupa falas sobrepostas e ajusta as linhas ao espaço disponível. Em fundos complexos, a cobertura pode ocultar detalhes do desenho. Falas muito longas ainda podem ficar pequenas. Para ler em tamanho maior, abra **Ler falas ampliadas** abaixo da página traduzida. Essa transcrição fica no leitor e não é impressa na exportação.

## Modo leitura no notebook

Abra uma pasta, escolha a primeira página que quer ler e clique em **Modo leitura** na barra inferior ou pressione **L**. A barra lateral e as ferramentas de tradução ficam ocultas. O leitor lembra a última página de cada pasta e o ajuste de tamanho usado. O modo fica disponível quando o processamento em lote termina.

| Tecla | Ação |
| --- | --- |
| L ou Esc | Voltar à pasta |
| F | Alternar tela cheia |
| 1 / 2 / 3 | Página inteira / Conforto / Ajustar largura |
| + / − | Aumentar ou reduzir o zoom |
| ← / → | Página anterior ou seguinte |
| Espaço ou Page Down | Descer uma tela e, no fim da página, avançar |
| Shift + Espaço ou Page Up | Voltar uma tela |

Em **Contínuo**, role com o touchpad para ler o capítulo. Clique duas vezes na imagem para alternar entre a página inteira e a largura disponível.

## Abrir e usar

1. Abra **Quadro-Desktop-1.4.0.exe**, na pasta `desktop/dist/`. É portátil: não precisa instalar Node.js, Firefox nem carregar extensão temporária.
2. Arraste as imagens para a janela ou clique em **Adicionar imagens**. Formatos aceitos: PNG, JPEG, WebP, GIF e BMP. Em imagens animadas, o processamento usa um quadro estático.
3. Em **Configurações**, escolha o idioma original. O destino é português brasileiro.
4. Selecione as páginas e clique em **Traduzir selecionadas**. A ordem dos nomes é numérica: página 2 vem antes da página 10.
5. Leia em **Página** ou **Contínuo**. Alterne **Original / Traduzida**, ajuste o zoom e use as setas do teclado para navegar.
6. **Exportar traduzidas** salva cópias das páginas selecionadas que já terminaram. Se nenhuma tradução estiver selecionada, exporta todas as prontas. O arquivo original não é sobrescrito.
7. Use **×** na página para removê-la ou **Remover selecionadas do Quadro** para excluir várias da biblioteca. As cópias e traduções do aplicativo são removidas; os arquivos baixados de origem e as imagens já exportadas são preservados.

**Parar após esta** termina a página atual e interrompe o restante da fila. Páginas com erro podem ser selecionadas e traduzidas novamente. Se não houver texto detectado, a imagem original é mantida e a fila mostra esse aviso.

## Importar capítulos ZIP e CBZ

Arraste um arquivo `.zip` ou `.cbz` para a janela, ou selecione-o em **Adicionar imagens ou capítulo**. O arquivo deve conter imagens PNG, JPEG, WebP, GIF ou BMP; pastas internas são aceitas. A importação roda localmente e não envia o capítulo para serviços online.

As páginas são organizadas pela ordem natural do caminho dentro do arquivo. Os nomes exibidos incluem o capítulo e a pasta para distinguir páginas com o mesmo nome. Ao importar novamente um capítulo com o mesmo nome, o grupo recebe um sufixo numérico. A ordem é preservada quando o aplicativo abre novamente.

São importadas cópias das imagens para a biblioteca; o ZIP/CBZ original é preservado. Diretórios, arquivos ocultos de sistema e arquivos auxiliares como `ComicInfo.xml` são ignorados. Cada página tem o conteúdo e a integridade ZIP verificados; páginas inválidas geram um aviso, mantendo as demais páginas importadas.

Arquivos protegidos por senha não são suportados. Use Deflate ou armazenamento sem compressão. Os limites por arquivo são 500 imagens, 1 GiB de arquivo comprimido e 1 GiB descompactado, com no máximo 128 MiB por imagem e 10.000 entradas de diretório. As miniaturas e o leitor carregam imagens sob demanda, com até duas tarefas de imagem e um cache limitado, em vez de manter o capítulo inteiro na memória.

## Tradução e qualidade

O app reutiliza uma cópia do OCR PaddleOCR, modelos ONNX, regras para mangá, reconstrução de fundo e renderizador da extensão. O motor é copiado durante o build; o código da extensão não é alterado pelo aplicativo.

- **Grátis** — Local é o padrão para inglês e japonês. Os modelos acompanham o executável e funcionam sem internet. A tradução de japonês passa pelo inglês, o que pode alterar nuances. Para chinês e coreano, selecione um provedor online. Google e MyMemory recebem as falas e podem limitar o uso. Em inglês e japonês, uma falha desses serviços aciona a tradução local. A versão nova preserva as configurações salvas. Para usar apenas o computador, selecione **Configurações → Gratuita → Local**.
- **IA com chave:** NVIDIA NIM, OpenRouter, Groq, Gemini ou uma API compatível com chat OpenAI. A tradução envia todos os balões reconhecidos da página como uma cena, usando a política de tradução do aplicativo e suas instruções configuradas.
- **Qualidade da IA:** a política nova prioriza sentido, negações, perguntas, nomes e linguagem brasileira natural. Usa as últimas duas páginas concluídas do lote como referência, sem reenviá-las para tradução; o contexto é limitado e descartado ao começar outro lote. Instruções personalizadas existentes são preservadas.
- **Revisar tradução:** ativo por padrão, executa uma segunda chamada para comparar o rascunho com os originais e corrigir omissões, acréscimos e frases artificiais. A revisão aumenta tempo e pode aumentar custo conforme o provedor. Desmarque para usar uma chamada por página. Se a revisão falhar ou vier incompleta, a página não é publicada como revisada.
- **Atualizar modelos:** consulta o provedor para escolher modelos disponíveis. Disponibilidade, gratuidade e limites dependem do serviço e da sua conta.
- **Manga OCR:** perfil detalhado para textos pequenos e japonês vertical. Pode demorar mais que o perfil normal.
- **Reconstruir imagem:** tratamento local experimental da região apagada. Texturas complexas podem deixar marcas; a opção de fundo branco costuma servir melhor para balões brancos.

Na versão 1.0.1, a reconstrução passou a limpar as regiões de texto em balões uniformes, incluindo as bordas claras das letras, amostrando a cor do próprio fundo e protegendo traços conectados ao contorno. Fundos com textura continuam usando a reconstrução local.

A versão 1.1.1 corrige o caso de letras pequenas, contornadas e muito juntas: identifica o fundo conectado do balão usando o parágrafo inteiro, reconstrói sua área interna e remove as letras antes de desenhar a tradução. O contorno e as reentrâncias largas do desenho são protegidos. A correção é aplicada nos modos Reconstruir imagem, Cor do fundo e Branco; Sem apagar o original continua preservando o texto por escolha explícita.

Em páginas já traduzidas, abra o novo EXE e use **Refazer limpeza** para aplicar essa correção com as falas salvas. Não precisa chamar o tradutor novamente. Os testes públicos usam balões sintéticos gerados em JavaScript; não dependem de imagens pessoais. Os diagnósticos locais ficam na pasta ignorada `artifacts/`.

### Refazer apenas a limpeza

Na versão 1.0.2, use **Refazer limpeza** na própria página ou selecione páginas já traduzidas e use o botão da barra superior. O Quadro lê os balões e as falas que já salvou, limpa novamente a imagem original e reaplica exatamente a mesma tradução. Não executa OCR nem chama APIs; funciona sem internet e sem usar créditos de tradução.

A ação utiliza o modo atual de **Reconstrução do fundo** nas configurações. Para comparar resultados, escolha Reconstruir imagem, Cor do fundo ou Branco e refaça a limpeza. O modo Sem apagar o original precisa ser trocado antes. Páginas ainda não traduzidas são ignoradas. **Parar após esta** também funciona nesse lote.

As traduções salvas por versões anteriores podem ser reaproveitadas. Se o arquivo de metadados estiver ausente ou danificado, o app informa o motivo e preserva a imagem traduzida; nunca inicia uma nova tradução automaticamente. Nesse caso específico, traduza a página novamente para recuperar os balões salvos. Se a nova limpeza ou gravação falhar, o resultado anterior é mantido.

O OCR e a composição da imagem rodam localmente. A tradução grátis e as APIs precisam de internet e recebem o texto reconhecido. Os modelos principais de OCR, inclusive japonês e inglês, acompanham o EXE; alguns idiomas adicionais podem baixar modelos no primeiro uso. Não há tradução neural completamente offline embutida.

O ajuste das letras usa as medidas do texto detectado para limitar o tamanho. Não identifica exatamente a fonte original. A qualidade depende da resolução da página, do reconhecimento e do tradutor escolhido.

Na versão 1.1.0, quebras de linha do OCR são normalizadas antes da tradução, preservando palavras, nomes com hífen e a pontuação japonesa. Balões vazios não são enviados à IA como falas a inventar. Caracteres de substituição ilegíveis no OCR causam um erro explícito em vez de uma tradução adivinhada. Respostas truncadas e quantidades incorretas de balões também são rejeitadas. Essas verificações não são uma garantia de precisão semântica: releia falas ambíguas e use a comparação com o original.

Para aplicar as melhorias de tradução em uma página antiga, use **Traduzir selecionadas**; **Refazer limpeza** mantém exatamente as falas salvas. A tradução online envia texto ao provedor selecionado (e à alternativa MyMemory quando acionada). Não há chamadas de tradução na nova limpeza.

## Dados locais

O perfil fica em `%APPDATA%\Quadro Desktop`, separado dos dados do Firefox. Guarda configurações, cópias das imagens importadas e resultados; a biblioteca é restaurada quando o aplicativo abre novamente. Chaves de API ficam no arquivo local de configurações; não são incluídas no executável nem enviadas a outro provedor automaticamente. Não compartilhe esse arquivo com suas chaves.

Para levar as traduções a outro computador, use **Exportar traduzidas**. As páginas exportadas são imagens comuns, que podem ser abertas sem o Quadro.

## Desenvolver e gerar o EXE

Na raiz do repositório, instale as dependências dos testes e do aplicativo:

```powershell
npm ci
npm --prefix desktop ci
npm --prefix desktop run prepare:engine
npm --prefix desktop start
```

Para verificar e empacotar no Windows:

```powershell
npm --prefix desktop test
npm --prefix desktop run build
```

Saída: `desktop/dist/Quadro-Desktop-1.4.0.exe`. O build atualiza `desktop/engine/` com os arquivos da extensão e descomprime o OpenCV necessário ao Electron. Essa pasta gerada não é versionada. O empacotamento não publica nada nem assina pela Mozilla.

O teste de integração `node desktop/scripts/smoke.cjs`, executado a partir da raiz do repositório após instalar as dependências da raiz, usa Playwright, o Electron real, os modelos de OCR e a tradução online. Ele importa duas imagens com falas e um JPEG sem texto, traduz, lê em modo contínuo, exporta os resultados e verifica a restauração da biblioteca. As evidências ficam em `desktop/artifacts/`.

## Base do projeto

O Quadro deriva do [ImageTrans Firefox Extension](https://github.com/xulihang/ImageTrans_firefox_extension). Os avisos sobre a origem do código, modelos e bibliotecas acompanham o snapshot do motor em `engine/THIRD_PARTY_NOTICES.md`.
