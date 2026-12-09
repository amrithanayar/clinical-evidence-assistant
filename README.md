# Clinical Evidence Assistant (Asterix take-home)

## Run it

```bash
npm install
cp .env.example .env   # add your keys
npm run ingest
npm start              # POST http://localhost:3000/ask
```

```bash
curl -s localhost:3000/ask -H 'content-type: application/json' -d '{"question":"Is there a safety warning about head lice treatments and fire?"}'
```

### Environment variables
| Name | Required | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | yes | Answer generation and claim verification |
| `ANSWER_MODEL` | no | Defaults to `claude-sonnet-5-5` |
| `EMBEDDINGS_API_KEY` | TBD | Embeddings for retrieval |
| `PORT` | no | Defaults to 3000 |

## Pipeline
<!-- diagram -->

## Corpus included
<!-- which Green Book chapters, all DSUs, practice protocol -->

## Decisions
<!-- chunking, retrieval, models, citation checks, declining -->

## What I cut / next steps

## Known failures

## Evaluation
See `eval/results.md`.

## AI usage
See `AI_NOTES.md`.

## Attribution
Contains public sector information licensed under the Open Government Licence v3.0.
