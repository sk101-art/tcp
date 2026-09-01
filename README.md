# tcp_aum — Auto-SRE Platform (Parent / Monorepo Shell)

The parent repository that assembles the Auto-SRE platform from independent
per-laptop repositories. Each laptop is added as a **git submodule**, so each
laptop team keeps full ownership of its own code, tests, and release process
while the parent provides a single place to track which version of each
laptop is currently integrated.

## Repository layout

```
tcp_aum/
├── laptop1/      # submodule -> https://github.com/sk101-art/p1.git
├── laptop2/      # future: submodule -> sk101-art/p2
├── ui/           # future: submodule -> sk101-art/ui
├── shared/       # shared contracts/config, only if needed
├── docs/         # architecture and integration documentation
├── scripts/      # parent-level helper scripts
└── README.md
```

| Path      | Source                    | Status   |
| --------- | ------------------------- | -------- |
| `laptop1` | `sk101-art/p1`            | ✅ added |
| `laptop2` | `sk101-art/p2`            | later    |
| `ui`      | `sk101-art/ui`            | later    |
| `shared`  | (in-repo, only if needed) | optional |

## Cloning

Because this repository uses submodules, clone with:

```bash
git clone --recurse-submodules https://github.com/sk101-art/tcp_aum.git
```

If you already cloned without submodules:

```bash
git submodule update --init --recursive
```

## The submodule workflow

Code changes happen **inside the laptop repositories** (e.g. `p1`). The parent
repo only records *which commit* of each laptop is active.

1. Make and commit changes inside `laptop1/` (the `p1` checkout):
   ```bash
   cd laptop1
   git checkout main
   git pull
   # ...edit, test, commit, push...
   git push origin main
   ```
2. Update the pointer in the parent and push:
   ```bash
   cd ..
   git add laptop1
   git commit -m "chore: bump laptop1 -> <sha>"
   git push origin main
   ```

> **Never commit unrelated code directly into the parent.** The parent tracks
> submodule pointers and shared scaffolding only.

## Keeping a laptop on a pinned commit

A submodule pointer is a commit SHA recorded in the parent. To pin (or restore)
a laptop to a specific commit:

```bash
cd laptop1
git checkout <commit-sha>
cd ..
git add laptop1
git commit -m "chore: pin laptop1 to <commit-sha>"
```

## Adding a new laptop (repeatable pattern)

1. Create the laptop repository, e.g. `sk101-art/p2`.
2. From the parent root:
   ```bash
   git submodule add https://github.com/sk101-art/p2.git laptop2
   git add .gitmodules laptop2
   git commit -m "feat: add laptop2 as project submodule"
   git push origin main
   ```
3. Repeat for `ui` and any other component.

## Docs

See [docs/architecture.md](docs/architecture.md) for the full architecture.
