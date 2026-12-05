# PetPals Care: Setup Guide

Three parts, done once, about 30 minutes in total:

1. **Google Sheet + Apps Script**: the database and the API
2. **GitHub**: stores the website code
3. **Netlify**: builds and hosts the website for free

```
 Visitors / volunteers
        │  open https://petpals-care.netlify.app
        ▼
 Netlify (React website, static files)
        │  fetch POST  { action, token, ... }
        ▼
 Apps Script web app (Code.gs)  ── checks password hash, hides private columns
        │
        ├── Google Sheet: Animals, Cases, Medications, Case Updates, Photos, Areas, Lists
        └── Google Drive: "PetPals Photos" folder
```

Everything below is done while signed in to the **PetPals Google account**.

## Part 1: Google Sheet and Apps Script backend

### 1.1 Create the Sheet
1. Go to drive.google.com and upload `database/PetPals_Database.xlsx`.
2. Open it, then **File, Save as Google Sheets**. Work only in this Google Sheets copy from now on. You can delete the uploaded .xlsx.
3. Rename it `PetPals_Database`.
4. Do not rename the sheets or their column headings. The API finds data by these names.

### 1.2 Add the script
1. In the Sheet: **Extensions, Apps Script**. A new tab opens.
2. Rename the project (top left) to `PetPals API`.
3. Delete everything in `Code.gs`, then paste the whole of `apps-script/Code.gs` from this repository. Press **Ctrl+S** (or Cmd+S).

### 1.3 Set the edit password (stored only as a hash)
1. In the Apps Script editor, click the **gear icon (Project Settings)** on the left.
2. Scroll to **Script properties**, then **Add script property**.
   * Property: `NEW_PASSWORD`
   * Value: your password, at least 10 characters. Three random words and a number works well, for example `mango river lamp 47`.
3. Click **Save script properties**.
4. Go back to the **Editor** (the `< >` icon). In the function dropdown at the top, choose `setup`, then click **Run**.
5. The first time, Google asks for permission: **Review permissions**, choose the PetPals account, then **Advanced, Go to PetPals API (unsafe), Allow**. ("Unsafe" only means Google has not reviewed your own script.)
6. The log at the bottom should say: `Password saved as a salted hash. NEW_PASSWORD deleted.`
7. Open Project Settings again. You should see `PASSWORD_HASH` and `SESSION_EPOCH`, and **no** `NEW_PASSWORD`. The plain password is now stored nowhere.

**About the hashing:** the password is never stored as plain text. `setup()` adds a random salt, then runs SHA 256 two thousand times and stores only the result. On login, the server repeats this on the typed password and compares. It only stops someone who can read the Script properties from learning the password; that already requires access to the PetPals Google account. Hashing in the browser would add nothing, because the hash would then work as the password. The real protection in transit is HTTPS, which both Netlify and Google always use.

**To change the password later:** add `NEW_PASSWORD` again and run `setup()`. Everyone currently logged in is logged out at once.

**Logins are permanent.** After a member logs in once on a device, that device stays logged in until they press the log out button, clear the browser data, or the password is changed. The login is a signed token kept on the device. Pressing log out only removes it from that device, so a token that was copied somewhere else would keep working until the password changes. If a phone or laptop with a logged in browser is lost, change the password with `setup()`; that ends every login on every device.

### 1.4 Deploy the API
1. Click **Deploy, New deployment**.
2. Click the gear next to "Select type" and choose **Web app**.
3. Description: `PetPals API v1`
   * Execute as: **Me**
   * Who has access: **Anyone**
4. Click **Deploy** and copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy.../exec`.
5. Test it: paste the URL into a browser. You should see `{"ok":true,"result":"PetPals API is running"}`.

**After editing Code.gs later:** Deploy, **Manage deployments**, pencil icon, Version: **New version**, Deploy. This keeps the same URL. Creating a *new* deployment gives a new URL, and you would have to update Netlify.

## Part 2: Put the code on GitHub

### 2.1 Create the repository
1. Sign in to github.com (create a PetPals account or an organisation if the group does not have one, so it survives handovers).
2. Click **+**, **New repository**.
   * Name: `petpals-care`
   * Visibility: **Private** is fine; Netlify can still read it.
   * Do **not** tick "Add a README" (the code already has one).
3. Click **Create repository** and copy the URL, for example `https://github.com/petpals-iimc/petpals-care.git`.

### 2.2 Push the code
This folder is already a git repository with one commit. On a computer with git installed, in a terminal inside the project folder:

