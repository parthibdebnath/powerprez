# Cloud library

The cloud library saves your presentations online automatically, so you can open the site on another computer and carry on where you left off.

## Getting started

1. On the home screen, or in the editor's title bar, click **Save to Cloud**.
2. Choose **Create a Library** and enter:
   - a **library name**, such as your name
   - a **password** of at least 8 characters, entered twice
   - the **site password**, which is the site's publishing password. It's needed only once, to create the library, and it stops strangers from using the site's storage.
3. Click **Create & Upload My Work**. Every presentation already on this computer uploads, media included.

On another computer, open the site (either the Vercel site or the GitHub Pages copy), click **Save to Cloud**, choose **Sign In**, and enter the same library name and password. Your presentations appear on the home screen with a cloud badge. Click one to download it and open it.

## What happens while you work

- **Autosave.** About a second and a half after you stop editing, the change uploads. If you keep editing, it still uploads at least every 6 seconds. The title bar shows **Saving…** and then **Saved**.
- **Media.** Images, video and audio upload once each, in 4 MB pieces, and download only on computers that don't have them yet.
- **Other computers.** A computer signed in to the same library picks up changes:
  - when you open a presentation
  - when you switch back to the window
  - every minute while the window is in front

  If the presentation is open with no unsaved edits, it updates in place.
- **Offline.** Editing never waits for the network. Changes stay on this computer, the title bar shows **Offline**, and everything uploads when you reconnect, or the next time you open the site.
- **Conflicts.** If two computers both changed the same presentation before syncing, you're asked whether to keep this version, use the other version, or **keep both** (the other one is saved as "… (other device)").
- **Deleting.** Deleting a presentation while signed in removes it from the library and from every signed-in computer, unless that computer has edits that haven't uploaded yet. Those edits win and bring it back.
- **Signing out** uploads anything waiting first. Presentations stay on the computer but stop syncing.

On a shared computer, turn off **Stay signed in on this computer**. You stay signed in only until the tab is closed.

## Privacy and security

- The library name and password never leave your browser. From them, the browser derives three values using PBKDF2-SHA256 with 310,000 iterations:
  - a storage folder id that can't be guessed without the password
  - a write token, of which the server keeps only a SHA-256 hash
  - an AES-256-GCM encryption key
- Every file is encrypted before upload, including the presentation, its title and thumbnail, and all media. Nobody can read your work without the password, including the site owner and the storage provider. Each file is also bound to its own path, so encrypted files can't be swapped around.
- Because the password is the encryption key, a forgotten password **can't be reset**. Keep it somewhere safe, and keep a **Save to Computer** copy of anything important.
- The same name with a different password is a different, empty library.

## Limits

- Requests are capped at 4.4 MB. Larger media is split into 4 MB pieces automatically.
- Media that a deleted presentation used stays in storage. It's encrypted and unreachable, but it's not removed yet.
- Uploads go through a Vercel function, so very large videos take a while on slow connections.

## For developers

- `api/_cloud.ts` holds the request handler, written against a small storage interface.
  - `api/cloud.ts` connects it to Vercel Blob. Saves use ETag-conditional writes (`ifMatch`), so two devices can never silently overwrite each other.
  - In `npm run dev`, `devtools/cloudDevPlugin.ts` serves the same handler from a local `.cloud-dev/` folder. The site password there is `dev`; set `DEV_CLOUD_LOG=1` to log requests.
- `src/io/cloud.ts` holds the sync engine. It hooks into `saveDoc` and `deleteDoc`, so every save path is covered.
- `src/io/cloudCrypto.ts` handles key derivation and encryption.
- `scripts/cloud-sync.mjs` runs two separate browser profiles against the dev server and checks the whole flow, end to end.
