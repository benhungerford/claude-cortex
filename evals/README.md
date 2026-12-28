# Evals

Two kinds of test. Run both after a change to a skill, tool or hook.

## Eight jobs, with and without Cortex

Each job runs Claude on a made-up vault, once with the plugin and once without,
and grades the result. The runs use a temporary home folder, so they can't reach
your own vault. They do use your Claude account.

```bash
claude plugin eval . --scaffold --mocks off \
  --allow-tools Write Edit "mcp__plugin_claude-cortex_cortex-vault__*"
```

`--case update` runs one job. `--runs 1` is a cheaper first look; the default is
three runs of each. `--scaffold` lets each case build its vault with
`fixtures/mkvault.py`.

| Job | Checks |
|---|---|
| status | names the stage and both blockers, writes nothing |
| update | closes the old blocker, adds the new one to the list, logs the decision |
| meeting | files the note, keeps the final decision, adds the new blocker |
| ingest | builds the project, invents nothing |
| knowledge | extends the existing article instead of making a second |
| register | adds the repo, keeps the others |
| weekly | stays true to that week |
| lookup | three facts, each with its note |

## Search and hubs, on a copy of your vault

Copy your vault first. Both scripts write to the folder you give them, and both
refuse the vault Cortex is set up to use.

```bash
cp -R "/path/to/Vault" /tmp/vault-copy
node evals/on-your-vault/hubs.js /tmp/vault-copy
node evals/on-your-vault/search.js /tmp/vault-copy ~/my-questions.json
```

`hubs.js` passes when every hub can be read and a new blocker and question land
in the right place in each. `search.js` passes at 37 of 40 answers found in the
top five, with no result for questions the vault can't answer. The format of the
questions file is at the top of the script. Keep that file out of this repository.
