// Editorial content shown in the "Reviews & Articles" section on the home
// page and at /articles — two sources, merged. STATIC_ARTICLES below is
// for pieces the Shelf Life team writes directly (same lightweight-array
// pattern as lib/whatsNew.js: add an object here to publish one). The
// other source is community submissions: signed-in users can submit their
// own review/article at /articles/submit, which lands in the
// `article_submissions` table as 'pending' and is invisible to everyone
// but its author and the admin queue (/admin/articles) until approved —
// see submissionToArticle()/getAllArticles() below for how an approved row
// gets folded in alongside these on equal footing. `type` is 'review' (has
// a `rating` out of 5) or 'article' (no rating).
export const STATIC_ARTICLES = [
  {
    slug: 'december-2026-challenge-year-end-shelf-review',
    type: 'article',
    title: "This Month's Challenge: Give Your Shelf a Year-End Review",
    dek: "Before the year turns over, a few concrete things worth doing with everything you've already logged — no new purchases required.",
    author: 'Shelf Life Team',
    date: '2026-12-25',
    body: [
      "The end of the year is a strange time for a collection. You've probably added more to it than you noticed — a few things picked up on sale, a couple of gifts, whatever showed up in a backlog binge over a long weekend — and most of it never got a second look once it landed in your shelf. This month's challenge isn't about adding anything new. It's about actually looking at what's already there before the year closes, which turns out to be more useful than it sounds.",
      "Start with the easiest win: open your dashboard and sort by anything you haven't rated yet. Shelf Life only counts a rating toward an item's average once it's actually set, so an unrated item isn't neutral, it's just invisible to anyone checking whether something's worth picking up — including future you, scrolling back through your own collection next year trying to remember if that one was any good. A five-minute pass giving an honest star rating to everything you've actually finished is the single highest-leverage thing you can do to your shelf this month.",
      "Next, pull up Collection Insights (it's under \"Insights & reports\" in your dashboard's sidebar menu) and actually read it, rather than glancing at the total value number and closing the tab. The spending-by-month chart tends to be the most honest thing on the page — it'll usually show you a month you don't remember spending much in that was, in fact, your biggest month of the year. The by-type and by-platform breakdowns are worth a look too, especially if you've got a type you keep meaning to get back into and haven't; seeing the actual numbers next to each other is a better nudge than a vague New Year's resolution ever is.",
      "If you collect games, this is also a good moment to be honest about your Play status field rather than just letting Backlog quietly grow. You don't have to finish anything by December 31st — nobody's checking — but moving something from Backlog to Abandoned is worth doing the moment you genuinely know you're not going back to it, rather than leaving it as a phantom \"I'll get to it\" forever. The Backlog health panel on the Insights page exists specifically so this is a real number you can look at, not just a vague feeling you're ignoring.",
      "Last, check your trophy progress and your Wishlist against what actually happened this year, not what you planned in January. A trophy you're one or two items away from might be worth deliberately closing out before the clock resets; a Wishlist item you added in March that you've since lost interest in is worth removing so what's left on it is an honest list going into next year, not a graveyard of old impulses. None of this changes what's on your shelf. It just makes what's already there mean something the next time you — or anyone looking at your public profile — actually looks at it.",
    ],
  },
  {
    slug: 'deus-ex-mankind-divided-review',
    type: 'review',
    title: "Deus Ex: Mankind Divided Is Still One of the Best Immersive Sims You Haven't Finished",
    dek: 'Eidos Montreal built one of the best playgrounds the genre has ever seen, then ran out of road to put it on.',
    rating: 4,
    author: 'Shelf Life Team',
    date: '2026-08-07',
    body: [
      "Start with Prague. Not the plot, not Adam Jensen's chrome trench coat, not the aug tree — the city itself. Mankind Divided's central hub is still, years later, one of the best-built spaces an immersive sim has ever handed a player: a district that folds back on itself, where a locked door on the ground floor turns out to have three other ways in if you're willing to climb, hack, or punch through a wall to find them. Most games tell you there are multiple ways to solve a problem. This one actually built them, brick by brick, and made finding the one you like the entire point.",
      "That design philosophy carries through the whole campaign. Every major mission is a small sandbox: vents that reward the small-frame build, ledges that reward Icarus dash, security systems that reward the hacker, and NPCs who reward the player willing to just talk their way through instead. The Praxis kit economy — the currency you spend on new augmentations — is stingy enough that every choice feels like it costs something, which is exactly what makes a build feel like yours instead of a checklist. Titan armor turning you briefly bulletproof, Remote Hacking letting you pop a turret from across the map, the reveal-and-tag vision aug that turns every room into a puzzle before you've even opened the door — these aren't flashy for their own sake, they're systems that talk to the level design and to each other.",
      "Which makes it more frustrating that the story around all of this never gets to finish its sentence. Mankind Divided was built as the first half of a planned two-part arc, and it shows in ways that go past the infamous \"Sarif Industries has been in contact with...\" load-screen typo the internet never let go of. Task Force 29 gets set up as a season-long thread and pays off with a shrug. Golem City, the game's most striking location, exists mostly to establish stakes for a sequel that never came. The final act rushes to a stopping point rather than an ending, and Jensen spends the whole game reacting to a conspiracy instead of ever quite getting ahead of it. If you've heard one complaint about this game, it's this one, and it's fair.",
      "Here's the case for playing it anyway: the moment-to-moment design is good enough to carry a story that doesn't land. Few games this decade have been this generous about letting a player be clever — rewarding a weird route through a ventilation shaft as enthusiastically as a silver-tongued conversation check. It's also, unusually for the genre, a game that rewards a second playthrough with a completely different build rather than just a harder difficulty setting. A stealth-and-hacking run and a combat-and-social run barely feel like the same game.",
      "If it's the kind of thing sitting in your backlog rather than actually installed, it's a good pick to actually start rather than just log as owned — especially since the parts that don't fully land (the plot) are also the parts you can most comfortably let wash over you, while the parts that do land (basically everything else) are what you'll remember. Four stars: not for what it wraps up, but for how well it plays while it doesn't.",
    ],
  },
];

// Approved submissions are fetched with the submitter's profile joined on,
// so this always has *some* name to show even if display_name is unset.
function submitterName(row) {
  return row.profile?.display_name || row.profile?.username || 'A Shelf Life reader';
}

// Body is stored as one big text field (a textarea, not a rich editor) —
// split on blank lines into paragraphs, same shape STATIC_ARTICLES already
// uses, so both render through the exact same JSX.
export function submissionToArticle(row) {
  return {
    slug: `community-${row.id}`,
    type: row.type,
    title: row.title,
    dek: row.dek,
    rating: row.type === 'review' ? row.rating : null,
    author: submitterName(row),
    date: (row.reviewed_at || row.created_at).slice(0, 10),
    body: row.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
    community: true,
  };
}

// The single source both /articles and the home-page preview read from —
// official pieces and approved community ones, newest first, indistinguishable
// in shape (the `community` flag just drives a small badge in the UI).
export function getAllArticles(approvedSubmissions = []) {
  const community = approvedSubmissions.map(submissionToArticle);
  return [...STATIC_ARTICLES, ...community].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function findArticleBySlug(slug, approvedSubmissions = []) {
  return getAllArticles(approvedSubmissions).find((a) => a.slug === slug) || null;
}