```
git remote add origin https://github.com/petpals-iimc/petpals-care.git
git branch -M main
git push -u origin main
```

Git asks you to sign in to GitHub the first time (a browser window or a personal access token).

No terminal? On the new empty repository page click **uploading an existing file**, drag in every file and folder **except** `node_modules` and `dist`, and commit.

## Part 3: Host on Netlify

### 3.1 Connect the repository
1. Sign in at app.netlify.com. Signing in **with GitHub** is easiest.
2. **Add new project** (or "Add new site"), **Import an existing project**, **GitHub**.
3. Authorise Netlify and pick the `petpals-care` repository.
4. Build settings are read from `netlify.toml`, so you should see:
   * Build command: `npm run build`
   * Publish directory: `dist`

### 3.2 Add the API URL
Before (or right after) the first deploy:
1. On the deploy setup page, click **Add environment variables** (or later: **Site configuration, Environment variables, Add a variable**).
2. Key: `VITE_API_URL`
   Value: the Apps Script web app URL from step 1.4.
3. Click **Deploy**. The build takes about a minute.

If `VITE_API_URL` is missing, the site runs in **demo mode** with test data and a yellow "Demo" banner. That banner is how you can tell the variable is not set.

If you add or change the variable after deploying: **Deploys, Trigger deploy, Deploy site**. Vite reads the variable at build time, so a rebuild is needed.

### 3.3 Nice address
**Site configuration, Change site name**, for example `petpals-iimc` gives `https://petpals-iimc.netlify.app`. A custom domain can be added later under **Domain management**.

### 3.4 Automatic updates
Every push to the `main` branch on GitHub rebuilds and republishes the site automatically.

## Part 4: Check that everything works

1. Open the Netlify address. No yellow "Demo" banner should show, and the animals from the Sheet should appear.
2. Click **Team login**, enter the password: a log out button appears at the top right.
3. Add a test update on an animal, then check that a new row appears in the **Case Updates** sheet.
4. Upload a photo: it appears in Drive, folder `PetPals Photos`, and in the **Photos** sheet.
5. Open the site in a private window: no edit buttons, and no caretaker names or phone numbers.
6. Delete the test rows and replace the test animals and areas with real ones.

## Running it on your own computer (optional, for developers)

Needs Node.js 22.

```
npm install
cp .env.example .env.local      (then paste the API URL into .env.local, or leave it empty for the demo)
npm run dev
```

