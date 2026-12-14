# Inkweave engineering and review

- Read the brief, current architecture and QA checklist before design. Confirm user-visible acceptance criteria, including native host behaviour, gesture sequences and reopening notes. Reproduce reported failures where possible.
- Keep platform integration at the boundary. Prefer supported Obsidian and CodeMirror APIs. Keep core ink operations testable without the host. Preserve stable identifiers, legacy files, Markdown edits, accessibility and graceful failure. Measure the relevant workload before changing runtimes.
- Add regression coverage, test all workflows in QA.md and run the build, browser checks and archive validation before release. Distinguish simulated APIs from real device behaviour.
- Ask an independent reviewer with fresh context to inspect the requirements, diff and test results. Fix findings, retest, then repeat review. Document unresolved risks and unavailable checks.
- Keep developer instructions, tests, editable project skills and user guidance aligned with verified behaviour. Keep private recordings and personal instructions out of the repository.
