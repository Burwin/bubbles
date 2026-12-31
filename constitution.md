# Constitution

Stakeholder-level invariants for this repo. Rules are law once merged to
`master`. Package under law: **bubbles**.

## Conventions

- Rules are immutable. Never edit the text of an existing rule.
- IDs: short uppercase section prefix + sequential number. Never reused.
- Retire with no successor: append `[CANCELLED]`. The line stays forever.
- Replace: old rule gets `[REPLACED_BY: <new-id>]`, new rule gets
  `[REPLACES: <old-id>]`. Bidirectional provenance.
- Organize with Markdown headings. Prefix registry at top of file.
- No extra metadata (dates, authors, reasons, confidence). Git history is
  the record.
- Scope: anything important enough that it must be true: user-observable
  behavior, data safety, security, access to the owner's chores. Not internal
  unit-test details.

## Prefix registry

| Prefix | Section |
| --- | --- |
| BUB | bubbles |

## bubbles

### Access and saving

- BUB-1: The owner signs in to bubbles with Google.
- BUB-2: Only the owner's account can see the owner's chores.
- BUB-3: Only the owner's account can change the owner's chores.
- BUB-4: The owner's chores are saved on the server that runs bubbles.
- BUB-5: The owner's bubbles app runs on the owner's Google Cloud.
- BUB-6: The owner can install bubbles as an app on their phone.

### Reuse

- BUB-7: bubbles is open source.
- BUB-8: Other apps can reuse the part of bubbles that works out how heavy each item is.
- BUB-9: Other apps can reuse the bubble view.
- BUB-10: bubbles can show items from different sources.
- BUB-11: Each source receives the actions the viewer takes on its own items.

### Adding, editing, and repeating chores

- BUB-12: The owner can add a chore from the main view.
- BUB-13: Adding a chore opens a full-screen form.
- BUB-14: Each chore has a title.
- BUB-15: The owner can set a chore to repeat every chosen number of days, weeks, or months.
- BUB-16: When adding a chore, the form asks when the chore should first be due. [REPLACED_BY: BUB-90]
- BUB-17: A new chore is first due on the date the owner chose. [REPLACED_BY: BUB-91]
- BUB-18: After a chore that repeats every chosen number of days, weeks, or months is marked done, its next due date is one interval after the day it was actually done.
- BUB-19: A chore can repeat at a fixed time of year that the owner chooses.
- BUB-20: After a fixed-time-of-year chore is marked done, it is next due at that same fixed time the following year. [REPLACED_BY: BUB-94]
- BUB-21: The owner can add optional notes to a chore.
- BUB-22: The owner can edit a chore's title.
- BUB-23: The owner can edit how a chore repeats.
- BUB-24: The owner can edit a chore's notes.
- BUB-25: Editing a chore opens a full-screen form.
- BUB-65: A chore can repeat at most every 10 years.
- BUB-66: A chore's title can be at most 100 characters long.
- BUB-68: Canceling a change to a chore's notes keeps the notes as they were.
- BUB-75: When editing a chore, the form starts with the chore's current title and repeat.
- BUB-76: Canceling an edit to a chore keeps the chore as it was.
- BUB-82: When adding a chore, the form lets the owner choose Low, Normal, or High importance.
- BUB-83: When editing a chore, the form lets the owner choose Low, Normal, or High importance.
- BUB-84: When editing a chore, the form starts with the chore's current importance selected.
- BUB-88: When adding a chore, the form lets the owner choose a month and day for it to repeat every year.
- BUB-89: When editing a chore, the form lets the owner choose a month and day for it to repeat every year.
- BUB-90: When adding a chore that repeats every chosen number of days, weeks, or months, the form asks when the chore should first be due. [REPLACES: BUB-16]
- BUB-91: A new chore that repeats every chosen number of days, weeks, or months is first due on the date the owner chose. [REPLACES: BUB-17]
- BUB-92: A new fixed-time-of-year chore is first due the first time its chosen month and day comes on or after the day it is added.
- BUB-93: When an edit gives a chore a different fixed time of year, the chore is next due the first time its chosen month and day comes on or after the day of the edit.
- BUB-94: After a fixed-time-of-year chore is marked done, it is next due the first time its chosen month and day comes after both the day it was done and the day it was due. [REPLACES: BUB-20]
- BUB-95: In years without February 29, a chore set for February 29 is due on February 28.

### Weight and importance

