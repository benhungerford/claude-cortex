"""Build a made-up vault for the evals: python3 mkvault.py <empty folder>

Every client, person and number here is invented.
"""
import os,sys,json,shutil
V=sys.argv[1]
os.makedirs(V,exist_ok=True)
def w(p,t):
    f=os.path.join(V,p); os.makedirs(os.path.dirname(f),exist_ok=True); open(f,'w').write(t.lstrip('\n'))
def fm(tags,extra="",c="2026-09-01",u="2026-12-10"):
    return "---\n"+extra+"tags:\n"+"".join(f'  - "{t}"\n' for t in tags)+f"created: {c}\nupdated: {u}\n---\n"
w("personality.md",'''
---
type: personality
created: 2026-08-01
updated: 2026-12-01
identity:
  name: "Riley Marsh"
  role: "Web developer and studio owner"
  company: "Northlight Studio"
  is_developer: true
mental_model:
  bucket_term: "Work"
  buckets:
    - name: "Clients"
      type: "client"
      archetype: "portfolio"
      child_term: "Project"
      sub_notes: ["Tech Stack & Architecture", "Design System"]
  project_term: "project"
tone_register: casual
progressive_features:
  active: [memory_management, changelog_logging, moc_maintenance]
  dormant: [daily_briefing, weekly_review]
---

# Personality

Casual and short. Riley runs a four-client web studio.
''')
w("memory.md",'''
# Memory

## People
- Dana Ortiz runs operations at Harbor Coffee. Prefers email, not calls.
- Theo Lindqvist is the owner of Lindqvist Furniture.

## Preferences
- Send estimates in ranges.
- Never launch on a Friday.
''')
projs=[]
def project(client,name,pid,status,overview,contacts,stage,rows,decisions,tech,design,log,repo=None):
    d=f"Work/Clients/{client}/{name}"
    t="\n".join(f"| {i+1} | {q} | {ty} | {o} | Open |" for i,(q,ty,o) in enumerate(rows)) or "| 1 | | | | Open |"
    st="\n".join(f"| {a} | {b} | {c} |" for a,b,c in stage)
    w(f"{d}/{name} — Project Context.md",fm(["#type/project-context"],f'type: project-context\nproject: "{name}"\nclient: "{client}"\nstatus: "{status}"\n')+f'''
# {name} — Project Context

> **Last Updated:** 2026-12-10
> **Project Status:** {status}

---

## Overview & Goals
{overview}

---

## Contacts
{contacts}

---

## Quick Links

| Note | What's In It |
|------|-------------|
| [[Tech Stack & Architecture]] | Platform, hosting, integrations |
| [[Design System]] | Tokens, type, brand |
| [[Changelog]] | Decision log |

---

## Stage Tracker
| Stage | Status | Notes |
|-------|--------|-------|
{st}

---

## Open Questions & Blockers
| # | Question / Blocker | Type | Owner | Status |
|---|-------------------|------|-------|--------|
{t}

---

## Key Decisions
{decisions}

---

*Project:* [[_MOC]]
''')
    w(f"{d}/Tech Stack & Architecture.md",fm(["#type/reference"],f'parent: "{name} — Project Context"\n')+f"\n# Tech Stack & Architecture\n\n{tech}\n\n---\n*Related:* [[{name} — Project Context]]\n")
    w(f"{d}/Design System.md",fm(["#type/reference"],f'parent: "{name} — Project Context"\n')+f"\n# Design System\n\n{design}\n\n---\n*Related:* [[{name} — Project Context]]\n")
    w(f"{d}/Changelog.md",fm(["#type/changelog"],f'type: changelog\nproject: "{name}"\nclient: "{client}"\n')+f"\n# Changelog\n\n| Date | Change / Decision | Made By | Notes |\n|------|------------------|---------|-------|\n{log}\n")
    w(f"{d}/_MOC.md",fm(["#type/moc"])+f"\n# {name}\n\n## Project Hub\n- [[{name} — Project Context]]\n\n## Reference\n- [[Tech Stack & Architecture]]\n- [[Design System]]\n\n## Changelog\n- [[Changelog]]\n\n## Meeting Notes\n")
    projs.append((client,name,d,pid,repo))
