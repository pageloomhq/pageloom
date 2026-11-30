# Complete setup guide · Ubuntu + Claude Code desktop app

From a fresh Ubuntu machine to your first build step. Do the parts in order; each ends with a
check so you know it worked before moving on.

| Part | What you do | Time |
|---|---|---|
| 1 | Basic tools and Git identity | 5 min |
| 2 | Docker | 10 min |
| 3 | Bun 1.4.4 | 2 min |
| 4 | PDF viewers for checking output | 5 min |
| 5 | GitHub access with SSH | 5 min |
| 6 | Project folder from the kit | 5 min |
| 7 | Fonts | 5 min |
| 8 | First commit and push | 2 min |
| 9 | Claude Code desktop app | 5 min |
| 10 | Build Step 1 | 20 to 40 min |
| 11 | The routine for every later step | |

Commands go in a terminal (Ctrl+Alt+T). Lines starting with `#` are comments.

---

## Part 1 · Basic tools

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl unzip ca-certificates build-essential

git config --global user.name "Your Name"
git config --global user.email "you@example.com"
git config --global init.defaultBranch main
```

**Check:** `git --version` prints a version.

---

## Part 2 · Docker

Docker runs PostgreSQL, Redis and MinIO for the project. Install it from Docker's official
repository.

### 2.1 Remove old or conflicting packages (safe if none exist)

```bash
for pkg in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
  sudo apt-get remove -y $pkg
done
```

### 2.2 Add Docker's repository

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu \
$(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | \
sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
```

### 2.3 Install, start, and allow use without sudo

```bash
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker.service containerd.service
sudo groupadd docker 2>/dev/null; sudo usermod -aG docker $USER
```

**Log out of Ubuntu and log back in now** (or restart). Claude Code runs Docker as your user,
so this step is required.

**Check:**

```bash
docker run hello-world      # prints "Hello from Docker!"
docker compose version
```

Official reference: docs.docker.com/engine/install/ubuntu

---

## Part 3 · Bun 1.4.4

```bash
curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.4"
source ~/.bashrc
```

**Check:** `bun --version` prints `1.4.4`.

---

## Part 4 · PDF viewers

Every PDF the engine makes must open correctly in more than one reader.

```bash
# Google Chrome
cd /tmp
wget https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
sudo apt install -y ./google-chrome-stable_current_amd64.deb

# A second viewer (Ubuntu's Document Viewer is usually already installed)
sudo apt install -y evince okular
```

Use Chrome, Document Viewer (evince) and Okular as the three readers for PDF checks.

---

## Part 5 · GitHub access with SSH

```bash
ssh-keygen -t ed25519 -C "you@example.com"     # press Enter to accept defaults
cat ~/.ssh/id_ed25519.pub                        # copy the whole line it prints
```

On github.com go to **Settings → SSH and GPG keys → New SSH key**, paste the line, save. Then:

```bash
ssh -T git@github.com      # answer "yes"; it greets you by username
```

Finally create an **empty private repository** named `pageloom` on github.com (no README,
no .gitignore, no licence).

---

## Part 6 · Project folder from the kit

```bash
cd ~/Downloads
unzip pageloom-claude-kit.zip
mkdir -p ~/Projects/pageloom
cp -R pageloom-claude-kit/. ~/Projects/pageloom/
cd ~/Projects/pageloom
ls -a
```

**Check:** the list includes `.claude`, `CLAUDE.md`, `docs`, `adr`, `assets`, `tests`.
The `/.` at the end of `pageloom-claude-kit/.` is what copies the hidden `.claude` folder.

---

## Part 7 · Fonts

### Fonts (from Ubuntu's Noto package)

```bash
sudo apt install -y fonts-noto-core
cd ~/Projects/pageloom
cp /usr/share/fonts/truetype/noto/NotoSans-{Regular,Bold}.ttf assets/fonts/
cp /usr/share/fonts/truetype/noto/NotoSansDevanagari-{Regular,Bold}.ttf assets/fonts/
cp /usr/share/fonts/truetype/noto/NotoSansArabic-{Regular,Bold}.ttf assets/fonts/
ls assets/fonts
```

**Check:** six `.ttf` files listed. If a file is missing, download that font from
fonts.google.com and copy the Regular and Bold files in.

### Design docs

The v2 design is already in the kit as topic files under `docs/design/` (index: `docs/design/README.md`).
Nothing to export. The live, editable version is https://claude.ai/artifact/QoJvgLQuR1yFTvstfC8xFk.

---

## Part 8 · First commit and push

```bash
cd ~/Projects/pageloom
git init
git add .
git commit -m "chore: add starter kit"
git remote add origin git@github.com:YOUR-USERNAME/pageloom.git
git push -u origin main
```

