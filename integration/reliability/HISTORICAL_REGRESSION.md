# Ask NTI historical offline regression

The 91 recovered questions are versioned in `tests/fixtures/historical-questions.json`. Keep historical wording, including spelling and mixed-language variants, unless correcting a transcription error. The first 18 retain the original order. The fixture includes the question about making a PCB and the question about a PCB course in a scholarship; related lab evidence must not create a course.

Run from the repository root with Node 24:

```sh
python3 scripts/build-track-requirements.py
node --test tests/historical-regression.mjs tests/reliability.test.mjs
```

The runner exercises the Worker handler, structured catalog outcomes, exact URL scopes, program-specific comparison evidence, and the pinned 1,123-chunk corpus via real offline BM25. Model plans and selected generated claims are injected fixtures. No cloud embeddings, vector calls, inference or network requests occur. An offline pass measures the given assertion, not end-to-end answer quality from a real LLM. Five personalized-advisor cases are explicitly skipped pending that feature. The original 18-turn replay also skips its three deferred advisor interactions.

Do not run these 91 questions against live inference unless specifically authorized; use the small live verification set recorded for a release.