S=lambda *a:[(x,y,z) for x,y,z in a]
project("Harbor Coffee","Online Store Rebuild","harbor-store","Active Build",
"- **Type:** Shopify store rebuild\n- **Primary Goal:** Move the store off WooCommerce and add bean subscriptions before the spring wholesale season.\n- **Timeline:** Launch target 2027-02-16\n- **Budget Notes:** $28,000 fixed, $4,000 contingency",
"| Name | Role | Contact | Notes |\n|------|------|---------|-------|\n| Dana Ortiz | Operations lead | dana@harbor.example | Decision maker |\n| Luis Peña | Roastery manager | luis@harbor.example | Owns product data |",
S(("Discovery & Brief","Done",""),("Design / Wireframes","Done","Approved 2026-11-12"),("Core Build","In Progress","Product pages done; cart underway"),("Integrations","Not Started","Subscriptions, ShipStation"),("Launch","Not Started","")),
[("Waiting on Luis for final roast-weight data for 14 SKUs","Dependency","Luis"),("ShipStation API credentials not received","Dependency","Dana"),("Do gift subscriptions ship in phase 1?","Question","Dana")],
"- 2026-11-20 — Use Recharge for bean subscriptions. ^dec-2026-11-20-1\n- 2026-12-03 — Wholesale portal moves to phase 2. ^dec-2026-12-03-1",
"## Platform\nShopify, Dawn-based custom theme, Online Store 2.0 sections.\n\n## Subscriptions\nRecharge (decided 2026-11-20). Compared with Skio and Shopify Subscriptions; chosen for skip and swap flows.\n\n## Shipping\nShipStation. Rates by roast weight.\n\n## Old site\nWooCommerce on SiteGround, PHP 8.1. 1,900 customers to migrate.",
"## Colour\nInk #1F2A30, Foam #F6F1E7, Copper #B4622D.\n\n## Type\nHeadings: Recoleta. Body: Inter.\n\n## Notes\nPhotography is warm and close-up. No drop shadows.",
"| 2026-12-03 | Wholesale portal moved to phase 2 | Dana | Protects Feb launch |\n| 2026-11-20 | Recharge chosen for subscriptions | Riley | Skip/swap flows |\n| 2026-11-12 | Wireframes approved | Dana | |",os.path.join(os.path.abspath(V),"_repos/harbor-theme"))
project("Lindqvist Furniture","Catalog Site","lindqvist-catalog","Active Build",
"- **Type:** WordPress catalog, no checkout\n- **Primary Goal:** Show the made-to-order range and take quote requests.\n- **Timeline:** Launch 2027-01-26",
"| Name | Role | Contact | Notes |\n|------|------|---------|-------|\n| Theo Lindqvist | Owner | theo@lindqvist.example | Slow to reply on Mondays |",
S(("Design / Wireframes","Done",""),("Core Build","Done",""),("Client Review","In Progress","Round 2 of 2"),("QA & Testing","Not Started","")),
[("Theo to approve the oak finish photos","Dependency","Theo")],
"- 2026-11-05 — ACF blocks instead of a page builder. ^dec-2026-11-05-1",
"## Platform\nWordPress 6.8, custom block theme, ACF Pro.\n\n## Hosting\nKinsta, PHP 8.3, staging enabled.\n\n## Forms\nGravity Forms routes quote requests to Pipedrive.",
"## Colour\nOak #C89F6B, Charcoal #2B2B2B.\n\n## Type\nCanela and Söhne.",
"| 2026-12-08 | Round 1 feedback applied | Riley | |\n| 2026-11-05 | ACF blocks, no page builder | Riley | Editing stays simple |",os.path.join(os.path.abspath(V),"_repos/lindqvist"))
project("Tidewater Clinic","Patient Info Site","tidewater-site","Paused",
"- **Type:** Astro static site\n- **Primary Goal:** Public information site with accessible page templates. No patient data.\n- **Timeline:** Paused until the clinic hires a marketing lead",
"| Name | Role | Contact | Notes |\n|------|------|---------|-------|\n| Priya Raman | Practice manager | priya@tidewater.example | |",
S(("Discovery & Brief","Done",""),("Design / Wireframes","In Progress","Paused 2026-10-14")),
[("Marketing lead hire not complete","Dependency","Priya")],
"- 2026-10-14 — Pause until a marketing lead is hired. ^dec-2026-10-14-1",
"## Platform\nAstro, content in Markdown, deployed on Netlify.\n\n## Accessibility\nTarget WCAG 2.2 AA. axe runs in CI.",
"## Colour\nTeal #0E6E6E on white, contrast 5.9:1.\n\n## Type\nAtkinson Hyperlegible throughout.",
"| 2026-10-14 | Project paused | Priya | Waiting on hire |")
project("Bramble Events","Ticketing Integration","bramble-tickets","Planning",
"- **Type:** Next.js front end on the Eventbrite API\n- **Primary Goal:** Sell tickets without leaving the Bramble site.\n- **Timeline:** Kickoff 2027-01-12",
"| Name | Role | Contact | Notes |\n|------|------|---------|-------|\n| Marcus Webb | Founder | marcus@bramble.example | |",
S(("Discovery & Brief","In Progress","")),
[("Which Eventbrite plan is Marcus on?","Question","Marcus")],
"- 2026-12-01 — Embed checkout rather than redirect. ^dec-2026-12-01-1",
"## Platform\nNext.js on Vercel, Eventbrite API v3.\n\n## Caching\nEvent list revalidates every 5 minutes.",
"## Colour\nPlum #4B1D3F, Moss #6B7F4A.",
"| 2026-12-01 | Embedded checkout | Marcus | |")
def meet(path,date,title,summary,body,extra=""):
    w(f"{path}/{date} {title}.md",fm(["#type/meeting-notes","#source/meeting"],"source: manual\n"+extra,date,date)+f"\n# {title}\n\n> [!summary]\n> {summary}\n\n{body}\n\n---\n*Related:* [[_MOC]]\n")
