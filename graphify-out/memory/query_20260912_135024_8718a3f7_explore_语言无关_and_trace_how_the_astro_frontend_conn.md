---
type: "query"
date: "2026-09-12T13:50:24.546389+00:00"
question: "Explore 语言无关 and trace how the Astro frontend connects to the markdown catalogs"
contributor: "graphify"
outcome: "useful"
source_nodes: ["语言无关", "src_pages_books", "scripts_parse_repo_js", "src_components_searchmodal"]
---

# Q: Explore 语言无关 and trace how the Astro frontend connects to the markdown catalogs

## Answer

语言无关 (books/free-programming-books-zh.md:L86, degree 23) is the Chinese subject taxonomy hub mirroring English BY SUBJECT. The Astro frontend (src/pages/*.astro, src/components/*) forms the Astro Web App Frontend community, connected to the markdown catalogs through scripts/parse-repo.js which compiles all markdown lists into src/data/catalog.json consumed by books.astro, courses.astro, and SearchModal.tsx.

## Outcome

- Signal: useful

## Source Nodes

- 语言无关
- src_pages_books
- scripts_parse_repo_js
- src_components_searchmodal