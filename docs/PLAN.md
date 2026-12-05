# PetPals Care: Plan, Website Flow and Setup

A free website for the IIM Calcutta PetPals group to track campus dogs and cats, their injuries, medicines and photos.

## 1. Goals

1. Anyone on duty opens the site and immediately sees **which animals are injured right now** and what they need.
2. A **directory of every dog and cat**, filterable by zone and area.
3. Each animal has **multiple photos**, a health record and a full injury history.
4. **Zero cost**, no server to run, and easy to hand over to next year's team.

## 2. Architecture (all free)

* **Website:** React + TypeScript (Vite), hosted on **Netlify** from a **GitHub** repository. Every push to `main` redeploys.
* **API:** Google Apps Script web app (`apps-script/Code.gs`), deployed as "Execute as: Me", "Who has access: Anyone". The website calls it with `fetch` (POST, text/plain body, JSON reply).
* **Database:** the `PetPals_Database` Google Sheet, owned by the PetPals Google account.
* **Photos:** a Drive folder called `PetPals Photos`, one row per photo in the Photos sheet.
* **Access:** one website for everyone.
  * **Visitors** (no login) can view the injured list, the directory and animal pages.
  * **Volunteers** click "Team login" and enter the shared edit password. Edit buttons appear only after login.
  * The password is stored only as a **salted, iterated SHA 256 hash** in Script properties. Every save is checked on the server, so hiding buttons is not the only protection.
  * A login never expires by itself (a signed token kept on the device); changing the password ends every login. After 8 wrong passwords in 15 minutes, login pauses for 15 minutes. Changing the password logs everyone out.
* **Demo mode:** if Netlify has no `VITE_API_URL`, the site runs on built in test data with a yellow banner.

### What visitors cannot see
The API removes these before sending data to anyone not logged in:
* Animals: caretaker name, caretaker phone, notes
* Cases: reported by, notes, all costs
* Medications: cost, notes
* Updates: who wrote them
* Photos: who uploaded them

Change the `PUBLIC_HIDE` list at the top of `Code.gs` to show or hide more.

### Known limits
* Each save takes 1 to 3 seconds (Apps Script). Fine for 75 animals.
* One shared password: change it when someone leaves. Names typed in "By" fields record who did what.
* Photos are shared "anyone with the link can view" so they display on the site. Links are long random IDs.
* Apps Script free limits: about 30 requests can run at the same time and each may run up to 6 minutes. Far above what this group needs.

## 3. Data schema (sheets in the workbook)

Blue columns are formulas. The website writes only to the yellow columns.

**Animals** (one row per animal)
Animal ID (D001 for dogs, C001 for cats), Name, Species, Sex, Approx Age (calculated from Approx Birth Date once the one-time `addBirthDateColumn` has run), Approx Birth Date, Colour / Markings, Area ID, *Area Name*, Status (Active on campus, Missing, Adopted, Relocated, Deceased), Sterilised, Sterilisation Date, Ear Notch, Rabies Vaccine Date, *Next Vaccine Due*, *Vaccine Status*, Deworming Date, *Next Deworming Due*, *Currently Injured*, *Photo Count*, Temperament, Caretaker, Caretaker Phone, Notes, Added On

**Areas** (locations, kept separate so the location schema can change later)
Area ID, Area Name, Zone, Description, *Dogs on Campus*, *Cats on Campus*, *Injured Now*

**Cases** (one row per injury or illness)
Case ID, Animal ID, *Animal Name*, *Species*, Date Reported, Problem Type, Description, Severity (Mild, Moderate, Severe, Critical), Case Status (Active, Recovering, Recovered, Died), Vet / Clinic, Reported By, Date Closed, *Days Open*, *Medicine Cost*, Other Cost, *Total Cost*, Notes, Care Location (On campus, With vet), Vet Admitted Date, Expected Back Date

**Medications** (one row per medicine course)
Med ID, Case ID, *Animal ID*, *Animal Name*, Medicine, Dose, Route, Times per Day, Timing, Start Date, No. of Days, *End Date*, *Med Status*, *Days Left*, Cost, Notes

**Case Updates** (progress notes)
Update ID, Case ID, *Animal Name*, Date, Update, By

**Photos** (many per animal)
Photo ID, Animal ID, *Animal Name*, Case ID (optional), File ID, Photo URL, Caption, Date Taken, Primary (Yes = cover photo), Uploaded By

**Lists**: dropdown values (species, statuses, problem types, severity, routes and so on).

**Summary**: counts by species and status, injured now by severity, sterilisation rate, vaccines overdue, costs.

