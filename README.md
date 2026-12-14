# SwipeWise

**A cash back agent that shows its sources.** Ask it which card to use before you pay. When the purchase posts, it compares the cash back it predicted with what your bank credited, explains every dollar of the gap, and asks you before it changes anything it believes.

**[▶ Watch the demo (3 min)](https://www.youtube.com/watch?v=orpQhc12EtI)**: the real setup page, my real iPhone, and how each sponsor tool is used.

Built solo for the Personal Agents Hackathon (Dec 13, 2026) on the [nottelabs/hackathon-boilerplate](https://github.com/nottelabs/hackathon-boilerplate). The original boilerplate docs are in [BOILERPLATE.md](BOILERPLATE.md).

> The bank in this demo is fake. CardHub (`/bank`) is a demo card portal served by this app, with made-up transactions. No real bank account, card number or money is involved. The reward rules are real: they are read from the issuers' public pages.

![How SwipeWise works](docs/swipewise-architecture.png)

## The problem

I hold several cash back cards. Each quarter, different cards pay 5% on different categories. Standing at the register at Trader Joe's, I do not remember which card is best this quarter, and looking it up card by card is tedious. I want to ask, get an answer I can check, and know afterwards whether the answer was right.

The goal is one thing only: **maximize cash back**, like getting a few percent off every purchase. Optimizing transferable travel points is a personal preference and out of scope.

## Three principles

1. **Evidence-based.** The agent never states a reward rate from the model's memory. A rate exists only if it was read from the issuer's own page, an official email you forwarded, or a screenshot you took in your bank app. Each rule keeps the exact sentence it came from, the source and the date. A rule whose quote cannot be found word for word in the source text is dropped. A card with no sourced rule gets no number: the agent says so instead of guessing.
2. **The human is always the last step.** New rules, corrections to what the agent believes about a merchant, and anything it submits to the bank all wait for your approval, in the app or by replying "yes" over iMessage. A correction that does not change which card it would recommend is recorded with its evidence without interrupting you.
3. **It learns from the statement, not from itself.** Every day it checks newly posted purchases and compares predicted cash back with credited cash back, so a wrong belief is caught days after the purchase and not at the end of the month. Each gap is attributed to one of two causes, with the statement row as evidence: "my belief was wrong" (it proposes a correction) or "the bank credited less than its own rate" (it prepares a claim).

Everything the agent believes is written to `.data/memory.md` in plain language, so you can read what it knows and why.

## What it does

| Step | What happens | Source of truth |
| --- | --- | --- |
| Wallet import | Upload Apple Wallet screenshots. It reads which card products you hold and asks when a card face only shows the issuer. Only product names are kept. | Your screenshot |
| Rules lookup | `npm run rules` opens each cash back card's official page in a Notte browser and extracts earn rates with their quotes. You confirm them in the app. | Issuer pages |
| Rules by email or screenshot | Forward an activation email as text over iMessage, or upload a bank app screenshot. It shows what it understood with the quote and waits for "yes". | Official email / your bank app |
| Which card? | Ask in the app or by iMessage, in any language. The answer gives the card, the rate, the dates it applies, and the evidence for both the rate and the merchant's category. | Sourced rules + your statements |
| Daily check | A purchase made today posts a day or two later, and only then shows the cash back credited. The agent logs in to the bank in a Notte browser, reads posted transactions, and examines only the ones that are new since its last check: predicted cash back vs credited. | Your statement |
| Corrections | When a merchant posts under a different category than it believed (a bakery is not a restaurant), it proposes an update with the statement row and waits for approval. | Your statement |
| Missing cash back claim | When the bank posts a category that earns a bonus but credits a lower rate, it fills in a claim quoting the issuer's rule and stops at "Submit claim" until you approve. | Issuer rule + statement |

## Screenshots

All of these are frames from the demo video: the real setup page and my real phone.

**Setup: the agent reads each issuer's page in a Notte cloud browser**

![Setup step 2, Notte live view](docs/screenshots/01-setup-notte-live.jpg)

**Setup: every rate comes with the issuer's exact sentence, and I confirm before anything is saved**

![Setup step 3, confirm rates](docs/screenshots/02-setup-confirm-rates.jpg)

**Scene 1: I ask at checkout (real iMessage, through Photon)**

![Phone, ask which card](docs/screenshots/03-phone-ask.jpg)

**Scene 2: the daily check. I do not ask, the agent texts me: the 5% cap is used up, and a bakery did not post as a restaurant**

![Phone, daily check](docs/screenshots/04-phone-daily-check.jpg)

**Scene 3: I ask the same question again and get a new answer**

![Phone, ask again](docs/screenshots/05-phone-ask-again.jpg)

**Sponsor dashboards from the day**

![Notte sessions](docs/screenshots/06-notte-1of4.jpg)
![Photon messages](docs/screenshots/07-photon-2of4.jpg)
![traceroot traces](docs/screenshots/08-traceroot-3of4.jpg)

**smol machines: the agent runs in a microVM on my laptop**

smol machines runs locally through `smolvm`, so there is no cloud dashboard. This is real terminal output from a microVM: the guest only sees a placeholder for the API key, and hosts outside the allowlist are blocked. `./smol/run.sh reconcile-rewards` runs the whole chore the same way.

![smol machines microVM](docs/screenshots/09-smol-machines-4of4.jpg)

## The stack

| Tool | Use |
| --- | --- |
| Notte | Cloud browser: reads issuer pages for rules, and logs in to the bank with a saved profile to read the statement and file the claim |
| smol machines | `./smol/run.sh reconcile-rewards` runs the agent in a microVM; API keys stay on the host |
| traceroot | Every run is one trace; the agent reads it back to write lessons |
| Photon | iMessage in and out: ask which card to use, receive the audit, approve updates with "yes" |
| Claude Sonnet 5.5 | Drives the agent loop and extracts rules from official text |

Primitive (email) is in the boilerplate but runs in mock mode here.

## Run it

```bash
npm install
cp .env.example .env     # NOTTE_API_KEY and an LLM key; set BANK_URL to a public URL of this app
npm run dev              # http://localhost:3000, demo bank at /bank (demo / demo)
npm run rules            # read reward rules from the issuers' pages, then confirm them in the app
npm run connect:demo     # sign in to the demo bank and save the session to a Notte profile
npm run chore -- reconcile-rewards   # check newly posted purchases once
npm run daily            # same, now and every 24 hours
npm run eval:cards       # best-card picks before vs after learning
./smol/run.sh reconcile-rewards      # same, inside a microVM
```

A Notte cloud browser cannot reach `localhost`, so expose the app with a tunnel and set `BANK_URL` to it.

## Results

Measured on Dec 13, 2026 with `claude-sonnet-5-5`. Rules were read from the live issuer pages; the bank is the CardHub demo portal, reached through a Notte cloud browser.

**Rules.** The lookup read 6 issuer pages and kept 18 rules for 5 cash back cards, each with its quote. 0 were dropped by the quote check. I removed 6 that only apply at named merchants or through an issuer's travel portal. Example: Discover it, 5% on restaurants, 2026-10-01 to 2026-12-31, from "Earn 5% Cashback Bonus at Restaurants, Entertainment and Utilities, now to December 31, 2026, on up to $1,500 in purchases when you activate."

**First check of the statement (10 posted purchases).**

| | Amount |
| --- | --- |
| Cash back the agent predicted | $25.40 |
| Cash back the bank credited | $12.06 |
| Gap | $13.34 |

Every dollar of the gap was attributed, with the statement row as evidence:

| Merchant | Gap | Cause | What the agent did |
| --- | --- | --- | --- |
| Costco | $5.68 | Its belief was wrong: posts as wholesale club, not grocery | Proposed an update |
| Target | $3.46 | Its belief was wrong: posts as discount store, not grocery | Proposed an update |
| Sheng Kee Bakery | $0.74 | Its belief was wrong: posts as bakery, not restaurant | Proposed an update |
| Din Tai Fung | $3.46 | Bank credited 1% on a category that earns 5% | Filed a claim quoting Discover's rule |

**After I approved the three updates**, the same statement was checked again: predicted $15.52, credited $12.06, gap $3.46. The only gap left is the one the bank owes. The agent saw the claim was already filed and did not file a second one.

| Best-card picks on the statement's merchants | Before | After approval |
| --- | --- | --- |
| Correct picks | 7 / 10 | 10 / 10 |
| Cash back earned of the best possible | $15.04 of $16.28 | $16.28 of $16.28 |

Merchants it has never seen on a statement: 3 of 4 correct. The miss is a bakery it still guesses is a restaurant, which is exactly the kind of error the next check catches.

**Daily check.** After moving the demo bank forward two days, two pending purchases posted. The agent read 12 rows, examined only the 2 new ones, and found a $0.58 gap: 85C Bakery Cafe posted as a bakery at 1% where it had predicted 5%. It proposed that update and filed nothing, because that is not a bank error.

**Who approved what.** The three merchant updates and the rules were approved by me in the app. In these scripted runs the claim's approval was granted by the eval script within the spend limits; in an earlier run inside the smol microVM I approved the submit step by hand.

**Messaging.** An iMessage to the agent's Photon number, "我在trader joes tell me which card i should use", was answered with the card, the rate and the evidence. A forwarded activation email for next quarter was tested locally: the agent returned the rule with its quote and its start date, and saved nothing until "yes".

**What did not improve.** The trace-based lessons written after each run did not reduce the number of browser steps.

## What I added to the boilerplate

- `lib/cards/cards.ts`: card catalog and sourced rules. Contains no reward rates
- `lib/cards/extract.ts`: rule extraction from official text, with the quote check
- `lib/cards/engine.ts`: recommend with evidence, month-end audit, proposals, `memory.md`
- `scripts/rules.ts`: rules lookup in a Notte browser
- `app/api/wallet/`, `app/api/rules/`, `app/api/proposals/`: wallet import, rules from screenshots, approvals
- `lib/bank/`, `app/bank/`: the CardHub demo portal
- `lib/agent/chores.ts`, `lib/agent/tools.ts`: the `reconcile-rewards` chore and its tools
- `lib/inbound.ts`: questions, forwarded emails and approvals over Photon
- `scripts/eval-cards.ts`: the before/after eval

## Setup, as a new user sees it

Open `/setup`:

1. **What credit cards do you have?** Upload a screenshot of Apple Wallet. Only card names are read. The preview stays in the browser tab, the strip with card digits is covered, and the image is never stored. If a card face does not show its product name, SwipeWise asks which card it is.
2. **Reading the rates.** The agent opens each issuer's own page in a Notte cloud browser. The live browser is embedded in the page, so you watch it read apple.com, discover.com and chase.com.
3. **You confirm.** Every rate is listed with the issuer's exact sentence. Nothing is saved until you approve.

`node demo/record-setup.mjs <frames-dir>` drives this real screen with the installed Chrome and captures it (waits are sampled less often, so they play faster). The storefront photo on the opening screen is not in this repository.

## Caps and activation

A 5% category is capped (Chase: up to $1,500 of combined purchases a quarter, which is $75 of cash back) and has to be activated. SwipeWise never estimates either one. It takes them from one of three places, and keeps the figure and where it came from:

1. **The bank's own rewards page, read by the agent.** On every daily check the agent reads the "5% bonus progress" table (for example `$75.00 / $75.00`) and records it. When a card has just reached its cap, it texts me without being asked and says which card to use from now on.
2. **A screenshot of the issuer's app.** The benefits screen shows the progress figure (for example `$55/$75`) and "Activated". If the screenshot does not name the card, it asks which card it is.
3. **A message from me** ("My Chase Freedom is at $75/$75"), saved only after I reply yes.

While there is room, the answer says how much of the 5% is left ("$20.00 left, about $400 more spending at 5%"). When the cap is used up, or a period is not activated, that rate is no longer used: the recommendation switches to the next best card and says why, with the figure it relied on.

What was tested: reading the progress table and the proactive alert ran end to end against the demo bank, with real iMessages. Extraction from a screenshot was tested with one real screenshot. The full-cap figure in the demo (`$75 / $75`) is demo-bank data.

## Limits

- The bank is a demo portal. Connecting real bank accounts is not done.
- `npm run daily` repeats the check every 24 hours while it keeps running. It is not installed as a system job, and the month-end total of credited cash back is not reconciled separately.
- The agent cannot verify who sent a forwarded email or where a screenshot came from. It shows the quote and you decide.
- A cap figure is only as fresh as the last time it was read (daily check, screenshot or my message). SwipeWise does not add up my purchases to move it forward between reads. The figure is kept per card and covers all of that card's 5% categories for the quarter.
- Activation is only known from a screenshot or the issuer's wording. The agent does not check it on the bank page, and it cannot activate a quarter for me.
- Exclusions inside a category (Chase's grocery category excludes Walmart and Target) are learned from statements, not parsed from the rule.
- Merchant memory is per merchant, not per issuer. A merchant it has never seen is guessed from its name and labelled as a guess.
- Points cards are listed but not ranked, because there is no official dollar value per point.

## Further development

The agent's goal is fixed today: maximize cash back. The next step is to let the user set the goal. If I plan to travel in six months, I could tell it to favor cards that are good for flights and hotels, and the same loop (sourced rules, statement audit, human approval) would optimize for that instead.

![built with traceroot](https://img.shields.io/badge/built%20with-traceroot-14b8a6)