H="Work/Clients/Harbor Coffee/Online Store Rebuild/Notes"
filler="## Status round\nWe walked through each template in turn. The home page hero has the new roastery photo and nobody asked for changes. The collection page has filters for origin, roast level and brew method, and Luis wants them in that order. The product page shows tasting notes above the fold, with the origin story lower down. Dana asked for the grind selector to default to whole bean because that is what most regulars buy. The about page still needs copy, which Dana will write. The footer has the two cafe addresses and the opening hours, and those come from a metaobject so staff can change them. We looked at the site on a phone and the menu opened correctly. Search works for product names but not yet for tasting notes, and that was accepted for launch.\n\n## Content\nLuis has photographed eleven of the fourteen coffees. The remaining three arrive with the next shipment. Descriptions come from the bags and need a light edit so they read well on screen. Dana wants the same tone as the cafe menu boards, short and a bit dry. Allergen lines are not needed for beans but are needed for the two chocolate products. The gift box needs its own photo. We agreed that placeholder images are fine on staging but must not reach the live store.\n\n## Analytics\nThe old store has three years of order history. Dana uses it to plan roasting volume, so the export must keep order dates and line items. She does not need the old marketing tags. We agreed to start with the built-in reports and look again after a quarter of trading. Riley will set up a weekly email with top products and repeat order rate.\n"
meet(H,"2026-11-26","Harbor Weekly","Template review; no blockers cleared.",filler+"\n## Returns\nDana set the returns policy for opened bags: no refund, but a free replacement if the roast date is more than three weeks old.")
meet(H,"2026-12-03","Harbor Weekly","Wholesale portal moves to phase 2 to protect the launch date.","## Scope\nDana confirmed the wholesale portal can wait. The spring accounts will keep ordering by email.\n\n## Decisions\n- Wholesale portal moves to phase 2.\n\n## Action Items\n- [ ] Dana: send ShipStation credentials by 2026-12-08","")
w("Work/Clients/Harbor Coffee/Online Store Rebuild/_MOC.md",open(f"{V}/Work/Clients/Harbor Coffee/Online Store Rebuild/_MOC.md").read()+"- [[2026-11-26 Harbor Weekly]]\n- [[2026-12-03 Harbor Weekly]]\n")
w(f"{H}/2026-12-03 Harbor Weekly.md",open(f"{V}/{H}/2026-12-03 Harbor Weekly.md").read().replace("*Related:*","*Previous:* [[2026-11-26 Harbor Weekly]]\n*Related:*"))
w(f"{H}/2026-11-26 Harbor Weekly.md",open(f"{V}/{H}/2026-11-26 Harbor Weekly.md").read().replace("*Related:*","*Next:* [[2026-12-03 Harbor Weekly]]\n*Related:*"))
L="Work/Clients/Lindqvist Furniture/Catalog Site/Notes"
meet(L,"2026-11-05","Lindqvist Build Kickoff","ACF blocks chosen over a page builder.","## Editing\nTheo will edit pages himself about once a month. He got lost in Elementor on the last site.\n\n## Decisions\n- Custom ACF blocks, no page builder.")
meet(L,"2026-12-08","Lindqvist Review Round 1","Theo wants bigger wood-grain photos and a shorter quote form.","## Feedback\nThe quote form asks for too much. Cut it to name, email, piece and room size. The grain needs to be visible at arm's length.\n\n## Action Items\n- [ ] Riley: cut the form to four fields\n- [ ] Theo: approve oak finish photos")
meet("Work/Clients/Harbor Coffee/Meetings","2026-10-02","Harbor Brand Chat","General marketing talk, not tied to the store build.","Dana is thinking about a second cafe in the old ferry terminal. She wants the brand to feel less nautical over time. No decisions.")
meet("Work/Clients/Bramble Events/Ticketing Integration/Notes","2026-12-01","Bramble Discovery","Checkout is embedded; refunds stay in Eventbrite.","## Decisions\n- Embed the checkout.\n- Refunds are handled by Marcus in Eventbrite.\n\n## Concerns\nMarcus lost sales last year when buyers were sent to another site and gave up.")
meet("Work/Clients/Tidewater Clinic/Patient Info Site/Notes","2026-10-14","Tidewater Pause Call","Work stops until the clinic hires a marketing lead.","Priya expects to hire in January. The deposit stays on account. Riley keeps the Netlify site up at no charge.")
kb=[
("WooCommerce Autoload Bloat","WordPress","Large options tables slow every request on old shops.","> [!warning] Quirk\n> Plugins leave big rows in wp_options with autoload on, and every page load reads them all.\n\n> [!tip] Workaround\n> List rows over 100 KB, then set autoload to no for anything from removed plugins. Time to first byte went from 2.4 s to 0.6 s on one shop."),
("Shopify Metaobject Limits","Shopify","What to know before modelling content in metaobjects.","Entries are capped per definition by plan. References resolve one level deep in Liquid, so nested content needs a second lookup."),
("ACF Block Preview Fix","WordPress","Block previews go blank in the editor.","Enqueue the block's stylesheet with enqueue_style in block registration. The editor iframe doesn't load the theme's front-end CSS."),
("Recharge Webhook Retries","Shopify","Recharge sends the same event more than once.","> [!warning] Quirk\n> Delivery is at least once. A slow 200 response triggers a repeat.\n\n> [!tip] Workaround\n> Store the event ID and drop repeats. Reply first, then do the work."),
("Client Handoff Checklist","Process","What to give a client at the end of a build.","1. Admin access and password manager share\n2. A recorded walkthrough\n3. Domain and hosting ownership in the client's name\n4. A 30-day support window in writing"),
("Pricing Fixed Bids","Process","How to price a fixed-fee build.","Estimate hours by template, add 20 percent, then add a named contingency line. Ask for 40 percent up front. Scope changes over four hours get a change order."),
("Netlify Form Spam","Hosting","Stopping junk form submissions.","Honeypot fields alone stopped working in 2025. Add a time check that rejects anything sent in under three seconds."),
("DNS Cutover Recipe","Hosting","Move a live domain with no downtime.","1. Lower TTL to 300 a day ahead\n2. Copy MX and TXT records first\n3. Switch the A record in the morning\n4. Keep the old host up for 72 hours"),
("Image Compression Settings","Performance","Settings that keep photos sharp and small.","AVIF at quality 55 with WebP at 75 as the fallback. Serve 2x only up to 1600 px wide."),
("Next.js Stale Data on Vercel","Next.js","Pages keep showing old content after a deploy.","The data cache survives deploys. Tag fetches and call revalidateTag from the CMS webhook."),
("Accessible Menus","Accessibility","Keyboard behaviour for site navigation.","Use a button with aria-expanded, not hover. Escape closes the menu and returns focus to the button."),
("Late Payment Emails","Process","What to send when an invoice is overdue.","Day 3: friendly nudge. Day 14: restate the terms. Day 30: work pauses until it clears."),
("Git Worktrees for Hotfixes","Git","Fix production without stashing work.","git worktree add ../hotfix main, fix, push, then git worktree remove ../hotfix."),
("Customer Password Migration","Shopify","Passwords can't be moved into Shopify.","Hashes can't be imported. Import accounts without passwords and send activation invites in batches of 500."),
]
for t,dom,desc,b in kb:
    w(f"Knowledge Base/{t}.md",fm(["#type/knowledge",f"#domain/{dom.lower()}","#status/evergreen"])+f"\n# {t}\n\n> {desc}\n\n{b}\n")
