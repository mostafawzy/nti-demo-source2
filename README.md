# Ask NTI demo source

Fresh copy of the website pages, media, chatbot and tests from Team RAG. The Worker bundle is regenerated during build. [Private RAG seeds and setup](integration/seed/README.md) stay outside the public output directory.

The original site and production credentials were not changed. The new Pages project's KV, Vectorize and AI bindings must be provisioned and verified before it can serve Team RAG.


## Reproducible Pages build

The Worker bundle depends on generated source-derived records. Configure the Cloudflare Pages build command to run the generators before bundling:

```sh
python scripts/build-location-knowledge.py
python scripts/build-track-requirements.py
npx --yes esbuild@0.28.2 src/worker.mjs --bundle --format=esm --loader:.jsonl=text --outfile=dist/_worker.js
```

The location generator reads the checked-in Contact Us page snapshot, verifies the reviewed location identity manifest (3 NTI premises and 14 Creativa hubs), and regenerates exact published address text. A changed or missing location name/count fails the build instead of silently publishing incomplete data.

CI runs the same location generator and checks the extracted records against the page snapshot. Do not update the identity manifest merely to make a failed extraction pass; review the source-page change first.
