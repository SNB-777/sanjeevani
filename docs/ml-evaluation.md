# Duplicate report review · duplicate-v1

**Synthetic evaluation only.** Two reports about the same group can inflate demand. Two groups waiting near the same landmark can look like one. The model ranks pairs for a coordinator. It never determines identity, changes a placement, or suppresses a report. Only verified incidents enter allocation.

## Data and split

[The generator](../training/generate.py) uses seed 41206. It creates 270 fictional local queues of five underlying incidents each. Entire queues are shuffled and split before sampling reports or forming pairs. No incident crosses splits. Each queue compares every unordered pair, including nearby unrelated groups. No negative sampling or geographic prefilter is used. The [interactive demo](../data/reports.json) is separate.

| Split | Incidents | Reports | Pairs | Same incident | Different |
|---|---:|---:|---:|---:|---:|
| Train | 800 | 1,987 | 11,460 | 1,574 | 9,886 |
| Validation | 200 | 488 | 2,764 | 376 | 2,388 |
| Test | 200 | 491 | 2,791 | 382 | 2,409 |
| Unseen wording | 150 | 383 | 2,280 | 316 | 1,964 |

These are assumptions for the simulation, not field estimates.

- Each queue shares a Delhi-area centre and a 100-minute incident window. Locations vary around that centre by roughly 100 m per axis. Each incident has 2–7 people, a visual cue, and a 25% chance of a step-free requirement. Most draw the same local landmark.
- Each incident generates two or three observations. Per-axis GPS noise has standard deviation 0.00043 degrees, rising to 0.0012 for 12% of observations. Delays are exponential with a 15-minute mean, truncated to minutes and capped at the end of the synthetic day. Counts are unchanged in five of eight draws, otherwise shifted by −1, +1 or +2.
- Reports sample English, Romanized Hindi/Hinglish and Hindi with weights 45/40/15. Descriptions are absent about 8% of the time, landmarks 24% and access 42%. Wording, omitted cues, landmark aliases, conflicting observations and random character deletion create ambiguity. The challenge queues use new sentence frames but share cue vocabulary and the same noise process.

## Model and comparison

The positive prevalence is about 14%. Always predicting different would yield 86.3% test accuracy and zero duplicate recall. We retained the generated imbalance and selected thresholds by validation F1. No test threshold search was used.

The ten symmetric inputs are integer Haversine metres, absolute minutes, absolute count gap, gap divided by the larger count, description similarity, landmark similarity, missing landmark, missing description, conflicting known access, and unknown access. Descriptions use lowercase, normalized whitespace and cosine similarity of sparse character 3–4 gram TF-IDF vectors (minimum document frequency 2). Landmark similarity uses Python SequenceMatcher in canonical string order. Missing text scores zero with a separate indicator. Unknown access never counts as agreement. IDs, templates, truth, language tags and review state stay out of the features.

[Offline training](../training/train.py) fits the vocabulary, IDF, standardization and L2 logistic regression on training records only. The score is sigmoid(intercept + weighted sum of standardized features). The JSON export folds scaling into the raw coefficients and intercept. For example, another 100 metres reduces the fitted log odds by about 1.40 with other features fixed. These associations are specific to this generator.

All methods see identical pairs. Validation selected distance ≤102 m, text cosine ≥0.03178, and logistic score ≥0.32375549. The three-part rule requires ≤150 m, ≤20 minutes and count difference ≤2, selected from 168 combinations. Scores at or above the model threshold are flagged. Every candidate remains available.

## Held-out results

AP means average precision. The binary rule has just two score levels, so its AP offers little ranking detail. Confusion counts use same incident as positive.

| Test method | Precision | Recall | F1 | AP | TN | FP | FN | TP |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Distance | .3511 | .6728 | .4614 | .3651 | 1,934 | 475 | 125 | 257 |
| Distance, time, size rule | .6310 | .6937 | .6608 | .4796 | 2,254 | 155 | 117 | 265 |
| Text | .1687 | .3272 | .2226 | .1562 | 1,793 | 616 | 257 | 125 |
| Logistic | .6253 | .7382 | .6771 | .7103 | 2,240 | 169 | 100 | 282 |

The rule had **higher precision**. Its hard cutoffs reject some remote pairs with matching counts and times. Logistic regression trades those cutoffs for a weighted score, finding 17 more duplicates at the cost of 14 more false positives. Its F1 advantage was only .0163. Shared templates and different languages make text alone especially weak.

| Unseen wording | Precision | Recall | F1 | AP | TN | FP | FN | TP |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Distance | .3283 | .6203 | .4294 | .3716 | 1,563 | 401 | 120 | 196 |
| Rule | .5559 | .5981 | .5762 | .3882 | 1,813 | 151 | 127 | 189 |
| Text | .1479 | .4399 | .2213 | .1940 | 1,163 | 801 | 177 | 139 |
| Logistic | .5583 | .7278 | .6319 | .6491 | 1,782 | 182 | 86 | 230 |

The challenge also changes incidents. Its F1 drop cannot be attributed to wording alone.

| Logistic test slice, both texts present | Pairs (positive) | Precision | Recall | F1 | AP |
|---|---:|---:|---:|---:|---:|
| English | 484 (66) | .5854 | .7273 | .6486 | .7236 |
| Romanized Hindi/Hinglish | 364 (48) | .6094 | .8125 | .6964 | .6941 |
| Hindi | 43 (8) | .5000 | .6250 | .5556 | .7845 |
| Different language categories | 1,433 (201) | .6607 | .7363 | .6965 | .7238 |

Small samples, correlated pairs and repeated sentence frames preclude a language performance claim. Character overlap does not translate between scripts or reliably interpret negation.

## Errors and validation needs

- **False positive, .376.** Two separate groups of five were reported ten minutes and 213 m apart. One report described a yellow tarp, the other blue bags. Both landmarks were missing. Count and time agreement outweighed the weak text evidence.
- **False negative, .225.** Reports about one incident were 167 m and 21 minutes apart. Counts were three and four, one description was empty, and the landmark spellings were almost identical. The location and count gaps outweighed that match.

No real records were used. All simulated incidents have multiple observations, and synthetic queues fix the prevalence and geography. Scores are uncalibrated for real operations. Before field use, obtain appropriately governed and independently adjudicated examples, include single-report incidents, split by incident, geography and time, and measure missed candidates, false links, language disparities, reviewer workload and downstream allocation errors. Validate thresholds and calibration prospectively with coordinators.

## Reproduction and deployment

From the repository root after installing the pinned Python requirements, use PowerShell 5.1.

```powershell
$env:PYTHONUTF8 = '1'
.\.venv\Scripts\python.exe -m training.train
.\.venv\Scripts\python.exe -m pytest -q
node --test tests/report-state.mjs
```

Training rewrites [duplicate-v1.json](../backend/duplicate-v1.json). Restart the API to load a replacement. The recorded Windows run took 0.644 s for training feature extraction and fitting, excluding imports, generation and evaluation. The artifact contains 1,169 n-grams and occupies 30,499 bytes. Maximum absolute score difference from scikit-learn was 4.45 × 10⁻¹⁶ or less across both held-out sets. Warm local ranking of 14 candidates over 100 iterations took 1.14 ms median and 1.83 ms p95, excluding HTTP and cold start.

[Runtime inference](../backend/matching.py) uses the Python standard library and a lazily cached, schema-checked JSON file. No pickle, model download or runtime training is needed. If loading fails, a labeled rule uses the three validation cutoffs without an ML score. A future deployment can omit training-only packages from inference. The shared allocation service still uses OR-Tools. Lambda size, cold starts and production load have not been measured.
