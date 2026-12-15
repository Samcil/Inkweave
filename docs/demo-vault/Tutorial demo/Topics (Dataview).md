---
tags:
  - index
exam: 2027-01-11
---

# Topics (Dataview)

The same list as [[Topics.base]], written as a Dataview query. Bases needs no code; Dataview gives more control.

```dataview
TABLE status AS "Status", tags AS "Tags", file.folder AS "Folder"
FROM "Tutorial demo"
WHERE status
SORT status ASC, file.name ASC
```

## Still learning

```dataview
LIST
FROM "Tutorial demo"
WHERE status = "learning"
SORT file.name ASC
```

## Inline query

Inline queries sit inside a sentence. The exam is on `= this.exam`, which is `= this.exam - date(today)` from today.