Open the address it prints (usually http://localhost:5173). `npm run build` checks types and builds into `dist`.

## Troubleshooting

* **"Could not load data: Server error 401/403"**: the deployment's "Who has access" is not **Anyone**. Edit the deployment.
* **"No edit password set yet"**: run `setup()` after adding `NEW_PASSWORD`.
* **Changes to Code.gs have no effect**: you saved but did not deploy a **New version** (step 1.4).
* **"Too many wrong attempts"**: wait 15 minutes. This protects against password guessing.
* **Photos do not show**: the photo file's sharing must be "Anyone with the link". The script sets this on upload; files added to Drive by hand need it set manually.
* **A change made directly in the Sheet does not show on the site**: the API keeps a ready made copy of the data for speed. Typing in a cell clears it at once. Deleting whole rows or adding a column does not, so the site catches up within 5 minutes. To make it instant, add the On change trigger (see "Editing or deleting in the Sheet by hand"), or choose `clearCache` in the function dropdown and **Run**.
* **Logged out unexpectedly**: logins never expire by themselves. They end only when someone runs `setup()` with a new password, or when the browser data of that device is cleared.

## Part 5: Automatic backend updates (optional, one time)

After this, any change to `apps-script/Code.gs` pushed to `main` is uploaded to your Apps Script project and the web app is updated automatically, keeping the same `/exec` URL. Nobody has to copy and paste code into the Apps Script editor again.

It uses Google's official command line tool, clasp, run by GitHub Actions (`.github/workflows/apps-script.yml`).

### 5.1 Turn on the Apps Script API
Signed in to the PetPals Google account, open https://script.google.com/home/usersettings and switch **Google Apps Script API** to **On**.

### 5.2 Get a login file (on any computer with Node.js)
```
npx @google/clasp@2.4.2 login
```
A browser opens: choose the **PetPals Google account** and allow access. This creates a file named `.clasprc.json` in your home folder (on Windows `C:\Users\<you>\.clasprc.json`, on Mac `/Users/<you>/.clasprc.json`). Open it in a text editor and copy everything.

### 5.3 Add three GitHub secrets
In the GitHub repository: **Settings, Secrets and variables, Actions, New repository secret**. Add:

* `CLASPRC_JSON`: the whole contents of `.clasprc.json`
* `APPS_SCRIPT_ID`: in the Apps Script editor, **Project Settings**, section **IDs**, **Script ID**
* `APPS_SCRIPT_DEPLOYMENT_ID`: the long code in your web app URL between `/s/` and `/exec` (also shown under **Deploy, Manage deployments**)

Secrets are never shown in the public repository or in logs.

### 5.4 Test it
GitHub, **Actions**, **Deploy Apps Script backend**, **Run workflow**. A green tick means the code was uploaded and the web app updated.

### Things to know
* From now on **the GitHub copy of Code.gs is the master copy**. Edits typed directly in the Apps Script editor are overwritten by the next update. Make changes in the repository instead.
* Script properties (the password hash, photo folder) are not touched by updates.
* The login file lets GitHub manage Apps Script projects of the PetPals account. To cut it off at any time: https://myaccount.google.com/permissions, remove "clasp", then delete the `CLASPRC_JSON` secret.
* If the action fails with "User has not enabled the Apps Script API", repeat 5.1.

## Animals that are with the vet

The home page shows two lists: animals injured **on campus** and animals **with the vet**. This needs three columns on the Cases sheet (`Care Location`, `Vet Admitted Date`, `Expected Back Date`) and a `Care Location` list on the Lists sheet. They are already in the PetPals Sheet. If you ever start a fresh Sheet, add them by hand with exactly those headings, and add `On campus` and `With vet` under `Care Location` on the Lists sheet. Until the list exists the site hides all vet controls.

On the site:
* each open case has **Send to vet** / **Back from vet** buttons
* Report injury asks **Where is the animal now?**
* the Directory has a **With the vet** filter

A blank Care Location means On campus, so older cases need no changes.

Good to know:
* **Doses due today** counts only animals on campus, because the vet gives the medicines at the clinic.
* **Send to vet** and **Back from vet** each add a line to the case's updates, so the history shows who moved the animal and when.
* **Closing a case** (Recovered or Died) while it is with the vet puts it back to On campus; the admitted date stays.
* Do not rename the three headings.

**About "Last Seen Date" and "Days Since Seen":** the website no longer uses these. Leaving them does no harm. If you delete them, glance at the Summary sheet afterwards in case a count there used them. The website itself is not affected either way.

## Backups (weekly copy of the Sheet)

The Sheet is the only copy of your records, so keep dated copies of it.

**Try it once:** in the Sheet, **Extensions, Apps Script**, reload the tab, choose **`backupNow`** in the function dropdown, click **Run**, and allow the permission if asked. A folder called **PetPals backups** appears in your Drive with a file named `PetPals backup <date and time>`.

**Make it weekly:** in Apps Script click the clock icon (**Triggers**), **Add Trigger**, then set:
* function: `backupNow`
* event source: **Time-driven**
* type: **Week timer**, pick a day and a time, then **Save**

It keeps the newest 8 copies. Older ones go to the Drive bin (restorable for 30 days). It only ever removes files inside the PetPals backups folder whose name starts with `PetPals backup `.

**To restore:** open the backup copy in Drive and copy the rows you need back into the live Sheet. Do not replace the live Sheet itself, because the website and its script are tied to it.

Photos are not copied, because they already live in Drive and the Sheet only stores their links.

## Age is kept as a birth date (one time, 2 minutes)

A typed age goes out of date every year. The site can instead keep an **Approx Birth Date** and work the age out itself, so it is always current ("5 months", "1 yr 3 mo", "4 yrs"). For strays the date is an estimate, which is fine.

1. In the Sheet: **Extensions, Apps Script**. Reload the tab if it was already open.
2. Choose **`addBirthDateColumn`** in the function dropdown and click **Run**. Allow the permission if asked.
3. What it does, once:
   * adds an **Approx Birth Date** column at the right end of the Animals sheet
   * for every animal that has a typed age, fills in a birth date that many years ago (nothing is lost)
   * turns **Approx Age (yrs)** into a calculated (blue) column, so do not type in it any more

Safe to run twice. Until you run it, the site keeps working with the typed age exactly as before.

On the site, the animal form then has **Approx age** and **Birth date (if known)**. Typing a new age saves it as a birth date that many years back. Typing a birth date uses that exactly. In the Sheet, type dates into **Approx Birth Date** only.

## Time zone and dates

In the Sheet, **File, Settings, Time zone** must be **(GMT+05:30) India Standard Time**, the same as the script. If it is behind India, dates saved by the website show one day early in the Sheet. Changing the setting later does not move dates that are already stored: run **`fixDateShift`** once from Apps Script (it moves those dates to the right day, and is safe to run twice).

The **Locale** setting only changes how dates and numbers look in the Sheet (for example month names). It does not affect the website. Pick one that shows month names in English, such as United Kingdom.

## Editing or deleting in the Sheet by hand

Typing in cells is always safe. Deleting needs a little care:

* **Prefer changing a status to deleting.** Set an animal's Status to Deceased, Adopted or Relocated, and close a case with Recovered or Died. The history stays, and the animal drops off the injured list by itself.
* **If you must delete an animal,** also delete its rows in Cases, Medications, Case Updates and Photos. The site hides leftover rows that point at a deleted animal or case, but they stay in the Sheet and can distort the Summary sheet counts. Delete a case the same way: its Medications and Case Updates rows too.
* **A deleted ID is never handed out again,** so a new animal or case can never inherit the old one's leftovers.
* **Undo a deletion:** in the Sheet, **File, Version history, See version history**.
* **Someone deletes a record while a volunteer has it open:** when the volunteer presses save, the site says the animal or case no longer exists, refreshes itself, and saves nothing from that batch.
* **Never** delete or rename a heading, delete a sheet tab, or delete the ID column. The site then shows "Could not load data" with the name of what is missing. Put it back and reload.
* **Copied rows:** if a row is copied with its ID, the site shows the first one only. Give the copy its own ID or delete it.

**Make deletions show up on the site at once (one time, 1 minute):**
1. In the Apps Script editor, click the **clock icon (Triggers)** on the left, then **Add Trigger**.
2. Function to run: `clearCache`. Event source: **From spreadsheet**. Event type: **On change**.
3. **Save**, and allow the permission when Google asks.

Without this trigger, deleted rows disappear from the site within 5 minutes.

## Installing it as an app (Chrome)

The site is an installable web app, so it opens in its own window with the PetPals icon, and starts even without internet (view only, showing the last data it saw).

* **Computer (Chrome or Edge):** open the site, then click the **Install** icon at the right end of the address bar, or the **Install app** button at the top of the page. Or use the Chrome menu (three dots), **Cast, save and share**, **Install page as app**.
* **Android (Chrome):** menu (three dots), **Add to Home screen**, then **Install**.
* **iPhone (Safari):** Share button, **Add to Home Screen**.

Offline, the installed app can only view. Editing, login and photo upload need internet.

After a new version of the site is published, an installed app updates itself the next time it is opened with internet (it may need to be opened twice).

## Adding new details (weight, microchip number, and so on)

The website shows **any extra column you add to the Animals sheet** automatically, with no code change:

1. In the Google Sheet, Animals tab, type the new heading in the **first empty column on the right**, for example `Weight (kg)`.
2. Reload the website. The new detail appears on every animal page (as "Not recorded" until filled in) and in **Edit details**.

How the heading decides the input box:
* contains **Date** (for example `Weight Date`, `Microchip Date`): date picker
* ends in a unit in brackets, such as `(kg)`, `(cm)`, `(yrs)`, `(INR)`: number box
* anything else: text box

Rules: do not rename or remove existing headings, and do not put the new column between existing ones. Extra columns are visible to the public; ask for a change in `PUBLIC_HIDE` (Code.gs) if one should be private.

Tip for weight: an animal's weight changes over time. Two columns, `Weight (kg)` and `Weight Date`, show the latest reading. For a full history, write each weighing as a case update instead.

## Removing columns the site no longer uses (one time)

The site no longer shows Sterilisation Date, Ear Notch, Deworming Date, Next Deworming Due, Caretaker and Caretaker Phone. They are harmless in the Sheet, but you can remove them:

1. In Apps Script, choose `removeOldColumns` in the function list and click Run.
2. It saves a backup copy of the Sheet first, then deletes those columns from the Animals tab.
3. If another formula (for example on the Summary tab) still points at one of them, that column is kept and named in the log (View, Logs). Fix the formula, then run it again.

It is safe to run twice. To keep one of the columns, remove its name from `OLD_ANIMAL_COLUMNS` at the top of the function before running.
