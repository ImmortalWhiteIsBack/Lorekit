# @lorekit/pr-pilot

A CLI for open-source contributors. Check a repo's rules before you open a PR, and see which of your PRs are waiting on your reply.

```sh
export GITHUB_TOKEN=...   # a token with public repo read access
npx @lorekit/pr-pilot check owner/repo
npx @lorekit/pr-pilot waiting
```

`check` finds the CONTRIBUTING file and prints its lines about AI tools and CLAs or DCOs. It also warns when you already have an open PR in the repo, or opened 3 or more PRs anywhere in the last hour. `waiting` lists your open PRs where the newest comment from a person, not a bot, is someone else's.

Matching is by keyword. It points you at the rules; read them yourself.
