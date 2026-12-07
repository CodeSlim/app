# Standalone Windows setup (work in progress)

This branch is for a single-PC installation. The existing React UI and FastAPI
ledger API are retained. The standalone environment template is
`backend/.env.standalone.example`; copy it to `backend/.env` and fill in the
Clerk keys locally. Do not commit `backend/.env` or share the Clerk secret key.

## What the configuration does

- MongoDB stores the ledger on this computer. The database is local and is not
  automatically synchronized to another computer or phone.
- Clerk provides sign-in. Enable Google as a sign-in provider in your own Clerk
  application; Google sign-in still requires internet access.
- The ledger also has a CSV download endpoint.
- Google Sheets sync is not standalone yet. The current sync implementation
  gets its Google access token from an Emergent connector. It must be replaced
  with direct Google OAuth before the sync feature can be used without Emergent.

## Important status

Removing Emergent preview plugins from the Vite config makes frontend production
builds independent of those plugins. This does **not** by itself produce a
Windows installer or make the full app standalone. The installer still needs to
bundle/start MongoDB, the FastAPI backend, and the built frontend, and the Clerk
configuration must be tested in that installed setup. No installer artifact is
provided by this branch yet.

Do not run the MongoDB database from `Program Files`: Windows normally restricts
writes there. Installer data should live under `%LOCALAPPDATA%\ProjectionPro\data\db`.
