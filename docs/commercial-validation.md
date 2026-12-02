# HAYSA commercial validation

## Public restaurant data

| Source | What it supports | Decision |
| --- | --- | --- |
| [Taigel, Restaurant Sales Data with Features, version 1](https://doi.org/10.17632/xv5kp6mxv7.1) and [ddop YAZ distribution](https://d3group.github.io/ddop/modules/auto_generated/ddop.datasets.load_yaz.html) | Daily servings for seven items from one Stuttgart restaurant. The pinned research copy contains 765 consecutive dates | Use for offline item-demand benchmarking under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with attribution and a record of transformations. It contains no verified reservation, walk-in, buyer identity, inventory movement, stockout, waste, lead time or cost history |
| [Kaggle Recruit Restaurant Visitor Forecasting](https://www.kaggle.com/competitions/recruit-restaurant-visitor-forecasting/data) | Restaurant visitor counts and dated bookings from Recruit sources. Coverage differs between sources | Candidate for reservation forecasting. Defer use until commercial development rights are explicitly verified under the [competition rules](https://www.kaggle.com/competitions/recruit-restaurant-visitor-forecasting/rules) |
| [NYC Restaurant Inspection Results](https://catalog.data.gov/dataset/dohmh-new-york-city-restaurant-inspection-results) | Administrative inspection and violation reporting. The catalog documents capture and data-entry caveats | Evaluate only for inspection reporting. It lacks demand, customer and inventory outcomes. Review portal terms before reuse |
| [Restaurant Sample Database](https://databasesample.com/datasets/restaurant-sample-database) | Generated orders, reservations, payments and customer records, published as CC0 | Candidate for synthetic reporting and segmentation regression. Generated purchase and customer behavior cannot establish operational accuracy |

Public benchmark results measure transferability only after testing on
authorized venue histories. Synthetic fixtures measure application behavior.
Venue validation requires authorized operational history with coverage for
closures, stockouts, missing days and venue-local business dates. Inventory
validation also needs recipe versions, lot movements and lead-time records.
Segmentation needs an authorized stable customer key, consent and retention
rules, and an evaluation window with known visit capture.

## Reproduce the YAZ item benchmark

Obtain [yaz_data.csv](https://raw.githubusercontent.com/d3group/ddop/fad8f7f319ad1afb96fe7962cd146cb423d178be/ddop/datasets/data/yaz_data.csv)
and [yaz_target.csv](https://raw.githubusercontent.com/d3group/ddop/fad8f7f319ad1afb96fe7962cd146cb423d178be/ddop/datasets/data/yaz_target.csv)
from the pinned ddop revision. Keep the CSVs outside the repository. The
direct publisher download was unavailable in the development environment.
The script verifies the hashes of the pinned research copy and pairs
dates with the corresponding item servings. It discards precomputed
features and weather, preserves observed zeros, and rejects date gaps.

```powershell
python server/forecast/benchmark_yaz.py <date-csv-path> <target-csv-path> --item all --days 28
```

Each evaluation date uses only the prior 84 observed days. The model
selection holdout is inside that history. Compare the served policy with
last week's value at each evaluation date and inspect MAE, RMSE, bias, and
weekday sample counts. The four-week comparison forecasts the mean of
the previous four matching weekdays and uses only observations available
at the forecast origin.

All seven items used the same 28 evaluation days from 2015-10-11 through
2015-11-07, with four observations per weekday per item. Errors are in
servings and each cell gives MAE / RMSE.

| Item | Served selection policy | Last week | Four-week weekday mean |
| --- | ---: | ---: | ---: |
| Calamari | 1.42 / 1.70 | 2.29 / 2.79 | 1.57 / 1.91 |
| Fish | 2.03 / 2.44 | 2.07 / 2.58 | 1.88 / 2.12 |
| Shrimp | 3.32 / 4.22 | 4.61 / 5.53 | 3.58 / 4.47 |
| Chicken | 11.61 / 14.90 | 11.07 / 13.64 | 9.54 / 12.27 |
| Koefte | 10.34 / 13.48 | 10.96 / 13.97 | 8.49 / 11.14 |
| Lamb | 10.76 / 14.18 | 12.46 / 14.67 | 10.16 / 13.79 |
| Steak | 10.08 / 13.15 | 9.89 / 12.88 | 9.78 / 12.10 |

The steak policy selected the forest on 20 days. On those same days the
forest's MAE was 8.66 versus 8.40 for last week. The other eight used the
baseline. Saturday contributed the largest adverse weekday difference
(25.06 vs 18.75 MAE across four Saturdays), partially offset by better
Wednesday performance. This identifies where the forecast missed. The
data cannot establish the underlying operating cause. The four-week mean
merits evaluation in separate periods and venues before any promotion.
The serving policy remains unchanged.

## Staging acceptance

- **SMS.** The browser fixture checks the Supabase verification endpoint's
  429 response locally. For hosted acceptance, obtain approved staging
  Phone Auth and provider setup. Keep the provider secret in Supabase
  configuration, review server-side send and verify limits, and use a
  short-lived approved staging test number first. Remove it after the run.
  Treat that run and any separately approved live delivery check as
  distinct evidence. [Supabase test flows](https://supabase.com/docs/guides/auth/testing-auth-flows)
  and [rate limits](https://supabase.com/docs/guides/auth/rate-limits)
- **Payments.** Stripe is a sandbox candidate pending provider approval.
  Use an isolated sandbox and private server-side credentials. Bind each
  payment to the stored venue, merchant account, order or reservation,
  currency, and integer amount. Verify signatures over raw request bytes
  with the official SDK. Store event IDs durably before acknowledgment
  and use stable outbound idempotency keys. Accept asynchronous status
  updates only after matching provider and HAYSA identifiers. Test
  duplicate delivery, delayed or reordered events, amount mismatch,
  partial refunds, timeouts, reconciliation, and role denial.
  [Stripe sandboxes](https://docs.stripe.com/testing-use-cases),
  [webhooks](https://docs.stripe.com/webhooks) and [refunds](https://docs.stripe.com/refunds)
- **Cross-app fixtures.** Use private staging Auth Admin configuration
  for temporary users. Assign a run marker before provisioning and
  verify removal of users and venue fixtures following success or failure.
  The existing harness handles its temporary password user. Venue fixtures
  and hosted browser acceptance still need the approved credentials and
  a cleanup path for interrupted runs.
- **Guest identity.** Portal reservations and the loyalty ledger reference
  the Auth user. Directory profiles currently have independent IDs.
  Before displaying customer-specific metrics, require a verified link,
  venue authorization and a recorded consent, revocation and audit path.
  A directory phone or name match cannot establish ownership.
