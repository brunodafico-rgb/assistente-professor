# Conversor DWG para KML

Abre um desenho do AutoCAD (DWG do R14 ao 2018+, ou DXF), mostra na tela e gera KML ou KMZ para o Google Earth.
Tudo roda no navegador: o arquivo não é enviado a nenhum servidor e funciona sem internet.

## Como usar

Abra `index.html` com dois cliques, ou rode `sh arquivo-unico.sh` para gerar `conversor-dwg-kml.html`,
um arquivo só, fácil de mandar para outra pessoa. Para publicar, basta qualquer hospedagem de site estático.

1. Abra o DWG.
2. Diga onde ele fica no mapa:
   - **UTM**: escolha fuso, hemisfério e datum (SIRGAS 2000, WGS 84, SAD 69, Córrego Alegre). O DWG quase nunca traz isso; procure no carimbo ou no memorial.
   - **Locais**: para desenho sem coordenadas reais, marque um ponto e informe latitude e longitude. Com um segundo ponto, a rotação e a escala são calculadas.
   - **Graus** ou **proj4** para os demais casos.
3. Clique em *Conferir no Google Maps*. Fuso errado joga o desenho centenas de quilômetros para o lado.
4. Escolha as camadas e baixe.

## O que é convertido

Linhas, polilinhas (com arcos), círculos, arcos, elipses, splines, hachuras (com furos), textos, pontos, sólidos 2D,
faces 3D e malhas, cotas, chamadas e blocos, inclusive aninhados. Cada camada vira uma pasta, com as cores do desenho.

Não são convertidos: sólidos 3D, imagens, tabelas, objetos de programas de terceiros (Civil 3D, por exemplo) e XREFs. O app avisa
quantos ficaram de fora. Hachura de padrão vira área preenchida. Em DXF, camada desligada pode aparecer ligada.
SAD 69 e Córrego Alegre usam transformação de três parâmetros, com precisão de alguns metros: não serve para demarcação.

## Desenhos muito grandes

Acima de 400 mil elementos (120 mil no celular), a tela mostra só uma parte, mas o KML leva tudo o que estiver marcado.
O Google Earth costuma travar com tantos elementos: desmarque as camadas pesadas ou transforme cada bloco em um ponto.

## Arquivos

- `conversor.js`: geometria, projeção e KML (sem tela)
- `tela.js`, `index.html`: a interface
- `vendor/`: LibreDWG, proj4 e o exemplo; `vendor/montar.sh` refaz as duas bibliotecas
- `testes/testar.cjs`: `node testes/testar.cjs`

## Licença

O leitor de DWG é o LibreDWG, sob GPL-3.0. Quem distribuir este conversor precisa seguir essa licença, incluindo a oferta do código-fonte.
