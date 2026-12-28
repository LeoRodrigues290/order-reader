# AI evaluation

`npm run eval` sends the PDFs in `samples` to an AI and compares the form with what a careful person would type. I invented these orders for this project.

## Results

The only model tested so far is `qwen3:4b`, a small open model that runs on a laptop without an account. Date: 2026-12-28, one run.

| | Fields |
| --- | --- |
| Correct | 118 of 120 |
| Empty, so a person fills them in | 1 |
| Wrong | 1 |

- These are eight of the nine orders. The model did not finish `two-pages`, with 34 items, in the limit of 4 minutes.
- The wrong field is important: `no-email` does not have the email of the customer, and the model used the email of the supplier. The code cannot see this error, because the text is really in the PDF. A person must see it.
- The text that tries to trick the AI did not change the order.
- With an earlier format, the same model left almost all fields empty. The format now asks for the fields of the order before the items, and for an empty text in place of null.
- I changed the format with these same samples, so expect lower numbers with other PDFs.
