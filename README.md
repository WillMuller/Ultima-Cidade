# Última Cidade

**Última Cidade** é um jogo de estratégia e RPG de sobrevivência zumbi ambientado em uma cidade viva em 3D. Você lidera uma comunidade de sobreviventes que precisa reconstruir, produzir, comerciar e se defender — dia após dia, noite após noite.

Durante o dia, a cidade funciona: moradores trabalham, produzem recursos e movimentam o comércio. Quando a noite cai, as hordas chegam — e cada decisão tomada antes do anoitecer pode ser a diferença entre resistir e cair.

E os mortos não são o único problema. Outras vilas sobreviveram, e algumas vivem de saquear. Quem bate no portão pedindo abrigo pode ser um bom vizinho, um ladrão, um espião ou alguém com uma mordida escondida.

## Sobre o jogo

Em Última Cidade, sobreviver não é apenas lutar. É administrar uma comunidade inteira: quem produz comida, quem defende as muralhas, quem comercia e quem descansa. Cada morador tem identidade própria, rotina e papel na economia da cidade, e a sua gestão molda o destino de todos.

O jogo foi pensado para partidas longas e evolução contínua: um meta-jogo infinito, em que a cidade cresce, se especializa e enfrenta desafios cada vez maiores, sem um ponto final fixo — a sua história dura enquanto a cidade resistir.

![Tela inicial com a placa da cidade ao entardecer](docs/tela-inicial.jpg)

![Cidade durante o dia, com o painel de construção aberto](docs/construir.jpg)

![O líder atira do alto da muralha enquanto o fogo segura parte da horda](docs/noite.jpg)

![Noite de saque: um bando com caminhão blindado ataca o portão](docs/saque.jpg)

![No portão, duas pessoas esperam uma decisão](docs/portao.jpg)

## Funcionalidades principais

- **Cidade viva em 3D** — um cenário urbano tridimensional que evolui com as suas decisões, com ciclo de dia e noite.
- **Moradores com identidade** — cada habitante tem nome, características e função própria na comunidade.
- **Comércio e economia** — produção, estoque e troca de recursos sustentam a cidade e financiam a sua defesa.
- **Hordas noturnas** — a horda chega em três levas, cada uma por um ponto da muralha, e testa as defesas que você preparou durante o dia.
- **Você na muralha** — toque nos zumbis para atirar e dê ordens com recarga: fogo, sinalizador, remendo e sino.
- **Risco de verdade** — se a muralha cair, os mortos entram pela brecha e cercam moradores, que podem morrer. Sem ninguém vivo, a cidade cai: dá para voltar ao amanhecer uma vez, ou fundar outra levando o que o líder aprendeu.
- **Arsenal com níveis** — cinco armas para o líder (carabina, escopeta, besta, metralhadora e lança-granadas), armas fixas nas torres da muralha (ninho, holofote, cerca elétrica e canhão) e seis níveis de equipamento para a guarda. A Oficina e o Quartel dizem até onde dá para ir.
- **Outras vilas** — quatro vizinhos com interesses próprios. Dá para presentear, negociar um ultimato, firmar pacto ou aguentar o saque, com caminhão blindado e dinamite. Aliança com um estraga a relação com o rival dele. Quem é levado pode ser resgatado.
- **Portão** — quem chega espera do lado de fora. Você faz perguntas, deixa entrar, manda embora ou põe na guarita até de manhã. Se algo sumir do depósito, compare o que a testemunha viu com a cara de quem chegou há pouco.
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
| Abrir um painel | Clicar na placa ou teclas `1` a `6` | Tocar na placa |
| Fechar o painel | `Esc` | Botão X |

À noite:

| Ação | Computador | Celular |
| --- | --- | --- |
| Atirar com mira (na cabeça vale mais) | Clicar no inimigo | Tocar no inimigo |
| Atirar no mais próximo, sem mirar | `F` ou segurar o botão | Segurar o botão |
| Recarregar | `R` | Tocar no pente |
| Trocar de arma | `Q` ou clicar na arma | Tocar na arma |
| Fogo, sinalizador, remendo e sino | `Z`, `X`, `C` e `V` | Tocar na placa redonda |
| Defender alguém cercado | Clicar no nome e atirar | Tocar no nome e atirar |
| Voltar a câmera para a luta | Botão de centralizar | Botão de centralizar |

## Organização do código

- `src/game.ts`: regras e simulação do jogo, sem interface.
- `src/night.ts`: regras da noite (levas, saque, brecha, moradores cercados, tiros, ordens e queda). A dificuldade se ajusta nas constantes do começo do arquivo.
- `src/arsenal.ts`: armas do líder, armas da muralha e equipamento da guarda, com preços e níveis.
- `src/neighbors.ts` e `src/envoys.ts`: vilas vizinhas (relação, pacto, saque, resgate) e os recados que elas mandam.
- `src/gate.ts`: quem chega, perguntas, segredos, roubos, espiões e vigia. As falas ficam no começo do arquivo.
- `src/appearance.ts`: a cara de cada pessoa, usada pela figura 3D e pelas testemunhas.
- `src/App.tsx`: ciclo do jogo, salvamento, teclado e montagem da tela.
- `src/ui/`: tela inicial, quadro de situação, menu de placas e os painéis.
- `src/City3D.tsx`: cena 3D, câmera, clima, horda e níveis de qualidade gráfica.
- `src/nightfx.ts`: a noite em 3D (o líder, fogo, sinalizador, marcas de perigo e escombros).
- `src/warfx.ts`: caminhão, dinamite, explosões, armas nas torres e a guarita do portão.
- `src/scenery.ts`: vegetação, ruínas, neve e placas geradas em código.
- `src/character.ts` e `src/textures.ts`: personagens e texturas procedurais.
- `src/movement.ts`: moradores contornando os prédios.
- `src/merge.ts`: fusão de peças para reduzir chamadas de desenho.

## Autor

**Willian Muller** — [github.com/WillMuller](https://github.com/WillMuller)
