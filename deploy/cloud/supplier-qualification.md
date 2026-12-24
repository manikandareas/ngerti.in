# Disposable Computer qualification

Copy this blank worksheet to restricted storage for each probe. Record UTC timestamps and sanitized evidence references. Keep credentials, payment details, raw payloads and user content out of the worksheet. Use synthetic input and a dedicated supplier workspace. Leave the probe unstarted until there is an approved spending ceiling and a person responsible for cleanup.

## Before starting

| Field | Planned value |
| --- | --- |
| Owner, date, environment and application revision | |
| Approval reference, currency, maximum cost and stop time | |
| Supplier and isolated workspace reference | |
| Template digest, runtime, Pi and CLI revisions | |
| SDK and adapter revision | Repository pin is `@insforge/instabox-sdk` 0.3.0. Record the actual build. |
| Allowed workspace specs and quote reference | |
| Requested spec | 2 vCPU, 4,096 MiB RAM and 20 GiB persistent disk |
| Independent runtime deadline and cleanup owner | |

Stop on an unexpected size, cost or deadline. Reconcile an ambiguous order before retrying. Keep outstanding resources on the cleanup list until the supplier confirms deletion.

## Observations

| Measurement | Result | Evidence reference |
| --- | --- | --- |
| Order ID, operation reference and returned spec | | |
| Request, boot and authenticated join times, cold latency in ms | | |
| Explicit pause, read without wake, resume, warm latency in ms | | |
| Pi tool round trip and cancellation | | |
| Backend loss, enforced cutoff and last observed activity | | |
| Disk persistence, isolated restore and version rollback | | |
| Tenant separation and restricted network access | | |
| Observed processing and storage locations | | |
| Invoice reference, currency, active time, paused disk and other charges | | |
| Difference from quote and final amount against ceiling | | |
| Machine, disk and snapshot deletion receipts with timestamps | | |
| Final inventory, outstanding charges and cleanup owner sign-off | | |
| Decision, reviewer, date and unresolved limitations | Unmeasured | |
