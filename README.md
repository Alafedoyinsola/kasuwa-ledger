# Kasuwa Ledger

A sales book for market traders that you talk to. *Kasuwa* is Hausa for *market*.

> 🎤 "Sold three bags of rice, two thousand five hundred each. Mama Tobi took two on credit."
>
> ✅ Written down
> • Rice: 1 bag × ₦2,500 = ₦2,500, cash
> • Rice: 2 bags × ₦2,500 = ₦5,000, on credit to Mama Tobi
> 👤 Mama Tobi now owes ₦5,000
> 📦 Rice left: 9 bags

It lives on a [Fly.io Sprite](https://sprites.dev) and talks on Telegram: [@kasuwa_ledger_bot](https://t.me/kasuwa_ledger_bot). Built during Fly.io Hack-mas, December 2026.

## It writes only what you said

A language model turns speech into a *proposal*. It never touches the book. Before anything is written, plain code checks that:

- every number, item and name traces back to the trader's own words. If one doesn't, the agent asks first;
- a new name heard by voice is spelled right, and a name close to one in the book ("Mama Toby") is not quietly given a second account;
- a payment is not bigger than the debt it pays;
- the sums are right, because the code does them, in whole kobo.

The book is append-only. SQLite triggers refuse every change and deletion, so "undo" adds a line that points at the old one, and the history stays.

## How it uses the Sprite

| Part | What it does |
|---|---|
| Public URL | A Telegram message wakes the Sprite. It sleeps when the market is quiet. |
| Durable disk | The whole book is one SQLite file. |
| Connectors | Telegram, Telegram files, Deepgram, OpenRouter and Gemini. No API key or bot token is on the machine. |
| Automation | `scripts/schedule.sh` wakes it at 8 PM Lagos time to send the day's summary. This needs Sprites 2 and isn't switched on for the live bot yet; until then, `/summary` gives the same report. |

The items and customers already in the book are sent to Deepgram as key terms, so the ledger hears a trader's own words better the longer it is used.

## Run it

Needs Node 24. There is nothing to install.

```
npm test
```

On a Sprite whose name the connectors allow, with custom connectors named `telegram` (`/bot{token}`) and `telegram-files` (`/file/bot{token}`), plus Deepgram, OpenRouter and Gemini (the backup model):

```
bash scripts/setup.sh https://<your-sprite>.sprites.app
node eval/live.js
```

Then, on your own computer: `bash scripts/schedule.sh <your-sprite>`.

`eval/live.js` speaks made-up lines with a computer voice and sends them through the real speech and language services. On Dec 26, 2026, the first run got 6 of 8 right. One miss was a bug in the checker. In the other, "garri" was heard as "Gary", so a short list of market words was added, and the next run got 8 of 8. Later that day, with the final speech settings and only the backup model (Gemini), it got 7 of 8: "garri on credit" was heard as "Garion credit", and the agent asked before writing.

`eval/hearing.js` is harder: 20 clips, four lines in five computer voices, with Nigerian names. A clip counts as right only if every number and the customer's name come through.

| Same 20 clips, Dec 26, 2026 | Right |
|---|---|
| Deepgram's smart format | 2 |
| Plain words | 2 |
| Plain words, with titles such as "Mama" and "Alhaja" as key terms | 4 |
| The same, once the names are in the book | 13 |

Numbers came through in 19 of 20 clips in every setting. Names are the weak spot, so the agent confirms the spelling the first time it hears one. From then on the book itself teaches it the name. None of these voices is Nigerian, and none recorded in a noisy market, so real results will differ.

## Limits

- It doesn't move money, and it isn't a bank or a tax tool. It's a notebook that listens.
- It uses a free model on OpenRouter by default, with Gemini as the backup. On free plans the providers may keep what they are sent, so use a paid model (`MODELS`) for a real shop's customers.
- `/book` gives a secret link. Anyone who has it can read that book.
- English and Pidgin for now. Deepgram's English model does the listening.

[MIT licence](LICENSE).
