# Última Cidade

**Última Cidade** é um jogo de estratégia e RPG de sobrevivência zumbi ambientado em uma cidade viva em 3D. Você lidera uma comunidade de sobreviventes que precisa reconstruir, produzir, comerciar e se defender — dia após dia, noite após noite.

Durante o dia, a cidade funciona: moradores trabalham, produzem recursos e movimentam o comércio. Quando a noite cai, as hordas chegam — e cada decisão tomada antes do anoitecer pode ser a diferença entre resistir e cair.

## Sobre o jogo

Em Última Cidade, sobreviver não é apenas lutar. É administrar uma comunidade inteira: quem produz comida, quem defende as muralhas, quem comercia e quem descansa. Cada morador tem identidade própria, rotina e papel na economia da cidade, e a sua gestão molda o destino de todos.

O jogo foi pensado para partidas longas e evolução contínua: um meta-jogo infinito, em que a cidade cresce, se especializa e enfrenta desafios cada vez maiores, sem um ponto final fixo — a sua história dura enquanto a cidade resistir.

![Tela inicial com a placa da cidade ao entardecer](docs/tela-inicial.jpg)

![Cidade durante o dia, com o painel de construção aberto](docs/construir.jpg)

## Funcionalidades principais

- **Cidade viva em 3D** — um cenário urbano tridimensional que evolui com as suas decisões, com ciclo de dia e noite.
- **Moradores com identidade** — cada habitante tem nome, características e função própria na comunidade.
- **Comércio e economia** — produção, estoque e troca de recursos sustentam a cidade e financiam a sua defesa.
- **Hordas noturnas** — à noite, ondas de zumbis testam as defesas que você preparou durante o dia.
- **Temporadas** — ciclos de jogo com desafios e condições que se renovam, mantendo cada partida diferente da anterior.
- **Meta-jogo infinito** — evolução sem fim: expanda, fortaleça e reinvente a sua cidade por quanto tempo conseguir resistir.
- **Estratégia + RPG** — gestão de recursos e de pessoas combinada com progressão e desenvolvimento da comunidade ao longo do tempo.

## Tecnologias

- [React](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [three.js](https://threejs.org/) / WebGL
- [Vite](https://vite.dev/)

## Como rodar localmente

Pré-requisito: [Node.js](https://nodejs.org/) instalado.

```bash
git clone https://github.com/WillMuller/Ultima-Cidade.git
cd Ultima-Cidade
npm install
npm run dev
```

Depois, abra no navegador o endereço local exibido no terminal.

## Controles

| Ação | Computador | Celular |
| --- | --- | --- |
| Girar a câmera | Arrastar ou setas | Arrastar |
| Aproximar | Roda do mouse, `+` e `-` | Pinça |
| Pausar | Espaço | Botão ao lado do relógio |
| Abrir um painel | Clicar na placa ou teclas `1` a `5` | Tocar na placa |
| Fechar o painel | `Esc` | Botão X |

## Organização do código

- `src/game.ts`: regras e simulação do jogo, sem interface.
- `src/App.tsx`: ciclo do jogo, salvamento, teclado e montagem da tela.
- `src/ui/`: tela inicial, quadro de situação, menu de placas e os painéis.
- `src/City3D.tsx`: cena 3D, câmera, clima, horda e níveis de qualidade gráfica.
- `src/scenery.ts`: vegetação, ruínas, neve e placas geradas em código.
- `src/character.ts` e `src/textures.ts`: personagens e texturas procedurais.
- `src/movement.ts`: moradores contornando os prédios.
- `src/merge.ts`: fusão de peças para reduzir chamadas de desenho.

## Autor

**Willian Muller** — [github.com/WillMuller](https://github.com/WillMuller)
