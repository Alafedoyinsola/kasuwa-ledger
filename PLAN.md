# Kasuwa Ledger: build plan (Fly.io Hack-mas)

Plan written Dec 23, 2026. Code is written only from **Dec 26**: the rules say the project "must be built during Hack-mas".
Deadline: before midnight PST, Fri Jan 1, 2027 (Sat Jan 2, 9:00 AM WAT).

## What it is

A personal bookkeeping agent for a market trader. The trader talks to it on Telegram, the way they would talk to a shop assistant:

> 🎤 "Sold three bags of rice, two thousand five hundred each. Mama Tobi took two on credit."

The agent replies:

> ✅ Rice ×3 @ ₦2,500 = ₦7,500 (₦5,000 on credit to Mama Tobi). Rice left: 9 bags.

Every evening it sends a summary: total sales, cash against credit, who owes what, and what's running low. The trader can also ask questions: "How much does Mama Tobi owe me?", "What sold most this week?", "Undo the last one."

## Why it fits the rules

- **Runs on a Sprite.** The agent process, its Telegram webhook, and the ledger (SQLite on the Sprite's durable disk) all live on one Sprite. An incoming Telegram message wakes the Sprite, so it costs almost nothing while idle.
- **Uses Sprites connectors.** No API key sits on the Sprite:
  - **Deepgram** (speech-to-text for voice notes). This is also a partner prize.
  - **An LLM connector** (OpenRouter or Anthropic) that turns the transcript into structured entries.
  - **Telegram**, through the Custom API connector, so the bot token stays off the Sprite too.
- **Personal agent with memory.** It remembers customers, prices, stock and debts across days.
- **Automation.** A Sprite schedule wakes it at 8 PM to send the daily summary.

## How it works

```
Telegram voice note
   → webhook on the Sprite's public HTTPS URL (wakes the Sprite)
   → fetch the audio file through the Telegram connector
   → Deepgram connector: speech → text (nova model, en / Pidgin-friendly)
   → LLM connector: text → JSON entries {item, qty, unit_price, customer, paid|credit, stock change}
   → check the entries in code (numbers add up, known items, ask back if unclear)
   → write to SQLite (append-only, so every entry can be undone)
   → reply on Telegram with the receipt line
8 PM schedule → summary query → Telegram message
```

The LLM never writes to the ledger directly. It only proposes entries, and the code checks them and does the sums. Money is stored in kobo as whole numbers, so there are no rounding mistakes.

## Build order (Dec 26 onward)

1. **Day 1:** create the Sprite and connectors; a Telegram text message → reply loop running on the Sprite.
2. **Day 2:** voice notes through Deepgram; entry extraction; SQLite ledger; receipt replies.
3. **Day 3:** questions ("who owes me?"), undo, stock alerts, the 8 PM summary.
4. **Day 4:** a small public web page on the Sprite URL showing the day's book (read-only, protected by a secret link); tests with made-up traders.
5. **Day 5:** demo video (made-up trader and customers only), README, repo, then your social post and the submission.

## Demo data

Only made-up people and amounts: e.g. trader "Iya Bisi" selling rice, beans, palm oil and garri; customers "Mama Tobi", "Mr Femi". The voice notes in the demo are recorded with a computer voice or by you reading a script.

## What it will not claim

It doesn't move money and isn't a bank or a tax tool. It's a notebook that listens.