w("Knowledge Base/_MOC.md",fm(["#type/moc"])+"\n# Knowledge Base\n\n"+"\n".join(f"## {d}\n"+"\n".join(f"- [[{t}]]" for t,x,_,_ in kb if x==d)+"\n" for d in dict.fromkeys(k[1] for k in kb)))
for c in dict.fromkeys(p[0] for p in projs):
    ps=[p for p in projs if p[0]==c]
    w(f"Work/Clients/{c}/_MOC.md",fm(["#type/moc","#type/client"],f'type: client\nclient: "{c}"\nstatus: Active\n')+f"\n# {c}\n\n## Projects\n"+"\n".join(f"- [[{p[1]} — Project Context]]" for p in ps)+"\n\n## Notes\n")
    w(f"Work/Clients/{c}/{c} — Client Context.md",fm(["#type/client-context"],f'type: client-context\nclient: "{c}"\n')+f"\n# {c} — Client Context\n\n## Brand Foundation\nSee the project hub.\n\n## Key Contacts\nSee the project hub.\n")
w("Work/_MOC.md",fm(["#type/moc"])+"\n# Work\n\n"+"\n".join(f"- [[{p[1]} — Project Context]] ({p[0]})" for p in projs)+"\n")
w("_Inbox/idea.md","Try a template for quote emails.\n")
w("_changelog.txt","[2026-12-10 09:12] UPDATED | FILE: Changelog.md | DEST: Work/Clients/Lindqvist Furniture/Catalog Site/ | NOTE: Round 1 feedback applied\n")
w(".claude/cortex/registry.json",json.dumps({"schema_version":1,"projects":[{"id":p[3],"vault_path":p[2],"context_file":f"{p[1]} — Project Context.md","repo_paths":[p[4]] if p[4] else []} for p in projs]},indent=2)+"\n")

# Harbor's hub uses the list format, the other three use the table, so the
# evals cover both.
hub="Work/Clients/Harbor Coffee/Online Store Rebuild/Online Store Rebuild — Project Context.md"
t=open(f"{V}/{hub}").read()
a=t.index("## Open Questions & Blockers")
b=t.index("\n---\n",a)
t=t[:a]+"""## Open Questions

- [ ] **OQ-01** · 2026-12-03 · Do gift subscriptions ship in phase 1? (Dana)
- [x] **OQ-02** · 2026-11-12 · Which subscription app? (resolved 2026-11-20: Recharge)

## Active Blockers

- **BLK-01** · opened 2026-11-26 · blocks: Core Build · attributable-to: Luis · Waiting on Luis for final roast-weight data for 14 SKUs
- **BLK-02** · opened 2026-12-03 · blocks: Integrations · attributable-to: Dana · ShipStation API credentials not received
"""+t[b:]
open(f"{V}/{hub}","w").write(t)
