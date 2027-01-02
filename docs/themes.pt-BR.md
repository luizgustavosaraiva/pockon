# Temas (estudo)

[English](themes.md) · **Português**

> **Estudo de 01/01/2027, pedido pelo dono. Nada decidido, construído ou medido ainda**, salvo onde diz "medido".

A pergunta: a aparência do Pockon inteiro pode mudar sem mexer no firmware? Um tema de um anime, de uma cultura, todo branco, todo
preto, mínimo, pixel art, 1 bit como um Game Boy, 16 bits.

**É viável, em camadas.** Não vale a pena reescrever o sistema todo em Lua.

## O que o dono quer (01/01/2027, corrige o estudo abaixo)

- Um tema troca **tudo o que se vê**: ícones, letras e menus novos, não só cores. Como um programa que muda boa parte da interface
  de um computador.
- O sistema por baixo fica como está: está polido e economiza bateria. Muda só a parte visual.
- Logo, a camada 2 não é só Início e relógio: ela inclui os **menus**. O tema desenha em Lua, e o sistema em C continua fazendo o trabalho.

## Como é hoje

- As telas do sistema estão em `gadget/src/ui.c`: 5.373 linhas de C.
- Quase todas as cores saem de uma tabela de dez, `pk_palette`, fixa no firmware.
- As letras saem de um conjunto de 15 estilos, `pk_fontset_t`; os títulos e ícones, de pixels desenhados.
- Um plugin com `home:replace` já pode ser a tela de Início.

## As camadas

| Camada | O que a pessoa muda | Como | Custo esperado |
|---|---|---|---|
| 1. Pacote de tema | Cores, letras, ícones, sons, imagem de fundo | Só dados: a mesma tela em C lê outras tabelas. Sem Lua | Quase nenhum para cores; letras e imagens ocupam flash |
| 2. Peças em Lua | Início, relógio, grade de apps, tela de descanso, animações | O tema desenha a peça; se falhar, volta a do sistema | O de um plugin em Lua: [medido](lua.pt-BR.md#quanto-custa) |
| 3. Tudo em Lua | Todas as telas | Reescrever as 5.373 linhas | Alto, e com risco: um tema ruim deixaria a pessoa sem saída |

Recomendação: a camada 1, depois a 2. A 3, não.

**Ficam sempre do sistema**, no máximo com as cores do tema: permissões, atualização, Wi-Fi, recuperação e a saída do tema. Um tema
não pode imitar um pedido de permissão nem prender a pessoa.

## Os exemplos

| Tema | Camada | Observação |
|---|---|---|
| Todo branco, todo preto, mínimo | 1 | Na tela AMOLED, o branco gasta mais bateria |
| 1 bit, Game Boy | 1 | As dez cores viram 2 ou 4 tons; perigo e aviso precisam de outro sinal além da cor |
| Pixel art, 16 bits | 1 e 2 | A tela já tem 65.536 cores |
| Um país, uma cultura | 1 e 2 | Fundo, ícones, letras e sons |
| Um anime, uma série | 1 e 2 | Para uso próprio, a pessoa decide. Na loja pública, imagens e nomes dos outros precisam de licença |

## O que precisa ser resolvido

- Os lugares de `ui.c` que não seguem a tabela de cores, e o contraste em cada combinação.
- Uma imagem de fundo inteira ocupa 113 KiB em 240 x 240 e 424 KiB em 466 x 466, sem compressão. O custo de desenhá-la por baixo de tudo precisa ser medido.
- Letras: os acentos e símbolos de todos os idiomas do sistema, em 15 estilos, para duas densidades de tela.
- Letra de outra largura pode cortar textos: toda tela precisa ser conferida.
- Como um tema entra na loja, e como a pessoa volta ao original com um gesto, mesmo sem enxergar a tela direito.

## O menor primeiro passo

Trocar só a tabela de dez cores, no simulador, com três temas: branco, Game Boy e um colorido. Mostra o que quebra antes de desenhar
formato ou loja.
