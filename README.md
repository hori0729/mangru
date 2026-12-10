# Mangru 망루 · Phishing Royale

A live phishing game for the whole room: the projector shows a message, everyone votes **Scam** or **Real** from their phone, and a **pgvector** detector catches the scams players write themselves.

**Play it:** https://mangru-five.vercel.app · Projector: [`/pantalla.html`](https://mangru-five.vercel.app/pantalla.html) · 1 vs 1 duel: [`/duelo.html`](https://mangru-five.vercel.app/duelo.html)

Built in 90 minutes at **Supabase Builder Day · Santiago**.

## How it plays

1. **Scam or real?** The watchtower guard Mangru shows an SMS, WhatsApp or email (typical Chilean scams mixed with legit messages). 10 seconds to vote. Right answer: +100.
2. **You are the scammer.** Each player writes a fake message. Before it enters the game, the browser embeds it with `gte-small` and **pgvector** compares it by meaning with known scam patterns:
   - similarity ≥ 0.88 → **Caught!** It never enters the round.
   - otherwise it is mixed with legit messages and the room votes. The author earns +150 for every player who falls for it.
3. **Podium** with the top 3 and the *Best scammer* award.
4. **1 vs 1 duel:** one phone creates a room and shows a QR, the other scans it. Same 7 messages for both; points for every right answer, plus a speed bonus.

## Architecture

```
Phone ──► transformers.js (Supabase/gte-small, 384-d, in the browser)
              │  embedding
              ▼
        Supabase Postgres + pgvector ── cosine search: cazar(emb)
              │  rows change
              ▼
        Supabase Realtime ──► projector, host and every phone
```

No Edge Functions and no API keys: the embedding runs on the device, the vector search runs in Postgres.

## Supabase pieces

| Piece | Where |
|---|---|
| **Search embeddings (pgvector)** | `mensajes.embedding vector(384)` + HNSW index; `cazar()` returns the closest known scam by `1 - (embedding <=> emb)`; `enviar_estafa()` stores the player's scam with its similarity and whether it was caught |
| Store your data | `jugadores`, `mensajes`, `votos`, `juego`, `duelos`, `duelo_respuestas`, `ranking` view |
| Authenticate users | Anonymous Auth: no sign-up, just a nickname |
| Realtime | Game phase, live votes, players joining, duel progress |
| Row Level Security | Players only write their own rows; votes only while the timer runs; game state only through `security definer` RPCs protected by a host key |
| Render a front end | Static HTML + vanilla JS on Vercel |

## Run it

1. Create a Supabase project and enable **Anonymous sign-ins** (Authentication → Sign In / Providers).
2. Run `supabase/migrations/*.sql` and `supabase/seed.sql` (SQL Editor or `supabase db push --include-seed`).
3. Insert a host key: `insert into secreto (clave) values ('your-long-key');`
4. Put your project URL and anon key in `config.js`.
5. Serve the folder (`npx serve .`) or deploy it to Vercel (Framework: Other, no build).
6. Open `host.html?clave=your-long-key` and press **Seed embeddings** once.

## Credits

Mascot and brand art: Mangru. Messages use invented senders: no real brands.
MIT License.
