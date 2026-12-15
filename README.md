# NTI Website — Frontend Only

This branch contains the static NTI website frontend copied from the `dist/` output of `feat/agentic-rag-pipeline`.

## Scope
- Static HTML pages, CSS, JavaScript, images, fonts, and other website assets.
- No Cloudflare Pages/Workers configuration, Wrangler setup, KV/Vectorize bindings, model configuration, or backend code.
- The Ask NTI widget UI is retained, but chat requests are intentionally disabled in this frontend-only build. No model or API is called.

## Run locally

Requires Python 3:

```bash
python -m http.server 5500
```

Then open [http://localhost:5500](http://localhost:5500).

Run the command from the repository root (the folder containing `index.html`). Do not open HTML files directly with `file://`; the website loads shared navigation/footer fragments and assets using HTTP.

## Backend integration
This branch is frontend-only. The team can connect the chatbot UI to the team's FastAPI service in a later integration change, after agreeing on the API request/response contract. No backend URL or model provider is configured here.
