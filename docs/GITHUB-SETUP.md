# Connect GitHub to Incuzio – one-time setup

*Deutsche Fassung: [GITHUB-EINRICHTEN.md](GITHUB-EINRICHTEN.md)*

This guide is for everyone who runs Incuzio on their own server. You need it **once per server**. After that, every
team connects its repos with two clicks under **Settings → Integrations → GitHub** – one or several, up to 12 per
project. If your team uses a server that someone else runs, the operator takes care of the setup – for you only
[step 4](#step-4--connect-in-your-team) and [step 5](#step-5--choose-and-describe-several-repos) matter.

Incuzio uses a **GitHub App** for this. The app can only **read**, only in the repos you share with it, and you can
remove it at any time. Incuzio never writes to your repository.

In the examples, `https://incuzio.example.com` stands for the address of your server – use your own everywhere.

Time needed: about 10 minutes.

---

## Step 1 – Create the GitHub App

1. Open <https://github.com/settings/apps> and click **New GitHub App**.
   (For an organization: organization → Settings → Developer settings → GitHub Apps.)
2. Fill in the fields like this:

| Field | Value |
|---|---|
| GitHub App name | anything you like, for example `incuzio-<your-name>` (must be unique on all of GitHub) |
| Homepage URL | `https://incuzio.example.com` |
| Redirect URI (section *Identifying and authorizing users*; formerly "Callback URL") | `https://incuzio.example.com/github/callback` |
| Expire user authorization tokens | leave checked |
| **Request user authorization (OAuth) during installation** | **check it** (important) |
| Setup URL | leave empty (it is greyed out by the checkbox above) |
| Webhook → Active | checked |
| Webhook URL | `https://incuzio.example.com/github/webhook` |
| Webhook → Secret | a long random word made of letters and digits only (see below) – you need it again in step 3 |

This is how you create a random word in PowerShell. It ends up in the clipboard and never appears on screen. Paste it
right away in both places: here under *Secret*, and at your hosting provider as `GITHUB_WEBHOOK_SECRET` (step 3).

```powershell
-join ((48..57) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ }) | Set-Clipboard
```

On Linux or macOS, `openssl rand -hex 20` does the same (the word is then shown in the terminal).

3. **Repository permissions** (expand) – leave everything on "No access", except:

| Permission | Level |
|---|---|
| Contents | Read-only |
| Metadata | Read-only (mandatory and already set) |
| Pull requests | Read-only |
| Checks | Read-only |

4. **Subscribe to events** – check these (they only appear once the permissions from point 3 are set):
   `Push`, `Create`, `Delete`, `Pull request`, `Check suite`, `Release`
5. **Where can this GitHub App be installed?** → `Only on this account` is enough as long as all repos live in this
   one account. If repos from **several accounts or organizations** should go into one project (for example the
   frontend in the organization and the tools in your personal account), choose **`Any account`** – otherwise the app
   can't be installed anywhere else. You can change this later too: app → **Advanced** → **Make public**.
6. Click **Create GitHub App**.

## Step 2 – Get four values from the app page

After creating the app you are on its page.

1. **App ID** – at the very top (a number).
2. **Client ID** – right below it (starts with `Iv`).
3. **Client secret** – in the menu on the left **Credentials** → tab **Client secrets** → **New secret**. Copy the
   value right away (it is shown only once).
4. **Private key** – **Credentials** → tab **Key pairs** → **New key**. Your browser downloads a `.pem` file.
   (Both used to be on the *General* page as "Generate a new client secret" and "Generate a private key".)
5. The app's **slug** is in the address of its public page: `https://github.com/apps/<slug>`
   (for example `incuzio-anna`; capital letters in the name become lowercase, spaces become `-`).

The private key has to go into a single-line field. The cleanest way is this command – it takes the newest key file
from your Downloads folder and puts it into the clipboard as one line:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Get-ChildItem "$env:USERPROFILE\Downloads\*.private-key.pem" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName)) | Set-Clipboard
```

On Linux, `base64 -w0 <file>.private-key.pem` does the same (on macOS `base64 -i <file>.private-key.pem`).

It also works without a command: open the `.pem` file in an editor, select everything, copy and paste it. The server
reads both – even if the line breaks get lost on the way, or only the middle part arrives without the lines
`-----BEGIN …-----` and `-----END …-----`.

## Step 3 – Enter six environment variables at your hosting provider

Enter the values as environment variables at your hosting provider – where the other settings of Incuzio are
(Docker, Coolify, …):

| Name | Value |
|---|---|
| `GITHUB_APP_ID` | the App ID (a number) |
| `GITHUB_APP_SLUG` | the slug, for example `incuzio-anna` |
| `GITHUB_APP_CLIENT_ID` | the Client ID |
| `GITHUB_APP_CLIENT_SECRET` | the Client secret |
| `GITHUB_WEBHOOK_SECRET` | your random word from step 1 |
| `GITHUB_APP_PRIVATE_KEY` | the one long line from the clipboard |

For example:

- **Docker Compose:** in Incuzio's service under `environment:`, or in a `.env` file next to the
  `docker-compose.yml`.
- **`docker run`:** one `-e NAME=value` per value, or all values in a file and `--env-file <file>`.
- **Coolify and similar interfaces:** in the application's settings under *Environment Variables*.

Then restart Incuzio (with Coolify & co.: redeploy). As soon as the server is running again, the connection is
available.

Only the running server needs these values, not the build. If your hosting provider can only provide them at runtime,
that is enough.

Tip: also set `PUBLIC_URL` to the address of your server (for example `https://incuzio.example.com`). Then all links
are right, even if Incuzio runs behind a proxy.