**Check:** the files appear in your GitHub repository, including `.claude/`.

---

## Part 9 · Claude Code desktop app

1. Open the **Claude desktop app** and sign in.
2. Go to the **Code** section.
3. Choose the folder **`~/Projects/pageloom`** as the project.
4. Send this first message:

```text
What do you know about this project, which skills and slash commands can you
see, and what is the next build step? Also check that git, bun 1.4.4 and docker
are available, and that docs/design/README.md and the fonts in assets/fonts exist.
```

**Check:** Claude describes Pageloom, lists the twelve skills (build-step, pdf-engine,
template-format, data-validation, api-backend, math-chem, images-assets, html-renderer, debugging-ops,
plugin-authoring, performance, rich-text-editor) and the ten commands (/next-step, /check, /adr,
/golden-review, /debug, /postmortem, /new-block, /bench, /handoff, /resume), plus four subagents, confirms the tools, and names Step 1 (scaffold the monorepo) as next.

If the skills or commands are missing, the `.claude` folder did not copy: repeat Part 6.
If a tool is missing, Claude Code may need restarting after Part 2 or 3 so it sees the new
programs; close the app fully and reopen it.

### Desktop app notes

- **Permissions:** Claude asks before running commands not pre-approved in `.claude/settings.json`.
  Tests, lint, typecheck, generate, git status and diff, and docker compose run without asking;
  `git push`, `rm -rf` and reading `.env` files are blocked.
- **Reviewing:** the app shows each file change. Read them before approving and before committing.
- **Shortcuts:** the slash commands work by typing `/`. If a keyboard shortcut from the terminal
  version (Shift+Tab for plan mode, Esc to stop) does not respond, use the app's equivalent button,
  or just write "Plan first and wait for my approval."
- **Fresh context:** start a new session for each build step.

---

## Part 10 · Build Step 1 (scaffold the monorepo)

1. In a new session, type **`/next-step`**.
2. Read the plan. It should cover: root `package.json` with workspaces and scripts, `turbo.json`,
   `biome.json`, `tsconfig.base.json`, `docker/compose.yml`, a folder with `package.json` and
   `src/index.ts` for every app and package, `.gitignore`, and a GitHub Actions workflow.
   Folders only for `apps/web`, `packages/designer`, `packages/ui`. No auth, database code or UI.
3. Correct anything wrong, then approve.
4. When Claude finishes, ask it to run `/check`, then verify Docker yourself:

```bash
cd ~/Projects/pageloom
bun install
bun run lint
bun run typecheck
bun run test
docker compose -f docker/compose.yml up -d
docker compose -f docker/compose.yml ps      # postgres, redis, minio running
docker compose -f docker/compose.yml down    # stop them again
```

5. Commit and push yourself:

```bash
git add .
git commit -m "chore: scaffold monorepo"
git push
```

6. Note item 0.1 as done in your commit message (`chore: 0.1 scaffold monorepo`).

---

## Part 11 · The routine for every later step

1. **New session** in the Code section.
2. Type **`/next-step`**; it finds the next item in `docs/design/build-plan.md` and plans it.
3. **Review the plan**; correct scope, files, or new packages before approving.
4. Let it build, then **`/check`**.
5. For PDF steps, **open the output yourself** in all three readers:

```bash
google-chrome out/hello.pdf &
evince out/hello.pdf &
okular out/hello.pdf &
```

   Select and copy text to check it pastes correctly; for Hindi and Arabic, check letters join
   and Arabic reads right to left.
6. **Commit and push** with a Conventional Commit message, then tick the step.

Phase 0 is complete after Step 10, when `bun run generate` produces your invoice PDF and the
canvas and PDF render identically.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `permission denied ... docker.sock` | Log out and back in after Part 2.3; for one terminal, `newgrp docker` |
| `Cannot connect to the Docker daemon` | `sudo systemctl start docker` |
| `port is already allocated` | Another service uses the port; `sudo systemctl stop postgresql` (or redis), or ask Claude to change the port in `docker/compose.yml` |
| `bun: command not found` | `source ~/.bashrc`, or open a new terminal; restart the desktop app |
| Claude doesn't see skills or commands | `.claude` missing; `ls -a ~/Projects/pageloom` and repeat Part 6 |
| `git push` asks for a password | The remote uses https; `git remote set-url origin git@github.com:YOUR-USERNAME/pageloom.git` |
| Claude adds packages or bumps versions | Reject the plan; remind it of the two-week rule and pinned versions in CLAUDE.md |
| Low disk space | `docker system prune` (asks before deleting) |

Next: read `docs/how-to-use-claude.md` for the daily rhythm and prompts.

More help: `docs/claude-code-guide.md`, Claude Code docs at https://code.claude.com/docs/en/overview,
and support.claude.com for the desktop app.
