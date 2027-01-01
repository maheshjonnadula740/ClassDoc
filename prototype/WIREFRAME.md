# ClassHub — UI Wireframe & Visual Hierarchy Blueprint

A concise layout and hierarchy specification matching `STYLESEED.md`. Designed so every view answers **"What matters most right now?"** in under 2 seconds.

---

## 1. Visual Hierarchy Pyramid

| Tier | Role | Visual Treatment | Examples |
|---|---|---|---|
| **L1 — Primary** | What needs action or attention first | `22–26px / 600`, ink `#18181b`, generous top/bottom air | Page title, metric values, primary `Submit`/`Publish` CTA |
| **L2 — Secondary** | Scannable content items | `14.5px / 500` on `#ffffff` surface with `1px #e7e5e4` border | Material title, assignment row, announcement headline |
| **L3 — Tertiary** | Supporting context & metadata | `11–12px / 400–600`, muted `#6b7280`, `tabular-nums` | Section kickers, timestamps, roll numbers, footer scope |

---

## 2. Global Shell (Desktop `≥ 720px`)

```text
+----------------------------------------------------------------------+
| ClassHub   [Overview] Materials Announcements Assignments Timetable  |
|            Pages                                  [Account ▼] [Sign] |
+----------------------------------------------------------------------+
|  L1  Page Title (22px, 600)                      [Right-aligned pill]|
|  L3  Role · Rank · Section context (13px, muted)                     |
|  ------------------------------------------------------------------  |
|                                                                      |
|  (Page Content — centered max-width 960px, 24–36px section rhythm)   |
|                                                                      |
+----------------------------------------------------------------------+
| ClassHub prototype · Local SQLite           Rank 10 · Student · SecA |
+----------------------------------------------------------------------+
```

### Mobile Reflow (`≤ 720px`)

```text
+-----------------------------------+
| ClassHub           [Account ▼]    |
| Overview  Materials  Announcements|
| Assignments  Timetable  Pages     |
+-----------------------------------+
| Page Title                        |
| Subtitle                          |
| --------------------------------- |
| Single-column stacked cards       |
| Wide tables scroll in .table-wrap |
+-----------------------------------+
```

---

## 3. Core Screen Wireframes

### Overview
```text
+------------------+  +------------------+  +------------------+
|  3               |  |  2               |  |  2               |
|  Shared material |  |  Pending tasks   |  |  Announcements   |
+------------------+  +------------------+  +------------------+

RECENT ANNOUNCEMENTS (1.3fr)          UPCOMING DEADLINES (1fr)
+-------------------------------+     +------------------------+
| Headline             27 Dec   |     | Assignment      20 pts |
| 2-line body summary...        |     | AI301 · Due in 3 days  |
| Author · Sec A, B, C          |     +------------------------+
+-------------------------------+     | Query Plan      15 pts |
| Lab moved to Rm 402  28 Dec   |     | CS302 · Due in 6 days  |
+-------------------------------+     +------------------------+
```

### Assignments (Role-Aware Detail)
```text
[+ Create assignment]   <-- Shown only when rank >= 30 (Faculty/Admin)

+----------------------------------------------------------------------+
| Regularization Comparison Write-up                  [20 pts] [AI301] |
| Due in 3 days · SEC A, SEC B, SEC C                                  |
| Instructions paragraph...                                            |
|                                                                      |
|  +-- Student View (Rank 10/20) -----------------------------------+  |
|  | Write your response [Textarea]              [Submit response]  |  |
|  +----------------------------------------------------------------+  |
|                                                                      |
|  +-- Faculty/Admin View (Rank >= 30) -----------------------------+  |
|  | Submissions (1)                                                |  |
|  | Karthik Nair (23AIML118 · SEC B)                    [18 / 20]  |  |
|  | Student answer text...                                         |  |
|  | Feedback [Full-width textarea]                                 |  |
|  | Marks [18] / 20   [Save grade]                                 |  |
|  +----------------------------------------------------------------+  |
+----------------------------------------------------------------------+
```

### Pages, Stack & Rank Hierarchy
```text
+------------+ +------------+ +------------+ +------------+ +----------+
| Auth       | | Database   | | Storage    | | CDN / CDS  | | CMS      |
| local-auth | | sqlite     | | url-links  | | not-set    | | sqlite   |
+------------+ +------------+ +------------+ +------------+ +----------+

RANK HIERARCHY (Abstraction Matrix)
+--------+------------+------------------------------------------------+
| Rank   | Role       | Capabilities                                   |
| 10     | Student    | Read own section · Submit assignments          |
| 20     | CR Admin   | + Post/manage own section notices · CMS drafts |
| 30     | Faculty    | + Publish materials · Create/grade assignments |
| 40     | Main Admin | Global control across all sections & ranks     |
+--------+------------+------------------------------------------------+

[+ New CMS page]        <-- Shown only when rank >= 20
```

---

## 4. Authorization Flow (Simple Mental Model)

```mermaid
flowchart LR
    REQ["HTTP Request"] --> AUTH["Verify HMAC Cookie or Supabase JWT"]
    AUTH --> USER["Load User + Rank (10..40)"]
    USER --> RBAC["can(user, action, resource)"]
    RBAC -->|Allow| DB["SQLite / Postgres / TiDB"]
    RBAC -->|Deny| ERR["403 Forbidden"]
```
