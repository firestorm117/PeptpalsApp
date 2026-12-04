# PetPals Care

Website for the IIM Calcutta PetPals group to track campus dogs and cats: who is injured right now, their medicines and progress, photos, and a directory filterable by area.

* **Frontend:** React 19 + TypeScript + Vite, hosted on Netlify
* **Backend:** Google Apps Script web app over a Google Sheet (`apps-script/Code.gs`)
* **Photos:** Google Drive
* **Access:** anyone can view; editing needs the volunteer password (stored only as a salted hash)

## Folders

* `src/`: the website (React + TypeScript)
* `src/demo/`: test data used when no API URL is set
* `apps-script/`: the backend (Code.gs and its manifest). Deployed automatically by `.github/workflows/apps-script.yml` once its secrets are set
* `database/PetPals_Database.xlsx`: the database template with test data
* `docs/SETUP.md`: step by step setup (Sheet, Apps Script, password, GitHub, Netlify)
* `docs/PLAN.md`: goals, data schema, website flow, roadmap

## Develop

```
npm install
npm run dev
```

Without `VITE_API_URL` the site runs in demo mode (password `demo123`). Put the Apps Script URL in `.env.local` to use real data. `npm run build` type checks and builds to `dist`.
