---
"@neon-pixels/security": minor
---

`writeHeadersFile` with `append` now accepts an existing `Reporting-Endpoints` header that already names the same group and URL, and no longer writes it a second time, so a report-only policy can sit next to an enforced one that reports to the same place. A header with the group at a different URL, or without the group, is still refused, and the error says what to add. New `reportGroup` option sets the group name in `report-to` and `Reporting-Endpoints` (default `csp-endpoint`); an invalid name throws `HeadersFileError` with the new `invalid-report-group` code.
