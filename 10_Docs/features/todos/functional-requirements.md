# Todos

## Overview

Family work, from weekly chores to big efforts like a graduation party, gets forgotten or needs constant reminding. This feature gives each member their own todos, lets managers assign work and offer rewards for it, and groups todos into lists, so everyone knows what is theirs and managers can see what got done.

## People

- **Member:** manages their own todos, does assigned ones, puts todos up for grabs and claims them, suggests todos to others, makes lists, and sees their own balance.
- **Manager:** a member who can also assign todos, set rewards, approve rewarded work, record payments and adjustments, see every balance, and manage any shared list.

## Scope

**In scope**

- Own, assigned and up-for-grabs todos, with notes, photos, and due or expire-by dates
- Recurring todos
- Suggestions to other members
- Shared and private lists
- Rewards, approval, and a running balance per member
- Dated todos on the shared calendar

**Out of scope**

- Moving real money
- Notifications outside the app
- Putting a todo on several lists
- Times of day on due dates
- Rewards offered by members who aren't managers
- Todos for people who don't sign in

## Terms

- **Own todo:** one a member made for themselves, or accepted as a suggestion.
- **Assigned todo:** one a manager gave to a member.
- **Up for grabs:** a todo with nobody on it, which any member can claim.
- **Due date:** the day a todo should be done. After it, the todo is _overdue_ but stays.
- **Expire-by date:** the last day a todo can be done. After it, the todo is _expired_.
- **Reward:** a dollar amount earned when a manager approves the todo.
- **Balance:** what a member is owed. Below zero means they were paid ahead.
- **List:** a named group of todos, _shared_ with the household or _private_ to its owner.

## Functional requirements

### Todos

- **FR-1:** A todo needs only a title. It can also have a note, photos, a list, and either a due date or an expire-by date.
- **FR-2:** Each member sees their own, assigned and claimed todos together, with overdue ones marked. Having none says so and offers to add one.
- **FR-3:** Every member can see every other member's todos, except those on private lists.
- **FR-4:** Only the member can edit, check off or delete their own todos. Managers can't.
- **FR-5:** Done todos leave the main view but stay viewable for good, showing who did them and when. They can be un-checked, except after a reward is approved.
- **FR-6:** A deleted todo can be restored for 30 days by anyone who could delete it, then is gone for good.
- **FR-7:** If a change can't be saved, the member is told, and it isn't shown as done.
- **FR-8:** If two people change the same todo at once, the second is told it changed and sees the current version. Nothing is silently overwritten.

### Assigned todos

- **FR-9:** A manager can assign a todo to any member. It goes straight onto their todos, showing who assigned it.
- **FR-10:** The member can check it off, but can't decline, edit or delete it. Any manager can edit, delete or reassign it.
- **FR-11:** Without a reward, it is done once checked off.
- **FR-12:** A todo not checked off by the end of its expire-by date expires: it leaves the member's todos and can't be checked off. Managers can see it and offer it again with a new date.

### Up for grabs

- **FR-13:** Any member can put a todo up for grabs. Only managers can add a reward.
- **FR-14:** Any member can claim one. It joins their todos, and nobody else can claim it. If two claim at once, the first gets it and the other is told.
- **FR-15:** The claimer or a manager can release it, which puts it up for grabs again.
- **FR-16:** Whoever posted it can edit or delete it until it is claimed. Managers can at any time. The claimer can only check it off or release it.

### Rewards and approval

- **FR-17:** Managers can put a reward on assigned and up-for-grabs todos, and change it until approval. Every member can see it.
- **FR-18:** A checked-off todo with a reward waits for approval. Managers see everything waiting in one place. Approving adds the reward to the member's balance, once.
- **FR-19:** A manager can instead send it back with a reason, which the member sees.
- **FR-20:** Checking off by the expire-by date counts, even if approval comes later. Sending back after that date requires the manager to set a new date or let it expire.
- **FR-21:** Managers don't earn rewards. One done by a manager needs no approval and pays nothing.

### Balance

- **FR-22:** Approved rewards raise a member's balance and payments lower it. It can go below zero.
- **FR-23:** A manager records a payment as an amount and a note. Any amount is allowed, whatever is owed.
- **FR-24:** Managers can add an adjustment of any amount, up or down, with a note, to correct a mistake or for anything else.
- **FR-25:** Entries can't be changed or deleted. Each shows its amount, date, who made it, and its todo or note.
- **FR-26:** Members see only their own balance and entries. Managers see everyone's.

### Recurring todos

- **FR-27:** Own, assigned and up-for-grabs todos can repeat, with or without a reward. Each one is done, approved and paid separately, and up-for-grabs ones are open to claim each time.
- **FR-28:** A todo can repeat on chosen weekdays, every few weeks, monthly, yearly, or a number of days after it was last done.
- **FR-29:** Whoever sets up the repeat chooses how many days ahead each one appears, from 0 up to the time between repeats.
- **FR-30:** If one is still open after its date when the next appears, it is recorded as missed and the next takes its place. Missed ones are visible in the history. One waiting for approval isn't missed.
- **FR-31:** One that repeats after it was last done is never replaced. It stays overdue until done.
- **FR-32:** Changing or deleting one asks whether it applies to just this one, or this and all later ones. Past ones never change.

### Suggestions

- **FR-33:** Any member can suggest a todo to another, with a note, photos and a due date. It waits apart from the recipient's todos, showing who suggested it.
- **FR-34:** The recipient can accept it, making it their own todo, or dismiss it.
- **FR-35:** The suggester sees only whether it is still waiting, not whether it was dismissed. They can withdraw it while it waits.

### Lists

- **FR-36:** Any member can make a list, shared or private. A todo is on one list or none, and can be moved.
- **FR-37:** A shared list shows all its todos, whoever they belong to, and how many are left.
- **FR-38:** A private list and its todos are seen only by its owner, managers included. Only the owner's own todos can be on it.
- **FR-39:** Any member can put their own and up-for-grabs todos on any shared list. Managers can put assigned ones there.
- **FR-40:** A shared list's creator and managers can rename, archive, bring back or delete it. The creator can make it private only while every todo on it is their own.
- **FR-41:** Deleting a list keeps its todos, on no list. Deleting a private list that has todos first warns that they will become visible, and offers to delete them too.
- **FR-42:** An archived list isn't offered for new todos, but can still be opened. Its open todos stay with their members.

### Calendar

- **FR-43:** The shared calendar shows todos on their due or expire-by date, set apart from events, in the member's color. Up-for-grabs ones are marked as open. Todos on private lists never appear, even to their owner.
- **FR-44:** The calendar's member filter applies to todos, and todos can be hidden as a group. Selecting one opens it. Events are unaffected.

### Leaving the household

- **FR-45:** When a member is removed, open todos assigned to or claimed by them become up for grabs. Their own open todos, private lists and waiting suggestions are removed.
- **FR-46:** Their done todos, shared lists and balance entries stay under their name. The manager is shown any balance that isn't zero before confirming.

## Constraints

- Uses Skippy's existing sign-in, members and managers.

## Open questions

- None.
