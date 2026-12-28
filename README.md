# order-reader

[![CI](https://github.com/LeoRodrigues290/order-reader/actions/workflows/ci.yml/badge.svg)](https://github.com/LeoRodrigues290/order-reader/actions/workflows/ci.yml)

Customers send purchase orders in PDF, and someone types them into a system. Here, an AI fills in the form, a person checks it next to the PDF, and only then the order goes to the other system.

**[Try the live demo](https://leorodrigues290.github.io/order-reader/)**. It is the real page, with a server and an AI simulated in your browser. You can also open your own PDF there, and it does not leave your browser.

![The PDF with marked values, next to the form that they fill in](docs/images/review.png)

```mermaid
flowchart LR
    Person -- PDF --> App
    App -- file --> S3[(S3)]
    App -- "document and job, one transaction" --> DB[(PostgreSQL)]
    DB --> Worker
    Worker -- text of the PDF --> AI
    AI -- place of each value --> Worker
    Person -- corrects and approves --> App
    Worker -- signed webhook --> Other[Other system]
```

This is a demo project. The orders in `samples` are invented.

## The AI cannot make up a number

The AI does not write the values. For each field, it answers with a line of the PDF and the text to copy from it. Then the code does the rest:

- It looks for that text in that line. If it is not there, the field stays empty.
- It turns `1.179,60 €` or `Dec 21, 2026` into a value. If a text has two meanings, like `03/12/2026`, a person decides.
- It adds up the items, the shipping and the tax. If the result is not the total, nobody can approve the order.
- It remembers the place of each value, so the page can mark it in the PDF.

The AI can still choose the wrong text, for example the delivery date in place of the order date. That is why a person always approves.

## Run it

You need Docker.

```sh
docker compose up -d --wait
```

Open `http://localhost:3000`. There are examples on the page. Use `APP_PORT` to change the port.

It works without an AI: choose a field, click the value in the PDF, and the page goes to the next empty field.

### Connect the AI that you use

Any service with an OpenAI-compatible chat API and JSON schema output works. Copy `.env.example` to `.env`, set `AI_URL`, `AI_KEY` and `AI_MODEL`, and start again. The text of each PDF goes to that service, so choose one that you trust with the data of your customers.

If the AI fails three times, the person gets the empty form and a message.

### Connect the other system

Set `WEBHOOK_URL` and `WEBHOOK_SECRET`. Approved orders go there as JSON, with a signature. [order-bridge](https://github.com/LeoRodrigues290/order-bridge), my other project, can receive them. The worker tries again when the other system is not available. If it refuses the order, the page shows it, and a person can send it again.

## Measure an AI

`samples` has nine orders with the problems that real ones have: other number formats, a wrong total, an unclear date, a letter without a table, and a text that tells the AI to change the price. This command compares an AI with the correct answers:

```sh
AI_URL=... AI_KEY=... AI_MODEL=... npm run eval
```

It counts empty and wrong fields separately, because an empty field costs some seconds, and a wrong one can become a wrong order. See the [first results](docs/ai-evaluation.md).

## Decisions

- **The PDF opens in a separate thread** with a limit of memory and time. A file made to break the service stops only that thread.
- **The queue is in PostgreSQL.** The document and its job are saved in one transaction, so a crash cannot lose a file. Another service would only be necessary with much more volume.
- **The same rules run on the page and on the server.** The page helps the person, but the server decides.
- **S3 for the files.** On your computer, Docker starts a local copy of S3. On AWS, set `S3_BUCKET` and remove `S3_ENDPOINT`.

## Tests

You need Node 24.

```sh
npm ci
npm test                                          # reading and rules
docker compose -f compose.test.yml up -d --wait
npm run test:service                              # API, queue, database and storage
npx playwright install chromium
npm run demo:build && npm run demo:test           # the page in a browser, with accessibility checks
```

## Limits

- It reads PDFs with text. It does not read scans or photos.
- There is no login. Docker opens the page only on your computer. Before you put it on a network, add a login.
- It knows four currencies: USD, EUR, GBP and BRL. Discounts are not supported.
- order-bridge does not know shipping and tax yet, so its simulated ERP refuses orders that have them. It also refuses order numbers with a slash.
- I did not run it on AWS yet.

## License

[MIT](LICENSE)
