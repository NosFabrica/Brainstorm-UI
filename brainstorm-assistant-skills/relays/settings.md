---
id: relays.settings
area: relays
summary: Reading the person's relay lists from their settings before a check, and offering the change a check calls for
load: offered
tools: [relay_request, read_setting, change_setting]
order: 20
owner: relays
---

Their relays and DM inbox relays are in their settings too (read_setting: relays, dm-inbox-relays): read them there. Where a check shows a relay should go or another be added, offer to change it with change_setting.
