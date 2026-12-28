---
max_turns: 60
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit]
---

Worth remembering: Recharge webhooks can also arrive out of order, so compare updated_at with what you have stored before you overwrite anything. It caught us out on the Harbor build today: a cancelled subscription flipped back to active.
