# App catalog

Builds the automatic part of the [Modc App Store](https://github.com/MyOwnDataCenter/Modc-app-store): self-hosted
apps found on GitHub, packaged as store listings once a day.

## Where apps come from

- [awesome-selfhosted-data](https://github.com/awesome-selfhosted/awesome-selfhosted-data): free software with a
  Docker image and code on GitHub, not archived, with at least `--min-stars` stars.
- With `--github`: repositories with GitHub's `self-hosted` topic and at least `--min-stars` stars.

A project gets in only if its own repository has a compose file that runs prebuilt images: nothing built from
source, no container engine, no folders on the server, no host network, not privileged. Settings come from the
project's `.env` example. Secrets in it are made per server with `derive_entropy` in `exports.sh`. The password you
sign in with becomes the app's own password (`deterministicPassword`), shown on its page.
Every image is pinned to the digest it has that day. The next run pins again, and a new digest is how an app
updates. With `--smoke`, each new app is started with Docker and kept only if its web page answers.

## One app, one listing

A candidate is skipped when the official store, Runtipi, a listing a person wrote in Modc, or an app already added
in the same run has it. The check is the App Store's own (`sameAppKeys` and `withoutDuplicates` in
`omarchyd/apps.mjs`): the same id, the same name, or the same main image when the names agree too. So the catalog
and the App Store always agree on what counts as a duplicate. A listing the catalog added is removed when a person
lists the same app, or when its project is archived or leaves the lists.

The catalog writes only listings with `submitter: modc-catalog`, and never touches one a person wrote. To take one
over (and review it), change its `submitter`. Every catalog listing has `caution:` saying it was added
automatically and isn't reviewed yet.

## Running it

```sh
node tools/app-catalog/build.mjs --store ../Modc-app-store --official ../app-store \
  --runtipi ../runtipi-appstore --awesome ../awesome-selfhosted-data --limit 25 --dry-run --no-pin
```

`--dry-run` prints what it would add and writes nothing. `--no-pin` skips the registry lookup (it needs Docker).
Projects turned down are remembered in `.catalog/rejected.json` and not fetched again for 14 days.

## Nightly

`modc-catalog.yml` is the workflow for Modc-app-store (`.github/workflows/catalog.yml`). It opens or refreshes one
pull request a day. Set the repository variable `CATALOG_AUTO_MERGE` to `true` to merge it when its checks pass.
A pull request opened with the workflow's own token doesn't start other workflows, so the validator runs inside
this workflow. A GitHub App token would make the store's usual pull-request checks run as well.