Two more values are optional: `GITHUB_MAX_REPOS` (how many repos can belong to one project, default 12) and
`CODEMAP_BUILD_SLOTS` (how many code maps the server reads in at the same time, default 2 – on a small server
preferably 1).

These values are secret. They belong only in your hosting provider's settings – not in a chat, not in the repo, not on
a board. You can delete the `.pem` file afterwards or store it somewhere safe.

## Step 4 – Connect in your team

1. Incuzio → your team → **Settings → Integrations** → card **GitHub** → **Connect with GitHub**.
2. GitHub asks **which repos** the app may see. Choose "Only select repositories" and all repos that belong to the
   project – just one or several, such as web app, server and infrastructure.
3. **Install & Authorize**. You are taken back to Incuzio with the message "GitHub is connected".

From now on:

- The board header has a **Code** button (folder icon): view files, search them, put them on the board as a card.
- The team menu has the **Code** page: the map built from the code, heatmap, branches, check against the boards.
- Code references in elements become clickable and show **"outdated"** when the file no longer exists.
- A verified element shows **"Code changed since verification"** when its code changed afterwards.
- Tasks have a number (`#12`). A branch named `qb-12-…` automatically belongs to the task, and its status follows:
  branch created → In progress, pull request open → Review, merged → Done.

## Step 5 – Choose and describe several repos

If the team shared only one repo, there is nothing to do here. With several, the GitHub card shows the list
**Repos in this project** ("3 of max. 12"). Owners and admins set this per repo:

- **Part of the project** – only these repos are read in, appear on the **Code** page and are visible to AIs. On the
  first connection all of them are part of the project as long as there are at most 12; if there are more, you choose.
  Deselecting deletes nothing: branches and maps stay stored and come back when you add the repo again.
- **Short name** – this is how code references name the repo: `api:server/auth.ts`. The suggestion is the name after
  the slash (`studio/api` → `api`).
- **Role** (Frontend, Backend, Infrastructure …) and **What is it for?** (one sentence) – for people and AIs.
- **Main repo** – code references without a repo look here first. By default it is the repo the team had first.
- **AIs may read this repo** – single repos can be closed to AIs.

Everything else – the `api:path` notation, the **All repos** overview, tasks across several repos – is described in
the [handbook, section 31](HANDBUCH.md#31-mehrere-repos) (German).

**Repos from another account or organization:** in the same card, click **Connect another GitHub account** and choose
the other account on GitHub. Its repos join the same project; the first account stays connected. Afterwards
**GitHub accounts** lists every account with its repos, and **Remove account** takes one out again (the app stays
installed on GitHub). This only works if the app allows `Any account` (step 1, point 5).

## If something doesn't work

| Message | Meaning |
|---|---|
| "The GitHub connection isn't set up on this server yet" | One of the six entries is missing. The card says which one. |
| "Entered but not readable: `GITHUB_APP_PRIVATE_KEY`" | The field contains something that isn't a key (cut off, or something else pasted). Paste the key file again, then restart Incuzio. |
| "GitHub didn't confirm the sign-in" | Client ID or Client secret are wrong, or the Redirect URI is misspelled. |
| "GitHub says: you don't have access to this installation" | You installed the app with a different GitHub account than the one that is signed in right now. |
| Connected, but pushes don't arrive | Webhook URL or Webhook secret are wrong. GitHub shows every delivery with its response under app → **Advanced**. |
| Connected, but no repo visible | No repo was shared with the app: GitHub → Settings → Applications → Configure. Then click "Rescan" in Incuzio. |
| Repo shared, but not on the **Code** page | It isn't part of the project. In the GitHub card, under "… more shared repos aren't part of the project", switch on **Part of the project**. |
| "More than 12 repos were shared. Choose which ones belong to the project." | There were too many on the first connection (for example *All repositories* of an organization). Choose the project's repos with **Part of the project** – or share only those on GitHub. |
| "At most 12 repos can be part of the project." | The limit is reached (`GITHUB_MAX_REPOS`, default 12). Deselect another repo first. |
| A code reference shows **ambiguous** | The path exists in several repos. Click **Use …** in the details panel, or write the short name in front (`api:server/auth.ts`). |
| "Connect another GitHub account": GitHub doesn't offer the other account or organization | The app is set up for its own account only. App → **Advanced** → **Make public** (same as `Any account`). |

## Disconnecting

- In Incuzio: **Settings → Integrations → GitHub → Disconnect**. Incuzio forgets this team's file lists, branches and
  maps – including the texts from comments and README files that are in the maps. With several GitHub accounts this
  disconnects all of them at once; **Remove account** takes out a single one.
- To take out just one repo: switch off **Part of the project**. Its branches and maps stay stored.
- On GitHub: Settings → Applications → **Uninstall**. Then the app has no access anymore. If it was the last connected
  account, Incuzio deletes the same data as with **Disconnect**.
- Deleted for good: the branches with their links to tasks and the change history of the files don't come back when you
  connect again (file lists and maps are read anew). The **Disconnect** dialog warns about this.

## What Incuzio stores

- The **file list** (paths and sizes) of the shared repos and a **map** (which file uses which, which functions,
  interfaces and tables exist – plus short texts taken word for word from the code: comments above files, classes and
  functions, the first paragraph of README files and their lines about subfolders, package descriptions).
- Branches, pull request state, test result, and which files changed when.
- Per repo the settings from step 5 (short name, role, sentence, main repo, part of the project, AI access) and former
  names, so that old references keep working.
- **Not the code itself.** For the map, Incuzio reads the repo and keeps only the result; it fetches a whole file only
  at the moment someone opens it.
- `.env` files, keys, certificates and similar files are never shown and never passed to an AI.
