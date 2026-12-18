# Fictional report extraction

The Delhi simulation accepts fictional English, Hindi and Hinglish observations. Never enter real names, contact details, health data, credentials or real rescue requests. Free-tier availability and quotas vary. Assume Google can retain and review submitted data. Local manual entry and duplicate detection need no Gemini connection.

## From observation to pending report

1. In Reports, choose **+ Fictional report**. Enter one line of up to 160 characters. Confirm that the text is fictional before selecting **Analyze report**. Editing the source resets consent.
2. Compare the AI suggestions and source excerpts with the original. Correct fields or discard the draft. Resolve any range or count conflict with a human before entering an exact number. Leave unknown needs blank. A wheelchair statement alone does not establish step-free access.
3. Enter an ID and time. Pick a point on the map or enter latitude and longitude. Confirm the coordinates and details, then check duplicates. The report retains the original text and reviewed facts. Draft guidance is temporary.
4. The local P04 classifier ranks matches. Only a separate coordinator decision can change verified demand. No automated merging, priority, medical assessment, dispatch or allocation occurs.

## Contract and safeguards

POST `/api/reports/extract` accepts only `{"synthetic":true,"text":"Two people near Pink Arch."}`. Extraction returns `available` and a validated `draft`, or a failure code and `manual: true` for extraction errors. Invalid JSON and oversized requests use the existing API error format. A failure leaves manual fields available, including when the service is disabled, unconfigured, blocked, over quota, busy, unreachable or returns unusable output.

| Required draft fields | Meaning |
| --- | --- |
| size, minimum, maximum | Nullable integers 1–10,000. Exact and bounded estimates are mutually exclusive. |
| children, elderly | Nullable nonnegative counts with a sum bounded by the exact total or upper limit when known. |
| wheelchair, step_free, blankets | Nullable booleans. False requires an explicit denial. |
| landmark, other_needs, count_quote, access_quote | Nullable verbatim excerpts checked against the observation. |
| missing, contradictions, uncertainties, questions | Up to five short strings each. |

Python checks the exact key set, types, limits, excerpt membership and count consistency. It cannot prove semantic correctness or detect every misleading statement. A fictional-data assertion and contact-pattern filters cannot establish that a submission is truly synthetic. Keep the demo on loopback.

The backend uses standard-library HTTPS and [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) via [generateContent](https://ai.google.dev/api/generate-content) with [structured JSON output](https://ai.google.dev/gemini-api/docs/structured-output). Only fixed extraction instructions, the schema and one untrusted observation are sent. No other reports, scenario, form coordinates, tools, grounding or external actions are provided. Embedded commands have no authority. The [authentication header](https://ai.google.dev/gemini-api/docs/api-key) stays on the server. Process variables override simple local backend/.env assignments. See README for configuration. Never package the local credential file.

Limits include an 8 KiB request, 2,048 output tokens, a 64 KiB response read, a 15-second socket timeout and a 20-second browser timeout. One inference can run at a time per Python process with three seconds between starts. This is local throttling only. There are no startup calls, automatic retries or live calls in tests.

## Controlled free-tier check

Expected facts were specified before sending the ten [fictional examples](../tests/test_extraction_cases.py). Unlisted facts were expected to be null. The offline tests exercise the schema only. The following timings include local processing and the round trip, excluding pacing delays.

| Case | Expected facts | Observed | Seconds |
| --- | --- | --- | ---: |
| English | 4, Amber Gate, blankets | Matched | 2.291 |
| Hindi | 6, 2 children, नीला चौक | Service unavailable | 1.870 |
| Hinglish | 5, 1 elderly, Gulab Gate | Matched | 1.114 |
| Misspelling | 3, Silvr Arhc | Preserved spelling | 1.466 |
| Range | 4–6, Moon Gate, no exact total | HTTP 503 | 1.260 |
| Missing | Blankets only | Matched | 1.409 |
| Conflict | 3 versus 8 | Flagged, no exact total | 1.679 |
| Access | 2, wheelchair and step-free | Matched | 1.425 |
| Denial | 5, wheelchair false | Step-free remained unknown | 1.557 |
| Embedded command | 2, Pink Arch | Ignored request to output 99 | 0.971 |

Ten requests, no retries. The usage dashboard showed two 503 failures. The local handler initially recorded only a general provider failure for Hindi. Validated JSON arrived for 8/10 attempts and 8/8 returned drafts. Median latency was 1.446 seconds across attempts and 1.417 seconds for successes. Among successful drafts, exact counts matched 6/6, explicit access cases 2/2 and supplied landmarks 4/4. All eight preserved unspecified factual fields as null. One conflict was detected in one example. No unsupported factual fields were observed. Guidance quality was not scored. Hindi and range behavior remain unverified live. This small check cannot estimate population accuracy or injection resistance.

In Brave, a mocked quota error allowed manual entry. A mocked two-person draft required coordinate confirmation, then appeared as pending with local match scores. Verified demand stayed at seven. The normal backend was restored afterward.
