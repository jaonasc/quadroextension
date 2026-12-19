# Componentes do Quadro Desktop

O aplicativo reutiliza os componentes da extensão Quadro. Consulte também `engine/THIRD_PARTY_NOTICES.md` no pacote gerado e os [avisos da extensão](../extensao/THIRD_PARTY_NOTICES.md) no repositório.

A importação de capítulos utiliza:

| Componente | Licença | Projeto |
| --- | --- | --- |
| yauzl | MIT | https://github.com/thejoshwolfe/yauzl |
| crc-32 | Apache-2.0 | https://github.com/SheetJS/js-crc32 |
| pend, dependência do yauzl | MIT | https://github.com/andrewrk/node-pend |

Os arquivos de licença das dependências acompanham seus pacotes. Electron inclui seus próprios avisos e licenças no aplicativo empacotado. Os créditos e direitos dos componentes de terceiros são preservados.

## Tradução local

- [Transformers.js 3.8.1](https://github.com/huggingface/transformers.js), Apache 2.0. Licença em engine/local/LICENSE-Transformers.txt.
- [OPUS-MT en-ROMANCE](https://huggingface.co/Helsinki-NLP/opus-mt-en-ROMANCE) e [OPUS-MT ja-en](https://huggingface.co/Helsinki-NLP/opus-mt-ja-en), Helsinki-NLP, Apache 2.0. Modelos ONNX quantizados por Xenova, com revisões fixadas em scripts/prepare-local.cjs.
- [eSearch OCR 6.0.3](https://github.com/xushengfeng/eSearch-OCR), Apache 2.0. O pacote do desktop adiciona compatibilidade com o carregamento do OpenCV e o reconhecimento de recortes. Licença em engine/paddleocr/esearch-ocr/LICENSE.
