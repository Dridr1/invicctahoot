# Inviccta Hoot

Quiz ao vivo para usar na empresa. Uma pessoa apresenta no telão, todo mundo joga pelo celular. A identidade visual segue o kit Inviccta v2.0 (paleta Jardins, Noto Sans, logo em relevo digital).

Produção: **https://hoot.invicctaimobiliaria.com.br**

## Como funciona

| Rota | Quem usa | Para quê |
|---|---|---|
| `/` | Participante | Digita o nome e joga. Se houver uma partida aberta, entra direto nela; com mais de uma (ou nenhuma), pede o código do telão. |
| `/j/123456` | Participante | Link do QR code do telão: só o nome. |
| `/admin` | Quem organiza | Lista de quizzes: criar, editar, duplicar, excluir e **Apresentar**. Pede o `HOOT_PIN` uma vez. |
| `/admin/quiz/novo` | Quem organiza | Editor: pergunta, até 4 alternativas (mínimo 2), qual é a certa, tempo (5 s a 2 min) e pontos (normal, em dobro, sem pontos). `Ctrl+S` salva. |
| `/apresentar/123456` | Telão | Sala de espera com QR code e código → pergunta → alternativas com cronômetro → revelação com gráfico → placar → … → pódio. |
| `/healthz` | Docker / Coolify | Verificação de saúde. |

**No telão:** `Espaço`, `Enter` ou `→` avançam; `F` liga a tela cheia. Clicar no nome de alguém na sala de espera remove a pessoa. "Encerrar" pede um segundo clique.

### Regras de pontuação

- Resposta certa vale de **1000** (respondeu na hora) a **500** (no último segundo), caindo de forma linear com o tempo. Errada ou sem resposta: 0.
- "Em dobro": de 2000 a 1000. "Sem pontos": não conta (bom para aquecimento).
- **Sequência:** a partir do 2º acerto seguido, +100 por acerto, até +500.
- A pergunta encerra quando o tempo acaba ou quando todos os conectados responderam.
- Dá para entrar com o jogo já em andamento (começa com 0).
- As 4 alternativas têm cor **e** forma (topo, travessas, portal e base, tiradas do símbolo Djed), então ninguém depende só da cor.

### Partida segura em reinício e deploy

Quizzes **e partidas em andamento** ficam num SQLite em `/data/hoot.db` (o `node:sqlite` que já vem no Node, sem dependência nativa). Cada mudança de fase é gravada na hora; as respostas, em lote a cada ~1 s.

Se o container reiniciar no meio do jogo (redeploy, queda, reboot da VPS), a partida volta do banco com os mesmos pontos e prazos. Os celulares e o telão reconectam sozinhos pelo token salvo no navegador e continuam de onde pararam. O *rolling update* do Coolify, em que o container novo sobe enquanto o antigo ainda atende, também está coberto: antes de agir, cada instância confere no banco se a outra gravou uma versão mais nova da partida.

Partidas paradas há 4 h (ou 1 h depois do pódio) são apagadas sozinhas.

## Deploy no Coolify

1. Suba este repositório para o Git que o Coolify enxerga.
2. **New Resource → Application → (repositório)**, com **Build Pack: Dockerfile**.
3. **Ports Exposes:** `3000`.
4. **Environment Variables:** `HOOT_PIN` com um PIN só seu (ex.: `4821`). Sem ele, qualquer pessoa com o link cria quizzes e abre partidas.
5. **Storages:** volume com destino **`/data`**. É ali que ficam os quizzes e as partidas.
6. **Domain:** `https://hoot.invicctaimobiliaria.com.br` e **Deploy**. O WebSocket passa pelo Traefik do Coolify sem configuração extra.

Alternativa: Build Pack **Docker Compose**. O `docker-compose.yml` já declara o volume e o `HOOT_PIN`.

> O volume precisa ser um volume do Docker (o padrão do Coolify). Se for um *bind mount* de uma pasta do host, ela precisa pertencer ao usuário `node` (uid 1000), senão o SQLite não consegue gravar.

### Variáveis

| Variável | Padrão | O que faz |
|---|---|---|
| `HOOT_PIN` | vazio | PIN do `/admin` e de "Apresentar". Vazio = aberto (só para desenvolvimento). |
| `PORT` | `3000` | Porta interna. |
| `DATA_DIR` | `/data` | Onde fica o `hoot.db`. |

## Desenvolvimento

```bash
# terminal 1: API + Socket.IO em http://localhost:3000
cd server && npm install && npm run build && HOOT_PIN=1234 node dist/main.js

# terminal 2: React com hot reload em http://localhost:5173 (proxy para a API)
cd client && npm install && npm run dev
```

Testes:

```bash
cd server && npm test            # motor do jogo, pontuação, validação, snapshot
cd client && npm run build && cd ../server && npm run build && npm run test:e2e
                                 # partida real por Socket.IO, com reinício do servidor no meio
```

Imagem local:

```bash
docker build -t invicctahoot .
docker run --rm -p 3000:3000 -e HOOT_PIN=1234 -v hoot-dados:/data invicctahoot
```

## Estrutura

```
client/   React 19 + Vite 8 + react-router. Páginas em src/pages (Join, Play, Present, Admin, Editor).
server/   NestJS 12 (ESM). src/game/game.ts é o motor puro (fases, pontuação, snapshot);
          game.service.ts cuida dos timers e do SQLite; game.gateway.ts é o Socket.IO.
Dockerfile  build do cliente e do servidor → uma imagem node:26-alpine na porta 3000.
```