- BUB-26: The weight of a chore that repeats every chosen number of days, weeks, or months comes from the time passed since it was last done, divided by the chore's interval, then multiplied by its importance. [REPLACED_BY: BUB-100]
- BUB-27: A chore of normal importance weighs 100% on its due date.
- BUB-28: A chore of normal importance weighs 200% when it is overdue by one full interval. [REPLACED_BY: BUB-104]
- BUB-29: The owner can choose an optional importance for each chore.
- BUB-30: A chore with no chosen importance has normal importance.
- BUB-31: The owner can edit a chore's importance.
- BUB-32: Chores have no promise flag.
- BUB-33: Chores have no priority flag.
- BUB-62: Until a chore is first done, its weight is the share of time passed in the one full interval ending on its first due date, multiplied by its importance. [REPLACED_BY: BUB-101]
- BUB-85: Choosing Low gives a chore an importance of 0.5.
- BUB-86: Choosing Normal gives a chore an importance of 1.
- BUB-87: Choosing High gives a chore an importance of 2.
- BUB-96: A fixed-time-of-year chore has an interval of 1 year.
- BUB-97: A fixed-time-of-year chore's weight is the share of the one year ending on its next due date that has passed, times its importance. [REPLACED_BY: BUB-102]
- BUB-99: A chore's weight doubles each time another fifth of its interval passes.
- BUB-100: For a chore that repeats every chosen number of days, weeks, or months, the share of its interval that has passed is the time since it was last done, divided by its interval. [REPLACES: BUB-26]
- BUB-101: Until a chore is first done, the share of its interval that has passed is the share of time passed in the one full interval ending on its first due date. [REPLACES: BUB-62]
- BUB-102: For a fixed-time-of-year chore, the share of its interval that has passed is the share of the one year ending on its next due date that has passed. [REPLACES: BUB-97]
- BUB-103: A chore's weight is multiplied by its importance.
- BUB-104: A chore of normal importance weighs 3,200% when it is overdue by one full interval. [REPLACES: BUB-28]

### Main view

- BUB-34: The main view shows chores as bubbles.
- BUB-35: Each bubble shows its chore's title.
- BUB-36: The main view shows up to 10 chores as bubbles, starting with the heaviest.
- BUB-37: The main view shows fewer than 10 bubbles when larger bubbles crowd out the rest.
- BUB-38: Chores that aren't shown as bubbles appear in a list.
- BUB-39: The heaviest bubble sits in the center.
- BUB-40: The other bubbles are packed around the center.
- BUB-41: A bubble's width compared with another bubble's width matches the ratio of their weights.
- BUB-105: A chore shows as a bubble only once its weight is at least 50%.

### Details

- BUB-42: Tapping a bubble opens that chore's details.
- BUB-43: A chore's details open as a full screen.
- BUB-44: A chore's details show its title.
- BUB-45: A chore's details show its notes.
- BUB-46: A chore's details show how often it repeats.
- BUB-47: A chore's details show when it was last done.
- BUB-48: A chore's details show when it is next due.
- BUB-63: Tapping a chore in the list of chores that aren't shown as bubbles opens that chore's details.
- BUB-64: A chore's details have an 'All bubbles' link that goes back to the main view.
- BUB-67: A chore's details have an 'Edit notes' button that opens that chore's notes for editing.
- BUB-69: Lines in a chore's notes that start with a number followed by a period show as numbered steps in the chore's details.
- BUB-74: A chore's details have an 'Edit chore' button that opens that chore's title and repeat for editing.
- BUB-98: A fixed-time-of-year chore's details show the month and day it repeats each year.

### Marking done and undoing

- BUB-49: Holding a bubble fills a progress ring around it over 1 second.
- BUB-50: When the progress ring is full, the bubble pops.
- BUB-51: Popping a bubble marks its chore done.
- BUB-52: Letting go before the progress ring is full cancels the hold without marking the chore done.
- BUB-53: When a chore is marked done, it leaves the bubbles and appears in the list.
- BUB-54: After a bubble pops, the heaviest bubble moves to the center.
- BUB-55: A chore that was marked done leaves the list and appears as a bubble again once its weight grows enough to show as a bubble.
- BUB-56: Tapping Mark done in a chore's details marks the chore done with a single tap.
- BUB-57: After a chore is marked done in any way, Undo shows for 6 seconds. [REPLACED_BY: BUB-78]
- BUB-58: Tapping Undo puts the chore back as it was before it was marked done. [REPLACED_BY: BUB-79]
- BUB-70: Holding a chore in the list of chores that aren't shown as bubbles for 1 second marks that chore done.
- BUB-71: Holding a chore in the list of chores that aren't shown as bubbles fills a progress ring beside it over 1 second.
- BUB-72: Letting go of a chore in the list of chores that aren't shown as bubbles before 1 second leaves that chore unchanged.
- BUB-73: Letting go after a hold doesn't open the chore's details.
- BUB-77: Undo shows at the bottom of the main view.
- BUB-78: When a chore is marked done in any way, Undo shows for 6 seconds or until a chore is marked done again. [REPLACES: BUB-57]
- BUB-79: Tapping Undo restores when the chore was last done to what it was just before it was marked done. [REPLACES: BUB-58]
- BUB-80: Undo keeps any other changes made to the chore after it was marked done.
- BUB-81: Tapping Mark done in a chore's details goes back to the main view.

### Appearance

- BUB-59: bubbles uses blue as its main color.
- BUB-60: bubbles has a cool background.
- BUB-61: Bubbles are a deeper shade of blue the closer their chores are to being due or the more overdue they are.