Relationships:
```
Areas 1 ── many Animals 1 ── many Cases 1 ── many Medications
                       │                  └── many Case Updates
                       └── many Photos (optionally linked to a Case)
```
"Injured now" means the animal has at least one case that is Active or Recovering.

**Where the animal is** is a separate question from how far along the case is, so it has its own column: **Care Location** on the Cases sheet. A blank counts as On campus. A case that is With vet shows in its own list on the home page and is left out of the team's "doses due today" count, because the vet gives those medicines. Closing a case (Recovered or Died) resets it to On campus; the admitted date stays as history. The vet controls on the website stay hidden until the `Care Location` list exists on the Lists sheet (see docs/SETUP.md).

The old **Last Seen Date** and **Days Since Seen** columns are no longer used by the website. They can stay in the Sheet; the site ignores them. If you delete them, check the Summary sheet afterwards.

### Changing locations later
All location data lives in the **Areas** sheet. Animals only store an Area ID, so you can rename areas, add new ones, or change the Zone grouping without touching animal rows. If you add new columns to Areas (for example Building, Latitude, Longitude), the website keeps working; tell me and I will show them in the filters.

## 4. Website flow

```
                ┌────────────────────────────┐
  open site ──► │ INJURED NOW (home)         │
                │ big count, severity chips, │
                │ doses due today            │
                │ INJURED ON CAMPUS list     │
                │ WITH THE VET list          │
                │ "Also keep an eye on":     │
                │  vaccine overdue,          │
                │  not sterilised ───────────┼──► Directory with that filter
                └──────────┬─────────────────┘
                           │ tap a card
                           ▼
                ┌────────────────────────────┐
                │ ANIMAL PAGE                │
                │ photo gallery (swipe,      │
                │  thumbnails, add photos,   │
                │  set cover)                │
                │ health and care            │
                │ current injury:            │
                │  problem, severity, vet,   │
                │  cost, medicines with      │
                │  day X of Y, updates       │
                │  [+ Medicine] [+ Update]   │
                │  [Send to vet / Back from  │
                │   vet] [Change status]     │
                │ past cases                 │
                └────────────────────────────┘
                           ▲ tap a card
                ┌──────────┴─────────────────┐
  top menu ───► │ DIRECTORY                  │
                │ search, Dogs / Cats,       │
                │ Zone, Area, Status,        │
                │ Needs attention filters    │
                │ grid of all animals        │
                │ [+ Add animal]             │
                └────────────────────────────┘

  "+ Report injury" (always in the top bar)
     → pick animal, problem, severity, description, photos
     → animal appears on INJURED NOW
  "Send to vet" → animal moves to WITH THE VET (clinic, date, expected back)
  "Back from vet" → animal returns to INJURED ON CAMPUS (vet's note saved)
  "Change status" → Recovered or Died closes the case
     → animal leaves INJURED NOW (Died also marks it Deceased)
```

Typical day for a volunteer:
1. Open the site: see who is injured and how many doses are due.
2. Tap the animal, give the medicine, add an update ("ate well, dressing changed").
3. When the vet says it has healed, Change status to Recovered.

## 5. Setup steps

See **docs/SETUP.md** for step by step instructions: Google Sheet and Apps Script backend, password, GitHub, and Netlify.

## 6. Roadmap

**Phase 1 (this delivery)**
Injured now page, directory with area filters, animal page with multi photo gallery, report injury, medicines, updates, status changes, add and edit animals, Summary sheet.

**Phase 2**
* Public "Report an injured animal" form, reviewed by volunteers before it appears.
* Final location schema in Areas, with map pins if wanted.
* "Doses due today" checklist where volunteers tick each dose as given.
* QR code sticker at each feeding spot that opens the animals of that area.
* Monthly report page (new cases, recoveries, costs).

**Phase 3**
* Expenses and donations sheet.
* Public adoption page showing only selected animals.
* Automatic email to the PetPals account when a Critical case is reported.

## 7. Handover checklist (every year)

* The new coordinators get the PetPals Google account password. Nothing lives in a personal account.
* Change the Google account password, the GitHub and Netlify logins, and the edit password (`NEW_PASSWORD` + `setup()`) after each handover.
* Download a copy of the Sheet as .xlsx once a month as a backup.

## 8. Open points

* The real campus areas and zones, to replace the test ones.
* The vet's advice on rabies booster (assumed 365 days) and deworming (assumed 90 days) intervals.
* Whether the public should be able to report an injured animal (a simple form that lands in a "Reports" sheet for volunteers to check).
